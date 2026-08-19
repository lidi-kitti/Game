## card_system.gd
## Загрузка карт из cards/ и mods/, применение эффектов.
## Autoload: CardSystemService
extends Node

signal cards_reloaded(count: int)
signal card_applied(card: CardData, actor_index: int)

const BUILTIN_CARDS_PATH := "res://cards"
const MODS_CARDS_PATH := "user://mods"
const COLLECTION_PATHS := [
	"res://cards/stone_collection",
	"res://cards/chain_collection",
	"res://cards/special_collection",
]

## id -> CardData
var _cards_by_id: Dictionary = {}
var _all_cards: Array[CardData] = []


func _ready() -> void:
	_ensure_user_mods_dir()
	reload_all_cards()


func reload_all_cards() -> void:
	_cards_by_id.clear()
	_all_cards.clear()

	_merge_cards(DataLoader.load_json_directory(BUILTIN_CARDS_PATH))
	for path: String in COLLECTION_PATHS:
		if DirAccess.open(path) != null:
			_merge_cards(DataLoader.load_json_directory(path))
	# Моды перекрывают built-in по id
	var user_mods := ProjectSettings.globalize_path(MODS_CARDS_PATH)
	if DirAccess.dir_exists_absolute(user_mods):
		_merge_cards(DataLoader.load_json_directory(MODS_CARDS_PATH))
	# Также сканируем res://mods для репозиторных модов
	if DirAccess.open("res://mods") != null:
		_merge_cards(DataLoader.load_json_directory("res://mods"))

	cards_reloaded.emit(_all_cards.size())
	print("[CardSystem] Загружено карт: %d" % _all_cards.size())


func get_all_cards() -> Array[CardData]:
	return _all_cards.duplicate()


func get_card(card_id: String) -> CardData:
	return _cards_by_id.get(card_id, null) as CardData


func has_card(card_id: String) -> bool:
	return _cards_by_id.has(card_id)


## Колода для боя: копии id карт (можно дублировать по rarity later).
func build_deck(copies_per_card: int = 2) -> Array[String]:
	var deck: Array[String] = []
	for card: CardData in _all_cards:
		for _i in copies_per_card:
			deck.append(card.id)
	deck.shuffle()
	return deck


func get_cards_by_collection(collection: CardData.CardCollection) -> Array[CardData]:
	var out: Array[CardData] = []
	for card: CardData in _all_cards:
		if card.collection == collection:
			out.append(card)
	return out


func draw_offers_for_collection(collection: CardData.CardCollection, count: int = 3) -> Array[String]:
	var pool := get_cards_by_collection(collection)
	if pool.is_empty():
		return []
	var ids: Array[String] = []
	for card: CardData in pool:
		ids.append(card.id)
	ids.shuffle()
	return ids.slice(0, mini(count, ids.size()))


func build_round_hand(count: int = 5) -> Array[String]:
	if _all_cards.is_empty():
		return []
	var ids: Array[String] = []
	for card: CardData in _all_cards:
		ids.append(card.id)
	ids.shuffle()
	return ids.slice(0, mini(count, ids.size()))


## Legacy: колонки по коллекциям (если нужны старые экраны).
func build_round_offers() -> Dictionary:
	return {"hand": build_round_hand(5)}


## Применяет эффект карты к контексту боя.
func apply_card_effect(card: CardData, context: BattleContext) -> void:
	if card == null or context == null:
		return
	var actor := context.get_actor()
	if actor == null:
		return

	if card.is_cleanse_card():
		_apply_cleanse(card, actor)
		card_applied.emit(card, context.actor_index)
		return

	var effects: Dictionary = card.effects
	_apply_target_block(effects.get("self", {}), actor, context)
	_apply_target_block(effects.get("ally", {}), context.get_ally(), context)

	# Урон по врагам
	if effects.has("enemies"):
		for enemy: PlayerEntity in context.get_enemies():
			_apply_target_block(effects.get("enemies", {}), enemy, context)

	# Глобальный урон всем цепям врагов (+ опционально себе)
	if effects.has("aoe"):
		var aoe: Dictionary = effects.get("aoe", {})
		var enemy_dmg := int(aoe.get("enemy_chain_damage", 0))
		var self_dmg := int(aoe.get("self_chain_damage", 0))
		for enemy: PlayerEntity in context.get_enemies():
			if enemy.chain and enemy_dmg > 0:
				enemy.chain.take_damage(enemy_dmg)
		if self_dmg > 0 and actor.chain:
			actor.chain.take_damage(self_dmg)

	# Передача защиты союзнику
	if effects.has("transfer_defense"):
		var td: Dictionary = effects.get("transfer_defense", {})
		var amount := int(td.get("amount", 0))
		var ally := context.get_ally()
		if amount > 0 and actor.chain and ally and ally.chain:
			var taken: int = mini(amount, actor.chain.durability)
			actor.chain.take_damage(taken) # снимаем «защиту» как прочность
			ally.chain.heal(taken)

	# Обмен позиций камней
	if effects.has("swap_positions") and bool(effects.get("swap_positions", false)):
		_apply_swap_positions(context)

	# Ловушки: размещение через TrapSystem (если не размещена заранее)
	if card.is_trap_card() and actor.pending_trap_card_id.is_empty():
		var trap_key := "trap_%s_%d" % [card.id, context.actor_index]
		context.flags[trap_key] = effects.get("trap", effects)

	card_applied.emit(card, context.actor_index)
	print("[CardSystem] %s применил «%s»" % [actor.display_name, card.name])


