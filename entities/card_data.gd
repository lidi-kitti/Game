## card_data.gd
## Данные карты, загруженные из JSON. Чистая модель без визуала.
class_name CardData
extends RefCounted

enum CardType { ATTACK, DEFENSE, TEAM_EFFECT, TRAP, CLEANSE }

const TYPE_FROM_STRING := {
	"attack": CardType.ATTACK,
	"defense": CardType.DEFENSE,
	"team_effect": CardType.TEAM_EFFECT,
	"trap": CardType.TRAP,
	"cleanse": CardType.CLEANSE,
}

const TYPE_TO_STRING := {
	CardType.ATTACK: "attack",
	CardType.DEFENSE: "defense",
	CardType.TEAM_EFFECT: "team_effect",
	CardType.TRAP: "trap",
	CardType.CLEANSE: "cleanse",
}

enum CardCollection { STONE, CHAIN, SPECIAL }

const COLLECTION_FROM_STRING := {
	"stone": CardCollection.STONE,
	"chain": CardCollection.CHAIN,
	"special": CardCollection.SPECIAL,
}

const COLLECTION_TO_STRING := {
	CardCollection.STONE: "stone",
	CardCollection.CHAIN: "chain",
	CardCollection.SPECIAL: "special",
}

var id: String = ""
var name: String = ""
var type: CardType = CardType.ATTACK
var collection: CardCollection = CardCollection.SPECIAL
var description: String = ""
var icon: String = ""
var effects: Dictionary = {}
var rarity: String = "common"
var cost: int = 0
var source_path: String = ""


static func from_dictionary(data: Dictionary) -> CardData:
	var card := CardData.new()
	card.id = str(data.get("id", ""))
	card.name = str(data.get("name", "Без имени"))
	var type_str := str(data.get("type", "attack")).to_lower()
	card.type = TYPE_FROM_STRING.get(type_str, CardType.ATTACK) as CardType
	card.description = str(data.get("description", ""))
	card.icon = str(data.get("icon", ""))
	card.effects = data.get("effects", {}) as Dictionary
	card.rarity = str(data.get("rarity", "common"))
	card.cost = int(data.get("cost", 0))
	card.source_path = str(data.get("_source_path", ""))
	if data.has("collection"):
		var col_str := str(data.get("collection", "special")).to_lower()
		card.collection = COLLECTION_FROM_STRING.get(col_str, CardCollection.SPECIAL) as CardCollection
	else:
		match card.type:
			CardType.ATTACK:
				card.collection = CardCollection.STONE
			CardType.DEFENSE:
				card.collection = CardCollection.CHAIN
			_:
				card.collection = CardCollection.SPECIAL
	return card


func to_dictionary() -> Dictionary:
	return {
		"id": id,
		"name": name,
		"type": TYPE_TO_STRING.get(type, "attack"),
		"description": description,
		"icon": icon,
		"effects": effects,
		"rarity": rarity,
		"cost": cost,
		"collection": COLLECTION_TO_STRING.get(collection, "special"),
	}


func type_as_string() -> String:
	return str(TYPE_TO_STRING.get(type, "attack"))


func collection_as_string() -> String:
	return str(COLLECTION_TO_STRING.get(collection, "special"))


func is_trap_card() -> bool:
	return type == CardType.TRAP or effects.has("trap")


func is_cleanse_card() -> bool:
	return type == CardType.CLEANSE or effects.has("cleanse")


## Базовая валидация перед сохранением / после загрузки.
func validate() -> PackedStringArray:
	var errors: PackedStringArray = []
	if id.strip_edges().is_empty():
		errors.append("id не может быть пустым")
	if not id.is_valid_filename() and not id.is_empty():
		# Разрешаем snake_case: буквы, цифры, _
		var regex := RegEx.new()
		regex.compile("^[a-z0-9_]+$")
		if regex.search(id) == null:
			errors.append("id должен быть в формате snake_case (a-z, 0-9, _)")
	if name.strip_edges().is_empty():
		errors.append("name не может быть пустым")
	if cost < 0:
		errors.append("cost не может быть отрицательным")
	_validate_effect_numbers(effects, errors)
	return errors


func _validate_effect_numbers(node: Variant, errors: PackedStringArray, prefix: String = "effects") -> void:
	if typeof(node) != TYPE_DICTIONARY:
		return
	for key: Variant in (node as Dictionary).keys():
		var value: Variant = (node as Dictionary)[key]
		var path := "%s.%s" % [prefix, str(key)]
		match typeof(value):
			TYPE_DICTIONARY:
				_validate_effect_numbers(value, errors, path)
			TYPE_FLOAT, TYPE_INT:
				# Урон / буст атаки не должны быть отрицательными (штрафы — через *_penalty)
				var key_str := str(key)
				if key_str in ["attack_boost", "damage", "heal", "durability_boost", "defense_boost"]:
					if float(value) < 0:
						errors.append("%s не может быть отрицательным (используйте penalty-поля)" % path)
