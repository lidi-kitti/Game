## menu.gd
## Главное меню: локальный бой, лобби, редактор карт.
extends Control

var _status: Label


func _ready() -> void:
	_build()
	NetworkManager.session_message.connect(func(t: String) -> void:
		if _status:
			_status.text = t
	)


func _build() -> void:
	set_anchors_preset(PRESET_FULL_RECT)

	var bg := ColorRect.new()
	bg.color = Color(0.06, 0.08, 0.12)
	bg.set_anchors_preset(PRESET_FULL_RECT)
	add_child(bg)

	# Лёгкий градиентный акцент
	var accent := ColorRect.new()
	accent.color = Color(0.15, 0.28, 0.38, 0.5)
	accent.position = Vector2(0, 0)
	accent.size = Vector2(1000, 220)
	add_child(accent)

	var title := Label.new()
	title.text = "ЛОБ В ЛОБ"
	title.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	title.set_anchors_preset(PRESET_TOP_WIDE)
	title.offset_top = 48
	title.offset_bottom = 110
	title.add_theme_font_size_override("font_size", 48)
	add_child(title)

	var sub := Label.new()
	sub.text = "Chain Breaker — карточная дуэль 2v2\nРазрушь цепь врага. Сохрани свою."
	sub.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	sub.position = Vector2(150, 120)
	sub.size = Vector2(700, 60)
	sub.add_theme_font_size_override("font_size", 16)
	add_child(sub)

	var vbox := VBoxContainer.new()
	vbox.position = Vector2(350, 220)
	vbox.custom_minimum_size = Vector2(300, 280)
	vbox.add_theme_constant_override("separation", 12)
	add_child(vbox)

	_add_btn(vbox, "Локальный бой (тест 2v2)", func() -> void:
		NetworkManager.host_local_preview()
		GameManager.start_local_battle()
	)
	_add_btn(vbox, "Сетевое лобби", func() -> void: GameManager.go_lobby())
	_add_btn(vbox, "Редактор карт", func() -> void: GameManager.go_card_editor())
	_add_btn(vbox, "Перезагрузить карты", func() -> void:
		CardSystemService.reload_all_cards()
		_status.text = "Карт загружено: %d" % CardSystemService.get_all_cards().size()
	)

	_status = Label.new()
	_status.position = Vector2(40, 640)
	_status.size = Vector2(920, 40)
	_status.text = "Карт в колоде контента: %d" % CardSystemService.get_all_cards().size()
	add_child(_status)


func _add_btn(parent: Control, text: String, cb: Callable) -> void:
	var b := Button.new()
	b.text = text
	b.custom_minimum_size = Vector2(300, 44)
	b.pressed.connect(cb)
	parent.add_child(b)
