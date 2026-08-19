## menu.gd
## Главное меню — контент по центру экрана.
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
	UIKit.full_bg(self)

	# Верхний акцент на всю ширину
	var accent := ColorRect.new()
	accent.color = Color(UIKit.ACCENT, 0.35)
	accent.set_anchors_preset(PRESET_TOP_WIDE)
	accent.offset_bottom = 200
	accent.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(accent)

	var col := UIKit.centered_column(self, 420, 16)

	col.add_child(UIKit.title_label("ЛОБ В ЛОБ", 52))
	col.add_child(UIKit.subtitle_label("Chain Breaker — карточная дуэль 2v2\nРазрушь цепь врага. Сохрани свою."))

	var spacer := Control.new()
	spacer.custom_minimum_size = Vector2(0, 12)
	col.add_child(spacer)

	_add_btn(col, "Локальный бой (2v2)", func() -> void:
		NetworkManager.host_local_preview()
		GameManager.start_local_battle()
	)
	_add_btn(col, "Сетевое лобби", func() -> void: GameManager.go_lobby())
	_add_btn(col, "Кастомизация камня", func() -> void: GameManager.go_customization())
	_add_btn(col, "Редактор карт", func() -> void: GameManager.go_card_editor())
	_add_btn(col, "Перезагрузить карты", func() -> void:
		CardSystemService.reload_all_cards()
		_status.text = "Карт загружено: %d" % CardSystemService.get_all_cards().size()
	)

	_status = UIKit.body_label("Карт в колоде: %d" % CardSystemService.get_all_cards().size(), 14)
	_status.add_theme_color_override("font_color", UIKit.MUTED)
	col.add_child(_status)


func _add_btn(parent: Control, text: String, cb: Callable) -> void:
	var b := UIKit.primary_button(text)
	b.pressed.connect(cb)
	parent.add_child(b)
