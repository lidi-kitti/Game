## card.gd
## UI-представление карты. Данные — CardData; этот узел только отображает и сигналит выбор.
class_name CardView
extends PanelContainer

signal card_clicked(card_id: String)

var card_data: CardData
var card_id: String = ""
var selected: bool = false

var _name_label: Label
var _type_label: Label
var _desc_label: Label
var _cost_label: Label
var _button: Button


func _ready() -> void:
	custom_minimum_size = Vector2(140, 190)
	_build()
	if card_data:
		bind_data(card_data)


func bind_data(data: CardData) -> void:
	card_data = data
	card_id = data.id if data else ""
	if is_node_ready() and _name_label != null:
		_refresh()


func set_selected(value: bool) -> void:
	selected = value
	modulate = Color(1.15, 1.2, 0.85) if selected else Color.WHITE


func _build() -> void:
	var vbox := VBoxContainer.new()
	vbox.add_theme_constant_override("separation", 4)
	add_child(vbox)

	_cost_label = Label.new()
	_cost_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	vbox.add_child(_cost_label)

	_name_label = Label.new()
	_name_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_name_label.add_theme_font_size_override("font_size", 14)
	vbox.add_child(_name_label)

	_type_label = Label.new()
	_type_label.add_theme_font_size_override("font_size", 11)
	vbox.add_child(_type_label)

	_desc_label = Label.new()
	_desc_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_desc_label.add_theme_font_size_override("font_size", 10)
	_desc_label.size_flags_vertical = Control.SIZE_EXPAND_FILL
	vbox.add_child(_desc_label)

	_button = Button.new()
	_button.text = "Выбрать"
	_button.pressed.connect(_on_pressed)
	vbox.add_child(_button)

	# Клик по всей панели
	gui_input.connect(_on_gui_input)


func _refresh() -> void:
	if card_data == null:
		return
	_name_label.text = card_data.name
	_type_label.text = card_data.type_as_string().to_upper()
	_desc_label.text = card_data.description
	_cost_label.text = "⚡ %d" % card_data.cost
	tooltip_text = card_data.description
	_apply_type_tint()


func _apply_type_tint() -> void:
	var style := StyleBoxFlat.new()
	style.bg_color = Color(0.12, 0.14, 0.18, 0.95)
	style.set_border_width_all(2)
	style.set_corner_radius_all(8)
	style.content_margin_left = 8
	style.content_margin_right = 8
	style.content_margin_top = 8
	style.content_margin_bottom = 8
	match card_data.type:
		CardData.CardType.ATTACK:
			style.border_color = Color(0.9, 0.4, 0.25)
		CardData.CardType.DEFENSE:
			style.border_color = Color(0.35, 0.65, 0.95)
		CardData.CardType.TEAM_EFFECT:
			style.border_color = Color(0.75, 0.45, 0.95)
		CardData.CardType.TRAP:
			style.border_color = Color(0.55, 0.85, 0.35)
		_:
			style.border_color = Color(0.5, 0.5, 0.5)
	add_theme_stylebox_override("panel", style)


func _on_pressed() -> void:
	card_clicked.emit(card_id)


func _on_gui_input(event: InputEvent) -> void:
	if event is InputEventMouseButton and event.pressed and event.button_index == MOUSE_BUTTON_LEFT:
		card_clicked.emit(card_id)
