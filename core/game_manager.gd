## game_manager.gd
## Состояния приложения и оркестрация боя (локальный / сетевой).
## Autoload: GameManager
extends Node

enum AppState { MENU, LOBBY, BATTLE, CARD_EDITOR }

signal state_changed(state: AppState)
signal battle_phase_changed(phase: String)
signal round_started(round_index: int)
signal round_ended(winning_team: int)
signal log_message(text: String)

const SELECT_TIME_SEC := 15.0
const HAND_SIZE := 3

var app_state: AppState = AppState.MENU
var battle_phase: String = "idle" ## idle|select|resolve|attack|reward|match_over
var round_index: int = 0
var select_time_left: float = 0.0

## Локальный бой
var players: Array[PlayerEntity] = []
var selecting_player_index: int = 0
var selections: Dictionary = {} ## player_index -> card_id
var local_hotseat: bool = true ## по очереди выбирают карты

var _select_timer_active: bool = false


func _process(delta: float) -> void:
	if not _select_timer_active:
		return
	select_time_left = maxf(0.0, select_time_left - delta)
	if select_time_left <= 0.0:
		_select_timer_active = false
		_auto_pick_remaining()
		_try_finish_selection()


func change_state(new_state: AppState) -> void:
	app_state = new_state
	state_changed.emit(new_state)


func go_menu() -> void:
	change_state(AppState.MENU)
	get_tree().change_scene_to_file("res://ui/menu.tscn")


func go_lobby() -> void:
	change_state(AppState.LOBBY)
	get_tree().change_scene_to_file("res://ui/lobby.tscn")


func go_card_editor() -> void:
	change_state(AppState.CARD_EDITOR)
	get_tree().change_scene_to_file("res://ui/card_editor.tscn")


func start_local_battle() -> void:
	change_state(AppState.BATTLE)
	get_tree().change_scene_to_file("res://ui/battle_scene.tscn")


## Вызывается battle_scene после создания 4 игроков.
func register_battle_players(battle_players: Array[PlayerEntity]) -> void:
	players = battle_players
	round_index = 0
	selections.clear()
	_begin_round()


func submit_card_choice(player_index: int, card_id: String) -> void:
	if battle_phase != "select":
		return
	if player_index < 0 or player_index >= players.size():
		return
	var p: PlayerEntity = players[player_index]
	if not p.select_card(card_id):
		emit_log("%s: карты %s нет в руке" % [p.display_name, card_id])
		return
	selections[player_index] = card_id
	emit_log("%s выбрал карту" % p.display_name)

	# Синхронизация сети (заглушка)
	NetworkManager.broadcast_card_choice(player_index, card_id)

	if local_hotseat:
		_advance_hotseat()
	else:
		_try_finish_selection()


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
	selecting_player_index = 0

	# Сброс боевых модификаторов камня/цепи на раунд (базовые значения + статусы)
	for p: PlayerEntity in players:
		if p.stone:
			p.stone.attack_power = p.stone.base_attack
			p.stone.attack_speed = p.stone.base_speed
			p.stone.set_emotion("neutral")
			p.stone.element = "none"
			p.stone.stats_changed.emit()
		# DoT
		p.tick_statuses()
		p.draw_cards(_cards_needed(p))

	_set_phase("select")
	select_time_left = SELECT_TIME_SEC
	_select_timer_active = true
	round_started.emit(round_index)
	emit_log("Раунд %d — выбор карт" % round_index)


func _cards_needed(p: PlayerEntity) -> int:
	return maxi(0, HAND_SIZE - p.hand.size())


func _advance_hotseat() -> void:
	# Ищем следующего живого без выбора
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
	_resolve_cards()


func _auto_pick_remaining() -> void:
	for i in players.size():
		if selections.has(i):
			continue
		var p: PlayerEntity = players[i]
		if not p.is_alive or p.hand.is_empty():
			selections[i] = ""
			continue
		var pick: String = p.hand[randi() % p.hand.size()]
		p.select_card(pick)
		selections[i] = pick
		emit_log("%s (авто) выбрал карту" % p.display_name)


func _resolve_cards() -> void:
	_set_phase("resolve")
	var context := BattleContext.new()
	context.players = []
	for p in players:
		context.players.append(p)

	# Порядок: сначала team_effect, потом trap, потом attack/defense
	var order: Array[Dictionary] = []
	for i in players.size():
		var cid: String = str(selections.get(i, ""))
		if cid.is_empty():
			continue
		var card: CardData = CardSystemService.get_card(cid)
		if card == null:
			continue
		var priority := 2
		match card.type:
			CardData.CardType.TEAM_EFFECT:
				priority = 0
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
		players[context.actor_index].commit_selected_card()
		CardSystemService.apply_card_effect(card, context)
		# Элементный взрыв fire+water в команде
		_check_element_clash(context)

	await _wait(0.6)
	_resolve_attacks()


func _check_element_clash(context: BattleContext) -> void:
	var actor := context.get_actor()
	var ally := context.get_ally()
	if actor == null or ally == null or actor.stone == null or ally.stone == null:
		return
	var els := [actor.stone.element, ally.stone.element]
	if els.has("fire") and els.has("water"):
		# Урон уже задан в JSON (health_penalty); здесь только визуальный фидбек
		emit_log("Столкновение стихий в команде %d!" % (actor.team_id + 1))
		actor.stone.set_emotion("fire")
		ally.stone.set_emotion("ice")


func _resolve_attacks() -> void:
	_set_phase("attack")
	# Каждый живой камень бьёт цепь «противоположного» слота: 0->2, 1->3, 2->0, 3->1
	var targets := {0: 2, 1: 3, 2: 0, 3: 1}
	for i in players.size():
		var attacker: PlayerEntity = players[i]
		if not attacker.is_alive or attacker.stone == null:
			continue
		var ti: int = int(targets[i])
		var defender: PlayerEntity = players[ti]
		if defender.chain and defender.chain.is_intact():
			var dmg := attacker.stone.perform_attack(defender.chain)
			emit_log("%s наносит %d урона цепи %s" % [attacker.display_name, dmg, defender.display_name])
		await _wait(0.45)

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
		elif p.is_alive == false or (p.chain and not p.chain.is_intact()):
			p.is_alive = false

	if team0_alive and team1_alive:
		# Продолжаем матч
		await _wait(0.8)
		_begin_round()
		return

	var winning_team := 0 if team0_alive else 1
	_set_phase("reward")
	emit_log("Команда %d побеждает раунд!" % (winning_team + 1))
	_grant_rewards(winning_team)
	round_ended.emit(winning_team)

	# Матч: если у целой команды обе цепи целы — можно продолжить, иначе конец
	# Упрощённо: после разрушения любой цепи команды — матч окончен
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


func _wait(sec: float) -> void:
	await get_tree().create_timer(sec).timeout
