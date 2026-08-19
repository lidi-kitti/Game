## lobby.gd
## Лобби 2v2 — две колонки по центру.
extends Control

var _slots_box: VBoxContainer
var _msg: Label
var _ip_edit: LineEdit
var _port_edit: LineEdit
var _lobby_id_edit: LineEdit


func _ready() -> void:
	_build()
	NetworkManager.lobby_updated.connect(_redraw_slots)
	NetworkManager.session_message.connect(func(t: String) -> void:
		if _msg:
			_msg.text = t
	)
	_redraw_slots(NetworkManager.lobby_slots)


func _build() -> void:
	set_anchors_preset(PRESET_FULL_RECT)
	UIKit.full_bg(self)

	var col := UIKit.centered_column(self, 980, 18)
	col.add_child(UIKit.title_label("Лобби 2v2", 36))
	col.add_child(UIKit.subtitle_label("2 команды × 2 игрока. Локально, ENet или Steam."))

	var row := HBoxContainer.new()
	row.alignment = BoxContainer.ALIGNMENT_CENTER
	row.add_theme_constant_override("separation", 24)
	col.add_child(row)

	# Левая панель — слоты
	var left := UIKit.make_panel(Vector2(460, 0))
	row.add_child(left)
	var left_v := VBoxContainer.new()
	left_v.add_theme_constant_override("separation", 10)
	left.add_child(left_v)
	left_v.add_child(UIKit.body_label("Слоты игроков", 16))
	_slots_box = VBoxContainer.new()
	_slots_box.add_theme_constant_override("separation", 8)
	left_v.add_child(_slots_box)

	# Правая панель — сеть
	var right := UIKit.make_panel(Vector2(460, 0))
	row.add_child(right)
	var panel := VBoxContainer.new()
	panel.add_theme_constant_override("separation", 8)
	right.add_child(panel)

	var local_btn := UIKit.primary_button("Локальное превью (4 слота)", 400, 40)
	local_btn.pressed.connect(func() -> void: NetworkManager.host_local_preview())
	panel.add_child(local_btn)

	panel.add_child(_sep("ENet"))
	_ip_edit = LineEdit.new()
	_ip_edit.placeholder_text = "IP (для join)"
	_ip_edit.text = "127.0.0.1"
	panel.add_child(_ip_edit)

	_port_edit = LineEdit.new()
	_port_edit.placeholder_text = "Порт"
	_port_edit.text = str(NetworkManager.DEFAULT_PORT)
	panel.add_child(_port_edit)

	var host_e := UIKit.primary_button("Хост ENet", 400, 36)
	host_e.pressed.connect(func() -> void: NetworkManager.host_enet(int(_port_edit.text)))
	panel.add_child(host_e)

	var join_e := UIKit.primary_button("Войти ENet", 400, 36)
	join_e.pressed.connect(func() -> void:
		NetworkManager.join_enet(_ip_edit.text, int(_port_edit.text))
	)
	panel.add_child(join_e)

	panel.add_child(_sep("Steam P2P"))
	_lobby_id_edit = LineEdit.new()
	_lobby_id_edit.placeholder_text = "Steam Lobby ID"
	panel.add_child(_lobby_id_edit)

	var host_s := UIKit.primary_button("Хост Steam", 400, 36)
	host_s.pressed.connect(func() -> void: NetworkManager.host_steam())
	panel.add_child(host_s)

	var join_s := UIKit.primary_button("Войти Steam", 400, 36)
	join_s.pressed.connect(func() -> void:
		NetworkManager.join_steam(int(_lobby_id_edit.text))
	)
	panel.add_child(join_s)

	var invite := UIKit.primary_button("Пригласить друга", 400, 36)
	invite.pressed.connect(func() -> void: NetworkManager.invite_friend())
	panel.add_child(invite)

	var actions := HBoxContainer.new()
	actions.alignment = BoxContainer.ALIGNMENT_CENTER
	actions.add_theme_constant_override("separation", 12)
	col.add_child(actions)

	var start := UIKit.primary_button("Начать бой", 220, 44)
	start.pressed.connect(_on_start)
	actions.add_child(start)

	var back := UIKit.primary_button("Назад", 160, 44)
	back.pressed.connect(func() -> void: GameManager.go_menu())
	actions.add_child(back)

	_msg = UIKit.body_label("", 14)
	_msg.add_theme_color_override("font_color", UIKit.MUTED)
	col.add_child(_msg)


func _sep(text: String) -> Label:
	var l := UIKit.body_label(text, 13)
	l.add_theme_color_override("font_color", UIKit.ACCENT)
	l.horizontal_alignment = HORIZONTAL_ALIGNMENT_LEFT
	return l


func _redraw_slots(slots: Array) -> void:
	if _slots_box == null:
		return
	for c in _slots_box.get_children():
		c.queue_free()
	for i in slots.size():
		var s: Dictionary = slots[i]
		var row := HBoxContainer.new()
		row.add_theme_constant_override("separation", 8)
		var info := Label.new()
		info.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		info.add_theme_color_override("font_color", UIKit.TEXT)
		info.text = "[T%d] %s %s" % [
			int(s["team"]) + 1,
			str(s["name"]),
			"✓" if s["ready"] else "…",
		]
		row.add_child(info)

		var slot_i := i
		var team_btn := Button.new()
		team_btn.text = "Команда"
		team_btn.pressed.connect(func() -> void:
			NetworkManager.assign_team(slot_i, 1 - int(NetworkManager.lobby_slots[slot_i]["team"]))
		)
		row.add_child(team_btn)

		var ready_btn := Button.new()
		ready_btn.text = "Ready"
		ready_btn.pressed.connect(func() -> void:
			var cur: bool = bool(NetworkManager.lobby_slots[slot_i]["ready"])
			NetworkManager.set_ready(slot_i, not cur)
		)
		row.add_child(ready_btn)
		_slots_box.add_child(row)


func _on_start() -> void:
	if not NetworkManager.all_ready():
		_msg.text = "Не все готовы (нужно ≥2 занятых слота с Ready)"
		return
	GameManager.start_local_battle()
