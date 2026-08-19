## chain.gd
## Цепь — защита позади камня. Прочность, сегменты, анимация разрушения.
class_name Chain
extends Node2D

signal damaged(amount: int, remaining: int)
signal healed(amount: int, remaining: int)
signal reinforced(amount: int)
signal destroyed()
signal stats_changed()

@export var max_durability: int = 10
@export var base_defense: int = 0

var durability: int = 10
var defense: int = 0
var segments: Array[Node2D] = []
var _is_destroyed: bool = false

var _bar_bg: ColorRect
var _bar_fg: ColorRect
var _label: Label


func _ready() -> void:
	_build_visual()
	reset_stats()


func reset_stats() -> void:
	durability = max_durability
	defense = base_defense
	_is_destroyed = false
	visible = true
	modulate = Color.WHITE
	_rebuild_segments()
	_refresh_ui()
	stats_changed.emit()


func is_intact() -> bool:
	return not _is_destroyed and durability > 0


func take_damage(amount: int) -> void:
	if _is_destroyed or amount <= 0:
		return
	durability = maxi(0, durability - amount)
	damaged.emit(amount, durability)
	_pop_segments_for_damage(amount)
	_refresh_ui()
	stats_changed.emit()
	if durability <= 0:
		_play_destroy()


func heal(amount: int) -> void:
	if _is_destroyed or amount <= 0:
		return
	var before := durability
	durability = mini(max_durability, durability + amount)
	var gained := durability - before
	if gained > 0:
		healed.emit(gained, durability)
		_rebuild_segments()
		_refresh_ui()
		stats_changed.emit()


func reinforce(amount: int) -> void:
	if amount <= 0:
		return
	max_durability += amount
	durability += amount
	reinforced.emit(amount)
	_rebuild_segments()
	_refresh_ui()
	stats_changed.emit()


func add_defense(amount: int) -> void:
	defense += amount
	stats_changed.emit()
	_refresh_ui()


func apply_preview_boost(durability: int = 0, defense_amount: int = 0) -> void:
	if _bar_fg:
		_bar_fg.modulate = Color(0.7, 1.0, 0.75)
	if _label:
		_label.text = "%d/%d DEF%d (превью +%d)" % [durability + self.durability, max_durability + durability, defense + defense_amount, durability + defense_amount]


func clear_preview_modifiers() -> void:
	modulate = Color.WHITE
	_refresh_ui()


func _play_destroy() -> void:
	_is_destroyed = true
	# Разлетающиеся звенья
	for seg: Node2D in segments:
		var tween := create_tween()
		var dir := Vector2(randf_range(-1, 1), randf_range(-1, 1)).normalized()
		tween.tween_property(seg, "position", seg.position + dir * randf_range(40, 90), 0.45)
		tween.parallel().tween_property(seg, "modulate:a", 0.0, 0.45)
		tween.parallel().tween_property(seg, "rotation", randf_range(-2, 2), 0.45)
	var fade := create_tween()
	fade.tween_interval(0.5)
	fade.tween_callback(func() -> void:
		destroyed.emit()
		visible = false
	)


func _build_visual() -> void:
	_bar_bg = ColorRect.new()
	_bar_bg.size = Vector2(80, 8)
	_bar_bg.position = Vector2(-40, -36)
	_bar_bg.color = Color(0.15, 0.15, 0.2, 0.85)
	add_child(_bar_bg)

	_bar_fg = ColorRect.new()
	_bar_fg.size = Vector2(80, 8)
	_bar_fg.position = Vector2(-40, -36)
	_bar_fg.color = Color(0.35, 0.75, 0.95)
	add_child(_bar_fg)

	_label = Label.new()
	_label.position = Vector2(-40, -54)
	_label.size = Vector2(80, 18)
	_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_label.add_theme_font_size_override("font_size", 11)
	add_child(_label)


func _rebuild_segments() -> void:
	for seg: Node2D in segments:
		seg.queue_free()
	segments.clear()

	var count := maxi(1, durability)
	var spacing := 14.0
	var start_x := -((count - 1) * spacing) * 0.5
	for i in count:
		var link := Polygon2D.new()
		link.polygon = PackedVector2Array([
			Vector2(-5, -4), Vector2(5, -4), Vector2(5, 4), Vector2(-5, 4)
		])
		link.color = _link_color()
		link.position = Vector2(start_x + i * spacing, 0)
		add_child(link)
		segments.append(link)


func _pop_segments_for_damage(_amount: int) -> void:
	# Упрощаем: полная пересборка по текущей прочности
	_rebuild_segments()


func _link_color() -> Color:
	var t := float(durability) / float(maxi(1, max_durability))
	if defense > 0:
		return Color(0.55, 0.75, 1.0).lerp(Color(0.9, 0.95, 1.0), t)
	return Color(0.7, 0.55, 0.35).lerp(Color(0.95, 0.85, 0.45), t)


func _refresh_ui() -> void:
	if _bar_fg and _bar_bg:
		var ratio := float(durability) / float(maxi(1, max_durability))
		_bar_fg.size.x = _bar_bg.size.x * ratio
		_bar_fg.color = Color(0.9, 0.3, 0.25).lerp(Color(0.35, 0.85, 0.45), ratio)
	if _label:
		_label.text = "%d/%d DEF%d" % [durability, max_durability, defense]
