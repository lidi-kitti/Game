## game_manager.gd
## Оркестрация боя: 3 колоды, ловушки, позиционирование, счёт.
## Autoload: GameManager
extends Node

enum AppState { MENU, LOBBY, BATTLE, CARD_EDITOR, CUSTOMIZATION }

signal state_changed(state: AppState)
signal battle_phase_changed(phase: String)
signal round_started(round_index: int)
signal round_ended(winning_team: int)
signal log_message(text: String)
signal score_changed(team0: int, team1: int)

const SELECT_TIME_SEC := 30.0
const POSITION_TIME_SEC := 10.0
const ROUND_HAND_SIZE := 5
const HAND_SIZE := 5 ## legacy

var app_state: AppState = AppState.MENU
var battle_phase: String = "idle"
var round_index: int = 0
var select_time_left: float = 0.0
var position_time_left: float = 0.0

var players: Array[PlayerEntity] = []
var selecting_player_index: int = 0
var selections: Dictionary = {} ## legacy: player_index -> card_id
var local_hotseat: bool = true

var team_scores: Dictionary = {0: 0, 1: 0}
var _select_timer_active: bool = false
var _position_timer_active: bool = false
var _trap_queue: Array[int] = []


func _ready() -> void:
	set_process(false)


func _process(delta: float) -> void:
	if _select_timer_active:
		select_time_left = maxf(0.0, select_time_left - delta)
		if select_time_left <= 0.0:
			_select_timer_active = false
			_auto_pick_remaining()
			_try_finish_selection()
	elif _position_timer_active:
		position_time_left = maxf(0.0, position_time_left - delta)
		if position_time_left <= 0.0:
			_position_timer_active = false
			set_process(false)
			_finish_positioning()
	if not _select_timer_active and not _position_timer_active:
		set_process(false)


func change_state(new_state: AppState) -> void:
	app_state = new_state
	state_changed.emit(new_state)


func clear_battle() -> void:
	_select_timer_active = false
	_position_timer_active = false
	set_process(false)
	TrapSystem.clear_all()
	PreviewSystem.clear_preview()
	players.clear()
	selections.clear()
	_trap_queue.clear()
	selecting_player_index = 0
	round_index = 0
	team_scores = {0: 0, 1: 0}
	battle_phase = "idle"


func force_finish_selection() -> void:
	if battle_phase != "select":
		return
	_select_timer_active = false
	_auto_pick_remaining()
	_try_finish_selection()


func go_menu() -> void:
	clear_battle()
	change_state(AppState.MENU)
	get_tree().change_scene_to_file("res://ui/menu.tscn")


func go_lobby() -> void:
	change_state(AppState.LOBBY)
	get_tree().change_scene_to_file("res://ui/lobby.tscn")


func go_card_editor() -> void:
	change_state(AppState.CARD_EDITOR)
	get_tree().change_scene_to_file("res://ui/card_editor.tscn")


func go_customization() -> void:
	change_state(AppState.CUSTOMIZATION)
	get_tree().change_scene_to_file("res://ui/customization.tscn")


func start_local_battle() -> void:
	change_state(AppState.BATTLE)
	get_tree().change_scene_to_file("res://ui/battle_scene.tscn")


func register_battle_players(battle_players: Array[PlayerEntity]) -> void:
	players = battle_players
	round_index = 0
	team_scores = {0: 0, 1: 0}
	score_changed.emit(0, 0)
	selections.clear()
	_begin_round()


## Выбор одной карты из 5 предложенных.
func submit_hand_choice(player_index: int, card_id: String) -> void:
	if battle_phase != "select":
		return
	if player_index != selecting_player_index:
		return
	var p: PlayerEntity = players[player_index]
	if not p.select_hand_card(card_id):
		emit_log("%s: карты %s нет в руке" % [p.display_name, card_id])
		return
	var card: CardData = CardSystemService.get_card(card_id)
	p.pending_trap_card_id = ""
	if card and card.is_trap_card():
		p.pending_trap_card_id = card_id
	emit_log("%s выбрал «%s»" % [p.display_name, card.name if card else card_id])
	NetworkManager.broadcast_card_choice(player_index, card_id)
	if p.has_hand_selection():
		var picked := p.get_selected_cards()
		p.commit_round_selections()
		selections[player_index] = picked
		_advance_hotseat()


