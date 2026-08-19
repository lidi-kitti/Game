## customization.gd
## Кастомизация внешнего вида камня.
extends Control

var _texture_list: ItemList
var _size_slider: HSlider
var _glow_check: CheckBox
var _color_r: HSlider
var _color_g: HSlider
var _color_b: HSlider
var _glow_r: HSlider
var _glow_g: HSlider
var _glow_b: HSlider
var _preview: Polygon2D
var _status: Label


func _ready() -> void:
	_build()
	UserPreferences.preferences_changed.connect(_refresh_preview)


func _build() -> void:
	set_anchors_preset(PRESET_FULL_RECT)
	UIKit.full_bg(self)

	var scroll := ScrollContainer.new()
	scroll.set_anchors_preset(PRESET_FULL_RECT)
	scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	add_child(scroll)

	var center := CenterContainer.new()
	center.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	scroll.add_child(center)

	var outer := MarginContainer.new()
	outer.custom_minimum_size = Vector2(900, 0)
	outer.add_theme_constant_override("margin_top", 24)
	outer.add_theme_constant_override("margin_bottom", 40)
	center.add_child(outer)

	var col := VBoxContainer.new()
	col.add_theme_constant_override("separation", 14)
	outer.add_child(col)

	col.add_child(UIKit.title_label("Кастомизация камня", 34))
	col.add_child(UIKit.subtitle_label("Настройки сохраняются в user://user_data/user_preferences.json"))

	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 20)
	col.add_child(row)

	var left := UIKit.make_panel(Vector2(420, 0))
	row.add_child(left)
	var form := VBoxContainer.new()
	form.add_theme_constant_override("separation", 8)
	left.add_child(form)

	form.add_child(UIKit.body_label("Текстура камня", 16))
	_texture_list = ItemList.new()
	_texture_list.custom_minimum_size = Vector2(0, 160)
	_texture_list.item_selected.connect(_on_texture_selected)
	form.add_child(_texture_list)

	form.add_child(UIKit.body_label("Размер (визуал)", 14))
	_size_slider = _slider(0.5, 1.5, UserPreferences.size_scale)
	form.add_child(_size_slider)

	form.add_child(UIKit.body_label("Базовый цвет (RGB)", 14))
	_color_r = _slider(0.0, 1.0, UserPreferences.base_color.r)
	_color_g = _slider(0.0, 1.0, UserPreferences.base_color.g)
	_color_b = _slider(0.0, 1.0, UserPreferences.base_color.b)
	form.add_child(_color_r)
	form.add_child(_color_g)
	form.add_child(_color_b)

	_glow_check = CheckBox.new()
	_glow_check.text = "Эффект свечения"
	_glow_check.button_pressed = UserPreferences.glow_enabled
	_glow_check.toggled.connect(func(_v: bool) -> void: _refresh_preview())
	form.add_child(_glow_check)

	form.add_child(UIKit.body_label("Цвет свечения (RGB)", 14))
	_glow_r = _slider(0.0, 1.0, UserPreferences.glow_color.r)
	_glow_g = _slider(0.0, 1.0, UserPreferences.glow_color.g)
	_glow_b = _slider(0.0, 1.0, UserPreferences.glow_color.b)
	form.add_child(_glow_r)
	form.add_child(_glow_g)
	form.add_child(_glow_b)

	var right := UIKit.make_panel(Vector2(360, 360))
	row.add_child(right)
	var pv_box := VBoxContainer.new()
	right.add_child(pv_box)
	pv_box.add_child(UIKit.body_label("Превью", 16))
	var preview_holder := Control.new()
	preview_holder.custom_minimum_size = Vector2(300, 260)
	pv_box.add_child(preview_holder)
	_preview = Polygon2D.new()
	_preview.polygon = _circle(40, 20)
	_preview.position = Vector2(150, 130)
	preview_holder.add_child(_preview)

	var actions := HBoxContainer.new()
	actions.alignment = BoxContainer.ALIGNMENT_CENTER
	actions.add_theme_constant_override("separation", 12)
	col.add_child(actions)

	var save := UIKit.primary_button("Сохранить", 180, 44)
	save.pressed.connect(_on_save)
	actions.add_child(save)

	var reset := UIKit.primary_button("Сбросить", 160, 44)
	reset.pressed.connect(_on_reset)
	actions.add_child(reset)

	var back := UIKit.primary_button("В меню", 140, 44)
	back.pressed.connect(func() -> void: GameManager.go_menu())
	actions.add_child(back)

	_status = UIKit.body_label("", 14)
	col.add_child(_status)

	_populate_textures()
	_refresh_preview()


func _slider(min_v: float, max_v: float, val: float) -> HSlider:
	var s := HSlider.new()
	s.min_value = min_v
	s.max_value = max_v
	s.step = 0.01
	s.value = val
	s.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	s.value_changed.connect(func(_v: float) -> void: _refresh_preview())
	return s


func _populate_textures() -> void:
	_texture_list.clear()
	var files := UserPreferences.list_available_textures()
	if files.is_empty():
		_texture_list.add_item("(нет PNG — см. stone_textures/)")
		return
	for f in files:
		_texture_list.add_item(f)
		if f == UserPreferences.stone_texture:
			_texture_list.select(_texture_list.item_count - 1)


func _on_texture_selected(index: int) -> void:
	if index >= 0:
		UserPreferences.stone_texture = _texture_list.get_item_text(index)
	_refresh_preview()


func _refresh_preview() -> void:
	if _preview == null:
		return
	_preview.color = Color(_color_r.value, _color_g.value, _color_b.value)
	var sc := _size_slider.value
	_preview.scale = Vector2(sc, sc)
	if _glow_check.button_pressed:
		_preview.modulate = Color(_glow_r.value, _glow_g.value, _glow_b.value, 1.0)
	else:
		_preview.modulate = Color.WHITE


func _on_save() -> void:
	var sel := _texture_list.get_selected_items()
	if sel.size() > 0:
		UserPreferences.stone_texture = _texture_list.get_item_text(sel[0])
	UserPreferences.base_color = Color(_color_r.value, _color_g.value, _color_b.value)
	UserPreferences.glow_enabled = _glow_check.button_pressed
	UserPreferences.glow_color = Color(_glow_r.value, _glow_g.value, _glow_b.value)
	UserPreferences.size_scale = _size_slider.value
	var err := UserPreferences.save_preferences()
	_status.text = "Сохранено" if err == OK else "Ошибка сохранения"
	_status.add_theme_color_override("font_color", Color(0.5, 0.95, 0.55) if err == OK else Color(1, 0.45, 0.4))


func _on_reset() -> void:
	UserPreferences.reset_to_defaults()
	_size_slider.value = UserPreferences.size_scale
	_color_r.value = UserPreferences.base_color.r
	_color_g.value = UserPreferences.base_color.g
	_color_b.value = UserPreferences.base_color.b
	_glow_check.button_pressed = UserPreferences.glow_enabled
	_glow_r.value = UserPreferences.glow_color.r
	_glow_g.value = UserPreferences.glow_color.g
	_glow_b.value = UserPreferences.glow_color.b
	_populate_textures()
	_refresh_preview()
	_status.text = "Настройки сброшены"


func _circle(r: float, seg: int) -> PackedVector2Array:
	var pts: PackedVector2Array = []
	for i in seg:
		var a := TAU * float(i) / float(seg)
		pts.append(Vector2(cos(a), sin(a)) * r)
	return pts
