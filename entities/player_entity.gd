## player_entity.gd
## Игрок в бою: камень + цепь + рука + колода/сброс.
class_name PlayerEntity
extends Node2D

signal card_drawn(card_id: String)
signal hand_changed()
signal status_changed(status: String, stacks: int)
signal eliminated()

@export var player_index: int = 0
@export var team_id: int = 0
@export var display_name: String = "Игрок"

var stone: Stone
var chain: Chain

var hand: Array[String] = [] ## id карт
var deck: Array[String] = []
var discard: Array[String] = []
var statuses: Dictionary = {} ## status -> stacks

var is_alive: bool = true
var selected_card_id: String = ""

## Предложения карт на раунд (5 штук, смешанные коллекции)
var round_hand: Array[String] = []
var round_selected_id: String = ""
## Legacy
var round_offers: Dictionary = {}
var round_selections: Dictionary = {}
var pending_trap_card_id: String = ""
var position_tier_choice: String = "mid"


func setup(p_index: int, p_team: int, p_name: String, p_stone: Stone, p_chain: Chain) -> void:
	player_index = p_index
	team_id = p_team
	display_name = p_name
	stone = p_stone
	chain = p_chain
	if chain and not chain.destroyed.is_connected(_on_chain_destroyed):
		chain.destroyed.connect(_on_chain_destroyed)


func reset_for_match(full_deck: Array[String]) -> void:
	hand.clear()
	discard.clear()
	statuses.clear()
	selected_card_id = ""
	round_hand.clear()
	round_selected_id = ""
	round_offers.clear()
	round_selections.clear()
	pending_trap_card_id = ""
	position_tier_choice = "mid"
	is_alive = true
	deck = full_deck.duplicate()
	deck.shuffle()
	if stone:
		stone.reset_stats()
	if chain:
		chain.reset_stats()
	hand_changed.emit()


func set_round_hand(cards: Array[String]) -> void:
	round_hand = cards.duplicate()
	round_selected_id = ""
	round_offers = {"hand": round_hand.duplicate()}
	round_selections.clear()
	hand_changed.emit()


func set_round_offers(offers: Dictionary) -> void:
	if offers.has("hand"):
		set_round_hand(offers["hand"])
	else:
		round_offers = offers.duplicate(true)
		round_selections.clear()
		hand_changed.emit()


func select_hand_card(card_id: String) -> bool:
	if not round_hand.has(card_id):
		return false
	round_selected_id = card_id
	selected_card_id = card_id
	hand_changed.emit()
	return true


func has_hand_selection() -> bool:
	return not round_selected_id.is_empty()


func select_collection_card(collection: String, card_id: String) -> bool:
	if collection == "hand":
		return select_hand_card(card_id)
	if not round_offers.has(collection):
		return false
	var pool: Array = round_offers[collection]
	if not pool.has(card_id):
		return false
	round_selections[collection] = card_id
	selected_card_id = card_id
	hand_changed.emit()
	return true


func has_all_collection_selections() -> bool:
	return has_hand_selection()


func get_selected_cards() -> Array[String]:
	if not round_selected_id.is_empty():
		return [round_selected_id]
	var ids: Array[String] = []
	for col: Variant in round_selections.keys():
		ids.append(str(round_selections[col]))
	return ids


func commit_round_selections() -> Array[String]:
	var ids := get_selected_cards()
	for cid: String in ids:
		discard.append(cid)
	round_hand.clear()
	round_selected_id = ""
	round_selections.clear()
	round_offers.clear()
	selected_card_id = ""
	hand_changed.emit()
	return ids


func draw_cards(count: int) -> void:
	for _i in count:
		if deck.is_empty():
			_reshuffle_discard_into_deck()
		if deck.is_empty():
			break
		var cid: String = deck.pop_back()
		hand.append(cid)
		card_drawn.emit(cid)
	hand_changed.emit()


func select_card(card_id: String) -> bool:
	if not hand.has(card_id):
		return false
	selected_card_id = card_id
	return true


## Убирает выбранную карту из руки в сброс.
func commit_selected_card() -> String:
	if selected_card_id.is_empty():
		return ""
	var cid := selected_card_id
	var idx := hand.find(cid)
	if idx >= 0:
		hand.remove_at(idx)
	discard.append(cid)
	selected_card_id = ""
	hand_changed.emit()
	return cid


## Забрать карту у проигравшего (награда).
func steal_card_from(loser: PlayerEntity) -> String:
	if loser == null:
		return ""
	var pool: Array[String] = []
	pool.append_array(loser.hand)
	pool.append_array(loser.deck)
	pool.append_array(loser.discard)
	if pool.is_empty():
		return ""
	var stolen: String = pool[randi() % pool.size()]
	_remove_card_id_from(loser, stolen)
	hand.append(stolen)
	hand_changed.emit()
	loser.hand_changed.emit()
	return stolen


func add_status(status: String, stacks: int) -> void:
	statuses[status] = int(statuses.get(status, 0)) + stacks
	status_changed.emit(status, int(statuses[status]))


func tick_statuses() -> void:
	if statuses.has("stun") and int(statuses["stun"]) > 0:
		statuses["stun"] = int(statuses["stun"]) - 1
		status_changed.emit("stun", int(statuses["stun"]))
		if int(statuses["stun"]) <= 0:
			statuses.erase("stun")
	if statuses.has("poison") and int(statuses["poison"]) > 0 and chain:
		chain.take_damage(1)
		statuses["poison"] = int(statuses["poison"]) - 1
		status_changed.emit("poison", int(statuses["poison"]))
		if int(statuses["poison"]) <= 0:
			statuses.erase("poison")


func _remove_card_id_from(owner: PlayerEntity, card_id: String) -> void:
	var idx := owner.hand.find(card_id)
	if idx >= 0:
		owner.hand.remove_at(idx)
		return
	idx = owner.deck.find(card_id)
	if idx >= 0:
		owner.deck.remove_at(idx)
		return
	idx = owner.discard.find(card_id)
	if idx >= 0:
		owner.discard.remove_at(idx)


func _reshuffle_discard_into_deck() -> void:
	if discard.is_empty():
		return
	deck.append_array(discard)
	discard.clear()
	deck.shuffle()


func _on_chain_destroyed() -> void:
	is_alive = false
	eliminated.emit()