## Legacy / совместимость.
func submit_collection_choice(player_index: int, _collection: String, card_id: String) -> void:
	submit_hand_choice(player_index, card_id)


## Legacy API — совместимость со старым UI.
func submit_card_choice(player_index: int, card_id: String) -> void:
	submit_collection_choice(player_index, "special", card_id)


func submit_position_choice(player_index: int, tier: String) -> void:
	if battle_phase != "position":
		return
	if player_index != selecting_player_index:
		return
	var p: PlayerEntity = players[player_index]
	p.position_tier_choice = tier
	var base := p.stone.home_position if p.stone else p.position
	var enemy_pos := _get_enemy_stone_pos(p)
	MovementSystem.move_stone_to_tier(p, _tier_from_string(tier), base, enemy_pos)
	emit_log("%s занял позицию: %s" % [p.display_name, tier])
	_advance_position_hotseat()


func submit_trap_placement(local_pos: Vector2) -> void:
	if battle_phase != "trap_place":
		return
	var p: PlayerEntity = players[selecting_player_index]
	var card: CardData = CardSystemService.get_card(p.pending_trap_card_id)
	if card == null:
		_advance_trap_queue()
		return
	if TrapSystem.try_place_at_local(local_pos, p):
		emit_log("%s установил ловушку" % p.display_name)
		p.pending_trap_card_id = ""
		_advance_trap_queue()
	else:
		emit_log("Нельзя поставить ловушку здесь — выберите зелёную клетку")


func skip_trap_placement() -> void:
	if battle_phase != "trap_place":
		return
	var p: PlayerEntity = players[selecting_player_index]
	emit_log("%s пропустил размещение ловушки" % p.display_name)
	p.pending_trap_card_id = ""
	TrapSystem.cancel_placement()
	_advance_trap_queue()


func cancel_trap_placement() -> void:
	TrapSystem.cancel_placement()
	if selecting_player_index >= 0 and selecting_player_index < players.size():
		players[selecting_player_index].pending_trap_card_id = ""
	_advance_trap_queue()


func get_current_selector() -> PlayerEntity:
	if selecting_player_index < 0 or selecting_player_index >= players.size():
		return null
	return players[selecting_player_index]


func emit_log(text: String) -> void:
	log_message.emit(text)
	print("[Battle] ", text)


func _begin_round() -> void:
	round_index += 1
	selections.clear()
	_trap_queue.clear()
	selecting_player_index = 0

	for p: PlayerEntity in players:
		if p.stone:
			p.stone.attack_power = p.stone.base_attack
			p.stone.attack_speed = p.stone.base_speed
			p.stone.set_emotion("neutral")
			p.stone.element = "none"
			p.stone.reset_stats()
		p.tick_statuses()
		p.pending_trap_card_id = ""
		p.set_round_hand(CardSystemService.build_round_hand(ROUND_HAND_SIZE))
		p.hand = p.round_hand.duplicate()

	_set_phase("select")
	select_time_left = SELECT_TIME_SEC
	_select_timer_active = true
	set_process(true)
	round_started.emit(round_index)
	emit_log("Раунд %d — выберите 1 карту из %d" % [round_index, ROUND_HAND_SIZE])


func _advance_hotseat() -> void:
	while selecting_player_index < players.size() and selections.has(selecting_player_index):
		selecting_player_index += 1
	if selecting_player_index >= players.size():
		_try_finish_selection()
	else:
		emit_log("Ход выбора: %s" % players[selecting_player_index].display_name)
		battle_phase_changed.emit(battle_phase)


