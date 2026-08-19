## card.gd
## UI-представление карты. Данные — CardData; этот узел только отображает и сигналит выбор.
class_name CardView
extends PanelContainer

signal card_clicked(card_id: String)
signal card_hovered(card_id: String)
signal card_unhovered()

const CARD_SIZE := Vector2(150, 200)
const TEXT_COLOR := Color(0.95, 0.96, 0.98)
const MUTED_COLOR := Color(0.75, 0.8, 0.88)

const COLLECTION_NAMES := {
	CardData.CardCollection.STONE: "Камень",
	CardData.CardCollection.CHAIN: "Цепь",
	CardData.CardCollection.SPECIAL: "Спец.",
}

var card_data: CardData
var card_id: String = ""
var selected: bool = false

var _name_label: Label
var _type_label: Label
var _desc_label: Label
var _cost_label: Label
var _collection_label: Label
var _button: Button


func _ready() -> void:
	custom_minimum_size = CARD_SIZE
	size = CARD_SIZE
	size_flags_horizontal = Control.SIZE_SHRINK_BEGIN
	size_flags_vertical = Control.SIZE_SHRINK_BEGIN
	mouse_filter = Control.MOUSE_FILTER_STOP
	_build()
	if card_data:
		_refresh()


func bind_data(data: CardData) -> void:
	card_data = data
	card_id = data.id if data else ""
	if is_node_ready() and _name_label != null:
		_refresh()


func set_selected(value: bool) -> void:
	selected = value
	modulate = Color(1.2, 1.25, 0.9) if selected else Color.WHITE
	_apply_type_tint()


func _build() -> void:
	var style := StyleBoxFlat.new()
	style.bg_color = Color(0.16, 0.19, 0.26, 1.0)
	style.set_border_width_all(3)
	style.border_color = Color(0.7, 0.75, 0.85)
	style.set_corner_radius_all(10)
	style.content_margin_left = 8
	style.content_margin_right = 8
	style.content_margin_top = 8
	style.content_margin_bottom = 8
	add_theme_stylebox_override("panel", style)

	var vbox := VBoxContainer.new()
	vbox.add_theme_constant_override("separation", 4)
	vbox.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	vbox.offset_left = 4
	vbox.offset_top = 4
	vbox.offset_right = -4
	vbox.offset_bottom = -4
	vbox.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(vbox)

	var top_row := HBoxContainer.new()
	top_row.mouse_filter = Control.MOUSE_FILTER_IGNORE
	vbox.add_child(top_row)

	_collection_label = Label.new()
	_collection_label.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_collection_label.add_theme_font_size_override("font_size", 10)
	_collection_label.add_theme_color_override("font_color", MUTED_COLOR)
	_collection_label.mouse_filter = Control.MOUSE_FILTER_IGNORE
	top_row.add_child(_collection_label)

	_cost_label = Label.new()
	_cost_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	_cost_label.add_theme_color_override("font_color", Color(1.0, 0.85, 0.35))
	_cost_label.add_theme_font_size_override("font_size", 14)
	_cost_label.mouse_filter = Control.MOUSE_FILTER_IGNORE
	top_row.add_child(_cost_label)

	_name_label = Label.new()
	_name_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_name_label.max_lines_visible = 2
	_name_label.add_theme_font_size_override("font_size", 14)
	_name_label.add_theme_color_override("font_color", TEXT_COLOR)
	_name_label.mouse_filter = Control.MOUSE_FILTER_IGNORE
	vbox.add_child(_name_label)

	_type_label = Label.new()
	_type_label.add_theme_font_size_override("font_size", 10)
	_type_label.add_theme_color_override("font_color", MUTED_COLOR)
	_type_label.mouse_filter = Control.MOUSE_FILTER_IGNORE
	vbox.add_child(_type_label)

	_desc_label = Label.new()
	_desc_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_desc_label.max_lines_visible = 4
	_desc_label.clip_text = true
	_desc_label.add_theme_font_size_override("font_size", 11)
	_desc_label.add_theme_color_override("font_color", TEXT_COLOR)
	_desc_label.size_flags_vertical = Control.SIZE_EXPAND_FILL
	_desc_label.mouse_filter = Control.MOUSE_FILTER_IGNORE
	vbox.add_child(_desc_label)

	_button = Button.new()
	_button.text = "Выбрать"
	_button.custom_minimum_size = Vector2(0, 28)
	_button.add_theme_font_size_override("font_size", 12)
	_button.pressed.connect(_on_pressed)
	vbox.add_child(_button)

	mouse_entered.connect(_on_mouse_entered)
	mouse_exited.connect(_on_mouse_exited)
	gui_input.connect(_on_gui_input)


func _on_mouse_entered() -> void:
	if not card_id.is_empty():
		card_hovered.emit(card_id)


func _on_mouse_exited() -> void:
	card_unhovered.emit()


func _refresh() -> void:
	if card_data == null or _name_label == null:
		return
	_name_label.text = card_data.name
	_type_label.text = card_data.type_as_string().to_upper()
	_desc_label.text = card_data.description
	_cost_label.text = "⚡%d" % card_data.cost
	if _collection_label:
		_collection_label.text = COLLECTION_NAMES.get(card_data.collection, "?")
	tooltip_text = card_data.description
	_apply_type_tint()


func _apply_type_tint() -> void:
	var style := StyleBoxFlat.new()
	style.bg_color = Color(0.18, 0.22, 0.3, 1.0) if not selected else Color(0.28, 0.3, 0.22, 1.0)
	style.set_border_width_all(3)
	style.set_corner_radius_all(10)
	style.content_margin_left = 8
	style.content_margin_right = 8
	style.content_margin_top = 8
	style.content_margin_bottom = 8
	match card_data.type if card_data else CardData.CardType.ATTACK:
		CardData.CardType.ATTACK:
			style.border_color = Color(0.95, 0.45, 0.28)
		CardData.CardType.DEFENSE:
			style.border_color = Color(0.4, 0.75, 1.0)
		CardData.CardType.TEAM_EFFECT:
			style.border_color = Color(0.8, 0.5, 1.0)
		CardData.CardType.TRAP:
			style.border_color = Color(0.55, 0.9, 0.4)
		CardData.CardType.CLEANSE:
			style.border_color = Color(0.5, 0.95, 0.85)
		_:
			style.border_color = Color(0.7, 0.75, 0.85)
	add_theme_stylebox_override("panel", style)


func _on_pressed() -> void:
	card_clicked.emit(card_id)


func _on_gui_input(event: InputEvent) -> void:
	if event is InputEventMouseButton and event.pressed and event.button_index == MOUSE_BUTTON_LEFT:
		card_clicked.emit(card_id)