func _apply_swap_positions(context: BattleContext) -> void:
	var actor := context.get_actor()
	if actor == null or actor.stone == null:
		return
	var enemies := context.get_enemies()
	if enemies.is_empty() or enemies[0].stone == null:
		return
	var a_stone: Stone = actor.stone
	var e_stone: Stone = enemies[0].stone
	var tmp: Vector2 = a_stone.position
	a_stone.move_to_tactical(e_stone.position)
	e_stone.move_to_tactical(tmp)


func _apply_cleanse(card: CardData, actor: PlayerEntity) -> void:
	var data: Dictionary = card.effects.get("cleanse", {})
	var radius := int(data.get("radius", 2))
	if actor.stone:
		var removed := TrapSystem.cleanse_at(actor.stone.position, radius, actor.team_id)
		print("[CardSystem] Очищение: удалено ловушек %d" % removed)
	if data.get("clear_statuses", true):
		actor.statuses.clear()


func _apply_target_block(block: Variant, target: PlayerEntity, context: BattleContext) -> void:
	if target == null or typeof(block) != TYPE_DICTIONARY:
		return
	var b: Dictionary = block

	if target.stone:
		if b.has("attack_boost"):
			target.stone.add_attack(int(b["attack_boost"]))
		if b.has("attack_penalty"):
			target.stone.attack_power = maxi(1, target.stone.attack_power - int(b["attack_penalty"]))
		if b.has("size_boost"):
			target.stone.health += int(b["size_boost"])
			target.stone.update_appearance(target.stone.emotion_state, target.stone._compute_size_modifier())
		if b.has("dodge_boost"):
			target.stone.dodge_chance = clampf(target.stone.dodge_chance + float(b["dodge_boost"]) / 100.0, 0.0, 0.5)
		if b.has("speed_penalty"):
			target.stone.modify_speed(float(b["speed_penalty"]))
		if b.has("speed_boost"):
			target.stone.modify_speed(float(b["speed_boost"]))
		if b.has("element"):
			target.stone.set_element(str(b["element"]))
		if b.has("emotion"):
			target.stone.set_emotion(str(b["emotion"]))
		if target == context.get_actor() and card_has_defense_hint(b):
			target.stone.on_defense_card()

	if target.chain:
		if b.has("durability_boost"):
			target.chain.reinforce(int(b["durability_boost"]))
		if b.has("defense_boost"):
			target.chain.add_defense(int(b["defense_boost"]))
		if b.has("heal"):
			target.chain.heal(int(b["heal"]))
		if b.has("chain_penalty") or b.has("health_penalty"):
			var pen := int(b.get("chain_penalty", b.get("health_penalty", 0)))
			# health_penalty отрицательный в ТЗ (−2) — берём модуль как урон
			target.chain.take_damage(absi(pen))

	# Отравление цели (stone/chain DoT)
	if b.has("poison"):
		var stacks := int(b["poison"])
		target.add_status("poison", stacks)

	if b.has("damage"):
		var dmg := int(b["damage"])
		if dmg > 0 and target.chain:
			target.chain.take_damage(dmg)

	# Командный элементный взрыв (огонь+вода)
	if b.has("element") and context.flags.has("pending_element_clash"):
		pass # обрабатывается отдельно в resolve


func card_has_defense_hint(b: Dictionary) -> bool:
	return b.has("defense_boost") or b.has("durability_boost") or b.has("heal")


func _merge_cards(raw_list: Array[Dictionary]) -> void:
	for data: Dictionary in raw_list:
		var card := CardData.from_dictionary(data)
		var errors := card.validate()
		if not errors.is_empty():
			push_error("[CardSystem] Карта '%s' отклонена: %s" % [card.id, ", ".join(errors)])
			continue
		_cards_by_id[card.id] = card
		# Обновляем / добавляем в список
		var found := false
		for i in _all_cards.size():
			if _all_cards[i].id == card.id:
				_all_cards[i] = card
				found = true
				break
		if not found:
			_all_cards.append(card)


func _ensure_user_mods_dir() -> void:
	var abs_path := ProjectSettings.globalize_path(MODS_CARDS_PATH)
	if not DirAccess.dir_exists_absolute(abs_path):
		DirAccess.make_dir_recursive_absolute(abs_path)