func _try_finish_selection() -> void:
	if selections.size() < _alive_count():
		return
	_select_timer_active = false
	_build_trap_queue()
	if _trap_queue.is_empty():
		_begin_position_phase()
	else:
		_begin_trap_phase()


func _build_trap_queue() -> void:
	_trap_queue.clear()
	for i in players.size():
		if players[i].pending_trap_card_id.is_empty():
			continue
		_trap_queue.append(i)


func _begin_trap_phase() -> void:
	if _trap_queue.is_empty():
		_begin_position_phase()
		return
	selecting_player_index = _trap_queue[0]
	_set_phase("trap_place")
	var p: PlayerEntity = players[selecting_player_index]
	var card: CardData = CardSystemService.get_card(p.pending_trap_card_id)
	emit_log("%s: разместите ловушку «%s» (клик по зелёной клетке)" % [p.display_name, card.name if card else ""])
	if TrapSystem.get_highlight_cells(p).is_empty():
		emit_log("Нет свободных клеток — ловушка пропущена")
		p.pending_trap_card_id = ""
		call_deferred("_advance_trap_queue")
		return
	battle_phase_changed.emit(battle_phase)


func _advance_trap_queue() -> void:
	TrapSystem.cancel_placement()
	if _trap_queue.is_empty():
		_begin_position_phase()
		return
	_trap_queue.remove_at(0)
	if _trap_queue.is_empty():
		_begin_position_phase()
	else:
		_begin_trap_phase()


func _begin_position_phase() -> void:
	selecting_player_index = 0
	_set_phase("position")
	position_time_left = POSITION_TIME_SEC
	_position_timer_active = true
	set_process(true)
	emit_log("Фаза позиционирования — выберите позицию камня")
	battle_phase_changed.emit(battle_phase)


func _advance_position_hotseat() -> void:
	selecting_player_index += 1
	while selecting_player_index < players.size() and not players[selecting_player_index].is_alive:
		selecting_player_index += 1
	if selecting_player_index >= players.size():
		_finish_positioning()
	else:
		battle_phase_changed.emit(battle_phase)


func _finish_positioning() -> void:
	_position_timer_active = false
	set_process(false)
	_resolve_cards()


func _auto_pick_remaining() -> void:
	for i in players.size():
		if selections.has(i):
			continue
		var p: PlayerEntity = players[i]
		if not p.is_alive:
			selections[i] = []
			continue
		if p.round_hand.is_empty():
			selections[i] = []
			continue
		var pick: String = str(p.round_hand[randi() % p.round_hand.size()])
		p.select_hand_card(pick)
		var card: CardData = CardSystemService.get_card(pick)
		if card and card.is_trap_card():
			p.pending_trap_card_id = pick
		var picked := p.get_selected_cards()
		p.commit_round_selections()
		selections[i] = picked
		emit_log("%s (авто) выбрал карты" % p.display_name)


func _resolve_cards() -> void:
	_set_phase("resolve")
	var context := BattleContext.new()
	context.players = []
	for p in players:
		context.players.append(p)

	var order: Array[Dictionary] = []
	for i in players.size():
		var ids: Variant = selections.get(i, [])
		if typeof(ids) != TYPE_ARRAY:
			if str(ids).is_empty():
				continue
			ids = [str(ids)]
		for cid: Variant in ids as Array:
			var card: CardData = CardSystemService.get_card(str(cid))
			if card == null or card.is_trap_card():
				continue
			var priority := 2
			match card.type:
				CardData.CardType.TEAM_EFFECT:
					priority = 0
				CardData.CardType.CLEANSE:
					priority = 1
				CardData.CardType.TRAP:
					priority = 1
				_:
					priority = 2
			order.append({"index": i, "card": card, "priority": priority})

	order.sort_custom(func(a: Dictionary, b: Dictionary) -> bool:
		return int(a["priority"]) < int(b["priority"])
	)

	for entry: Dictionary in order:
		context.actor_index = int(entry["index"])
		context.actor_team = players[context.actor_index].team_id
		var card: CardData = entry["card"]
		CardSystemService.apply_card_effect(card, context)
		_check_element_clash(context)

	await _wait(0.5)
	_resolve_attacks()


