## preview_system.gd
## Предпросмотр эффектов карты при наведении (без тяжёлых копий).
## Autoload: PreviewSystem
extends Node

var _float_labels: Array[Label] = []
var _parent: Control = null
var _active: bool = false


func bind_parent(parent: Control) -> void:
	_parent = parent


func clear_preview() -> void:
	_active = false
	for lbl: Label in _float_labels:
		if is_instance_valid(lbl):
			lbl.queue_free()
	_float_labels.clear()
	for p: PlayerEntity in GameManager.players:
		if p.stone:
			p.stone.clear_preview_modifiers()
		if p.chain:
			p.chain.clear_preview_modifiers()


func show_card_preview(card: CardData, player: PlayerEntity) -> void:
	clear_preview()
	if card == null or player == null:
		return
	_active = true
	var hints: PackedStringArray = []
	var effects: Dictionary = card.effects

	if effects.has("self"):
		hints.append_array(_preview_block(effects["self"], player, true))
	if effects.has("ally"):
		var ally := _get_ally(player)
		if ally:
			hints.append_array(_preview_block(effects["ally"], ally, false))
	if effects.has("enemies"):
		for enemy: PlayerEntity in _get_enemies(player):
			hints.append_array(_preview_block(effects["enemies"], enemy, false))

	if card.effects.has("trap"):
		hints.append("Ловушка: размещение на поле")

	if card.effects.has("cleanse"):
		var r := int(card.effects.get("cleanse", {}).get("radius", 2))
		hints.append("Очищение: радиус %d клеток" % r)

	for i in hints.size():
		_spawn_float(hints[i], i)

	if player.stone:
		player.stone.apply_preview_from_card(card)


func _preview_block(block: Variant, target: PlayerEntity, is_self: bool) -> PackedStringArray:
	var out: PackedStringArray = []
	if typeof(block) != TYPE_DICTIONARY:
		return out
	var b: Dictionary = block
	var prefix := "" if is_self else "Враг: "
	if b.has("attack_boost"):
		out.append("%s+%d ATK" % [prefix, int(b["attack_boost"])])
	if b.has("defense_boost"):
		out.append("%s+%d DEF" % [prefix, int(b["defense_boost"])])
	if b.has("durability_boost"):
		out.append("%s+%d прочность" % [prefix, int(b["durability_boost"])])
	if b.has("heal"):
		out.append("%s+%d лечение" % [prefix, int(b["heal"])])
	if b.has("damage"):
		out.append("%s%d урона" % [prefix, int(b["damage"])])
	if b.has("chain_penalty") or b.has("health_penalty"):
		var pen := int(b.get("chain_penalty", b.get("health_penalty", 0)))
		out.append("%s%d цепь" % [prefix, pen])
	if b.has("speed_penalty"):
		out.append("%s%.1f скорость" % [prefix, float(b["speed_penalty"])])
	if b.has("dodge_boost"):
		out.append("%s+%d%% уклонение" % [prefix, int(b["dodge_boost"])])
	return out


func _spawn_float(text: String, index: int) -> void:
	if _parent == null:
		return
	var lbl := Label.new()
	lbl.text = text
	lbl.add_theme_font_size_override("font_size", 14)
	var positive := text.contains("+")
	lbl.add_theme_color_override("font_color", Color(0.45, 0.95, 0.55) if positive else Color(0.95, 0.55, 0.45))
	lbl.position = Vector2(520, 140 + index * 22)
	_parent.add_child(lbl)
	_float_labels.append(lbl)


func _get_ally(player: PlayerEntity) -> PlayerEntity:
	for p: PlayerEntity in GameManager.players:
		if p != player and p.team_id == player.team_id:
			return p
	return null


func _get_enemies(player: PlayerEntity) -> Array[PlayerEntity]:
	var out: Array[PlayerEntity] = []
	for p: PlayerEntity in GameManager.players:
		if p.team_id != player.team_id:
			out.append(p)
	return out
