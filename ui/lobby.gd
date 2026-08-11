## lobby.gd
## Лобби 2v2: локальный превью, ENet host/join, заготовки Steam.
extends Control

var _slots_box: VBoxContainer
var _msg: Label
var _ip_edit: LineEdit
var _port_edit: LineEdit
var _lobby_id_edit: LineEdit


func _ready() -> void:
	_build()
	NetworkManager.lobby_updated.connect(_redraw_slots)
	NetworkManager.session_message.connect(func(t: String) -> void: _msg.text = t)
	_redraw_slots(NetworkManager.lobby_slots)


func _build() -> void:
	set_anchors_preset(PRESET_FULL_RECT)
	var bg := ColorRect.new()
	bg.color = Color(0.07, 0.09, 0.13)
	bg.set_anchors_preset(PRESET_FULL_RECT)
	add_child(bg)

	var title := Label.new()
	title.text = "Лобби 2v2"
	title.position = Vector2(40, 24)
	title.add_theme_font_size_override("font_size", 28)
	add_child(title)

	_slots_box = VBoxContainer.new()
	_slots_box.position = Vector2(40, 80)
	_slots_box.custom_minimum_size = Vector2(420, 280)
	_slots_box.add_theme_constant_override("separation", 8)
	add_child(_slots_box)

	var panel := VBoxContainer.new()
	panel.position = Vector2(520, 80)
	panel.custom_minimum_size = Vector2(420, 400)
	panel.add_theme_constant_override("separation", 8)
	add_child(panel)

	var local_btn := Button.new()
	local_btn.text = "Локальное превью (4 слота)"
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

	var host_e := Button.new()
	host_e.text = "Хост ENet"
	host_e.pressed.connect(func() -> void:
		NetworkManager.host_enet(int(_port_edit.text))
	)
	panel.add_child(host_e)

	var join_e := Button.new()
	join_e.text = "Войти ENet"
	join_e.pressed.connect(func() -> void:
		NetworkManager.join_enet(_ip_edit.text, int(_port_edit.text))
	)
	panel.add_child(join_e)

	panel.add_child(_sep("Steam P2P (заготовка)"))
	_lobby_id_edit = LineEdit.new()
	_lobby_id_edit.placeholder_text = "Steam Lobby ID"
	panel.add_child(_lobby_id_edit)

	var host_s := Button.new()
	host_s.text = "Хост Steam"
	host_s.pressed.connect(func() -> void: NetworkManager.host_steam())
	panel.add_child(host_s)

	var join_s := Button.new()
	join_s.text = "Войти Steam"
	join_s.pressed.connect(func() -> void:
		NetworkManager.join_steam(int(_lobby_id_edit.text))
	)
	panel.add_child(join_s)

	var invite := Button.new()
	invite.text = "Пригласить друга"
	invite.pressed.connect(func() -> void: NetworkManager.invite_friend())
	panel.add_child(invite)

	var start := Button.new()
	start.text = "Начать бой"
	start.pressed.connect(_on_start)
	panel.add_child(start)

	var back := Button.new()
	back.text = "Назад"
	back.pressed.connect(func() -> void: GameManager.go_menu())
	panel.add_child(back)

	_msg = Label.new()
	_msg.position = Vector2(40, 640)
	_msg.size = Vector2(900, 40)
	add_child(_msg)


func _sep(text: String) -> Label:
	var l := Label.new()
	l.text = text
	return l


func _redraw_slots(slots: Array) -> void:
	for c in _slots_box.get_children():
		c.queue_free()
	for i in slots.size():
		var s: Dictionary = slots[i]
		var row := HBoxContainer.new()
		var info := Label.new()
		info.custom_minimum_size = Vector2(260, 28)
		info.text = "[T%d] %s %s" % [
			int(s["team"]) + 1,
			str(s["name"]),
			"✓" if s["ready"] else "…",
		]
		row.add_child(info)

		var team_btn := Button.new()
		team_btn.text = "Сменить команду"
		var slot_i := i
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