func _check_element_clash(context: BattleContext) -> void:
	var actor := context.get_actor()
	var ally := context.get_ally()
	if actor == null or ally == null or actor.stone == null or ally.stone == null:
		return
	var els := [actor.stone.element, ally.stone.element]
	if els.has("fire") and els.has("water"):
		emit_log("Столкновение стихий в команде %d!" % (actor.team_id + 1))
		actor.stone.set_emotion("burning")
		ally.stone.set_emotion("frozen")


func _resolve_attacks() -> void:
	_set_phase("attack")
	var targets := {0: 2, 1: 3, 2: 0, 3: 1}
	for i in players.size():
		var attacker: PlayerEntity = players[i]
		if not attacker.is_alive or attacker.stone == null:
			continue
		if attacker.statuses.has("stun") and int(attacker.statuses["stun"]) > 0:
			emit_log("%s оглушён и пропускает атаку" % attacker.display_name)
			continue
		TrapSystem.check_triggers_moving_stone(attacker.stone, attacker)
		var ti: int = int(targets.get(i, 0))
		var defender: PlayerEntity = players[ti]
		if defender.chain and defender.chain.is_intact():
			var dmg := attacker.stone.perform_attack(defender.chain)
			if dmg > 0:
				defender.stone.on_damaged()
			emit_log("%s наносит %d урона цепи %s" % [attacker.display_name, dmg, defender.display_name])
		await _wait(0.4)
	_check_round_end()


func _check_round_end() -> void:
	var team0_alive := false
	var team1_alive := false
	for p: PlayerEntity in players:
		if p.chain and p.chain.is_intact():
			if p.team_id == 0:
				team0_alive = true
			else:
				team1_alive = true
		else:
			p.is_alive = false

	if team0_alive and team1_alive:
		await _wait(0.6)
		_begin_round()
		return

	var winning_team := 0 if team0_alive else 1
	team_scores[winning_team] = int(team_scores.get(winning_team, 0)) + 1
	score_changed.emit(int(team_scores[0]), int(team_scores[1]))
	_set_phase("reward")
	emit_log("Раунд за командой %d! Счёт %d:%d" % [winning_team + 1, team_scores[0], team_scores[1]])
	_grant_rewards(winning_team)
	round_ended.emit(winning_team)
	_set_phase("match_over")
	emit_log("Матч завершён. Победила команда %d." % (winning_team + 1))


func _grant_rewards(winning_team: int) -> void:
	var winners: Array[PlayerEntity] = []
	var losers: Array[PlayerEntity] = []
	for p: PlayerEntity in players:
		if p.team_id == winning_team:
			winners.append(p)
		else:
			losers.append(p)
	for i in mini(winners.size(), losers.size()):
		var stolen := winners[i].steal_card_from(losers[i])
		if not stolen.is_empty():
			emit_log("%s забирает карту «%s»" % [winners[i].display_name, stolen])


func _alive_count() -> int:
	var n := 0
	for p: PlayerEntity in players:
		if p.is_alive:
			n += 1
	return n


func _set_phase(phase: String) -> void:
	battle_phase = phase
	battle_phase_changed.emit(phase)


func _get_enemy_stone_pos(player: PlayerEntity) -> Vector2:
	for p: PlayerEntity in players:
		if p.team_id != player.team_id and p.stone:
			return p.stone.home_position
	return player.position + Vector2(200, 0)


func _tier_from_string(tier: String) -> MovementSystem.PositionTier:
	match tier:
		"close":
			return MovementSystem.PositionTier.CLOSE
		"far":
			return MovementSystem.PositionTier.FAR
		"side":
			return MovementSystem.PositionTier.SIDE
		_:
			return MovementSystem.PositionTier.MID


func _wait(sec: float) -> void:
	await get_tree().create_timer(sec).timeout
