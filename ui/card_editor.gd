## card_editor.gd
## Редактор карт — форма и превью по центру.
extends Control

const MODS_PATH := "user://mods"

var _id: LineEdit
var _card_name: LineEdit
var _type: OptionButton
var _desc: TextEdit
var _rarity: OptionButton
var _cost: SpinBox
var _attack: SpinBox
var _defense: SpinBox
var _heal: SpinBox
var _durability: SpinBox
var _damage: SpinBox
var _icon_path: LineEdit
var _status: Label
var _preview: RichTextLabel


func _ready() -> void:
	_build()
	_ensure_mods()


func _build() -> void:
	set_anchors_preset(PRESET_FULL_RECT)
	UIKit.full_bg(self)

	var scroll := ScrollContainer.new()
	scroll.set_anchors_preset(PRESET_FULL_RECT)
	scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	scroll.vertical_scroll_mode = ScrollContainer.SCROLL_MODE_AUTO
	add_child(scroll)

	var center := CenterContainer.new()
	center.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	center.size_flags_vertical = Control.SIZE_SHRINK_BEGIN
	scroll.add_child(center)

	var outer := MarginContainer.new()
	outer.custom_minimum_size = Vector2(1100, 0)
	outer.add_theme_constant_override("margin_left", 24)
	outer.add_theme_constant_override("margin_right", 24)
	outer.add_theme_constant_override("margin_top", 20)
	outer.add_theme_constant_override("margin_bottom", 40)
	center.add_child(outer)

	var col := VBoxContainer.new()
	col.add_theme_constant_override("separation", 14)
	outer.add_child(col)

	col.add_child(UIKit.title_label("Редактор карт", 34))
	col.add_child(UIKit.subtitle_label("Создание JSON без кода → user://mods/"))

	var row := HBoxContainer.new()
	row.alignment = BoxContainer.ALIGNMENT_CENTER
	row.add_theme_constant_override("separation", 20)
	col.add_child(row)

	var form_panel := UIKit.make_panel(Vector2(520, 0))
	row.add_child(form_panel)
	var form := VBoxContainer.new()
	form.add_theme_constant_override("separation", 6)
	form_panel.add_child(form)

	_id = _field_edit(form, "ID (snake_case)", "my_card")
	_card_name = _field_edit(form, "Название", "Новая карта")

	form.add_child(_caption("Тип"))
	_type = OptionButton.new()
	for t in ["attack", "defense", "team_effect", "trap"]:
		_type.add_item(t)
	_type.item_selected.connect(func(_i: int) -> void: _update_preview())
	form.add_child(_type)

	form.add_child(_caption("Описание"))
	_desc = TextEdit.new()
	_desc.custom_minimum_size = Vector2(0, 72)
	_desc.text = "Описание эффекта"
	_desc.text_changed.connect(_update_preview)
	form.add_child(_desc)

	form.add_child(_caption("Редкость"))
	_rarity = OptionButton.new()
	for r in ["common", "uncommon", "rare", "epic"]:
		_rarity.add_item(r)
	form.add_child(_rarity)

	_cost = _spin(form, "Стоимость", 0, 10, 1)
	_attack = _spin(form, "Буст атаки (self)", 0, 20, 0)
	_defense = _spin(form, "Буст защиты (self)", 0, 20, 0)
	_durability = _spin(form, "Буст прочности (self)", 0, 20, 0)
	_heal = _spin(form, "Лечение цепи (self)", 0, 20, 0)
	_damage = _spin(form, "Урон врагам", 0, 20, 0)
	_icon_path = _field_edit(form, "Иконка (путь PNG)", "res://icons/custom.png")

	var icon_btn := Button.new()
	icon_btn.text = "Выбрать PNG…"
	icon_btn.pressed.connect(_pick_icon)
	form.add_child(icon_btn)

	var preview_panel := UIKit.make_panel(Vector2(480, 520))
	row.add_child(preview_panel)
	var pv := VBoxContainer.new()
	preview_panel.add_child(pv)
	pv.add_child(UIKit.body_label("Превью JSON", 16))
	_preview = RichTextLabel.new()
	_preview.size_flags_vertical = Control.SIZE_EXPAND_FILL
	_preview.custom_minimum_size = Vector2(0, 440)
	_preview.bbcode_enabled = true
	_preview.fit_content = false
	_preview.scroll_active = true
	_preview.add_theme_color_override("default_color", UIKit.TEXT)
	pv.add_child(_preview)

	var actions := HBoxContainer.new()
	actions.alignment = BoxContainer.ALIGNMENT_CENTER
	actions.add_theme_constant_override("separation", 12)
	col.add_child(actions)

	var save_btn := UIKit.primary_button("Сохранить в mods/", 220, 44)
	save_btn.pressed.connect(_on_save)
	actions.add_child(save_btn)

	var reload_btn := UIKit.primary_button("Перезагрузить", 180, 44)
	reload_btn.pressed.connect(func() -> void:
		CardSystemService.reload_all_cards()
		_status.text = "Загружено карт: %d" % CardSystemService.get_all_cards().size()
	)
	actions.add_child(reload_btn)

	var back := UIKit.primary_button("В меню", 140, 44)
	back.pressed.connect(func() -> void: GameManager.go_menu())
	actions.add_child(back)

	_status = UIKit.body_label("", 14)
	col.add_child(_status)
	_update_preview()


func _caption(text: String) -> Label:
	var l := Label.new()
	l.text = text
	l.add_theme_color_override("font_color", UIKit.MUTED)
	return l


func _field_edit(parent: Control, caption: String, default_text: String) -> LineEdit:
	parent.add_child(_caption(caption))
	var e := LineEdit.new()
	e.text = default_text
	e.text_changed.connect(func(_t: String) -> void: _update_preview())
	parent.add_child(e)
	return e


func _spin(parent: Control, caption: String, min_v: float, max_v: float, val: float) -> SpinBox:
	parent.add_child(_caption(caption))
	var s := SpinBox.new()
	s.min_value = min_v
	s.max_value = max_v
	s.value = val
	s.allow_greater = false
	s.allow_lesser = false
	s.value_changed.connect(func(_v: float) -> void: _update_preview())
	parent.add_child(s)
	return s


func _build_card_dict() -> Dictionary:
	var effects: Dictionary = {"self": {}}
	var self_fx: Dictionary = effects["self"]
	if int(_attack.value) > 0:
		self_fx["attack_boost"] = int(_attack.value)
	if int(_defense.value) > 0:
		self_fx["defense_boost"] = int(_defense.value)
	if int(_durability.value) > 0:
		self_fx["durability_boost"] = int(_durability.value)
	if int(_heal.value) > 0:
		self_fx["heal"] = int(_heal.value)
	if int(_damage.value) > 0:
		effects["enemies"] = {"damage": int(_damage.value)}
	if self_fx.is_empty():
		effects.erase("self")

	return {
		"id": _id.text.strip_edges(),
		"name": _card_name.text.strip_edges(),
		"type": _type.get_item_text(_type.selected),
		"description": _desc.text.strip_edges(),
		"icon": _icon_path.text.strip_edges(),
		"effects": effects,
		"rarity": _rarity.get_item_text(_rarity.selected),
		"cost": int(_cost.value),
	}


func _update_preview() -> void:
	if _preview == null:
		return
	_preview.text = JSON.stringify(_build_card_dict(), "\t")


func _on_save() -> void:
	var data := _build_card_dict()
	var card := CardData.from_dictionary(data)
	var errors := card.validate()
	if not errors.is_empty():
		_status.add_theme_color_override("font_color", Color(1.0, 0.45, 0.4))
		_status.text = "Ошибка: " + ", ".join(errors)
		return

	var path := MODS_PATH.path_join("%s.json" % card.id)
	var err := DataLoader.save_json_file(path, card.to_dictionary())
	if err != OK:
		_status.add_theme_color_override("font_color", Color(1.0, 0.45, 0.4))
		_status.text = "Не удалось сохранить: %s" % error_string(err)
		return

	CardSystemService.reload_all_cards()
	_status.add_theme_color_override("font_color", Color(0.5, 0.95, 0.55))
	_status.text = "Сохранено: %s (карт: %d)" % [path, CardSystemService.get_all_cards().size()]
	_update_preview()


func _pick_icon() -> void:
	var dialog := FileDialog.new()
	dialog.file_mode = FileDialog.FILE_MODE_OPEN_FILE
	dialog.access = FileDialog.ACCESS_FILESYSTEM
	dialog.filters = PackedStringArray(["*.png ; PNG"])
	dialog.title = "Иконка карты"
	add_child(dialog)
	dialog.file_selected.connect(func(path: String) -> void:
		_icon_path.text = path
		_update_preview()
		dialog.queue_free()
	)
	dialog.canceled.connect(func() -> void: dialog.queue_free())
	dialog.popup_centered_ratio(0.6)


func _ensure_mods() -> void:
	var abs_path := ProjectSettings.globalize_path(MODS_PATH)
	if not DirAccess.dir_exists_absolute(abs_path):
		DirAccess.make_dir_recursive_absolute(abs_path)
