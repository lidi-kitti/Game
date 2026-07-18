## menu.gd
## Главное меню: локальный кооп или Steam (хост / join / инвайт).
extends Control

@onready var status_label: Label = %StatusLabel
@onready var steam_box: VBoxContainer = %SteamBox
@onready var lobby_box: VBoxContainer = %LobbyBox
@onready var members_label: Label = %MembersLabel
@onready var lobby_id_edit: LineEdit = %LobbyIdEdit
@onready var lobby_list: ItemList = %LobbyList
@onready var btn_local: Button = %BtnLocal
@onready var btn_host: Button = %BtnHost
@onready var btn_join: Button = %BtnJoin
@onready var btn_refresh: Button = %BtnRefresh
@onready var btn_invite: Button = %BtnInvite
@onready var btn_start: Button = %BtnStart
@onready var btn_leave: Button = %BtnLeave


func _ready() -> void:
	btn_local.pressed.connect(_on_local)
	btn_host.pressed.connect(_on_host)
	btn_join.pressed.connect(_on_join)
	btn_refresh.pressed.connect(_on_refresh)
	btn_invite.pressed.connect(_on_invite)
	btn_start.pressed.connect(_on_start)
	btn_leave.pressed.connect(_on_leave)
	lobby_list.item_activated.connect(_on_lobby_activated)

	Network.session_message.connect(_set_status)
	Network.connection_failed.connect(_on_fail)
	Network.peer_connected.connect(_on_peer_connected)
	SteamService.lobby_list_updated.connect(_on_lobby_list)
	SteamService.steam_ready.connect(_on_steam_ready)
	SteamService.lobby_member_update.connect(_refresh_members)
	SteamService.lobby_ready.connect(_on_lobby_ready)

	lobby_box.visible = false
	_update_steam_ui(SteamService.is_available)
	if SteamService.is_initialized:
		_set_status("Steam: %s" % SteamService.steam_name)
	elif not SteamService.is_available:
		_set_status("Steam недоступен — только локальный кооп. См. README → GodotSteam.")


func _on_steam_ready(ok: bool, message: String) -> void:
	_update_steam_ui(ok)
	_set_status(message)


func _update_steam_ui(ok: bool) -> void:
	steam_box.modulate.a = 1.0 if ok else 0.45
	btn_host.disabled = not ok
	btn_join.disabled = not ok
	btn_refresh.disabled = not ok


func _set_status(text: String) -> void:
	status_label.text = text


func _on_fail(reason: String) -> void:
	_set_status("Ошибка: %s" % reason)
	lobby_box.visible = false


func _on_local() -> void:
	Network.play_local()


func _on_host() -> void:
	_set_status("Создание лобби…")
	Network.host_steam_lobby()


func _on_join() -> void:
	var text := lobby_id_edit.text.strip_edges()
	if text.is_valid_int():
		Network.join_steam_lobby(int(text))
		return
	# Если выбран элемент списка
	var selected := lobby_list.get_selected_items()
	if selected.size() > 0:
		var id: int = int(lobby_list.get_item_metadata(selected[0]))
		Network.join_steam_lobby(id)
	else:
		_set_status("Введите Lobby ID или выберите лобби из списка")


func _on_refresh() -> void:
	_set_status("Поиск лобби…")
	lobby_list.clear()
	SteamService.request_lobby_list()


func _on_lobby_list(lobbies: Array) -> void:
	lobby_list.clear()
	for lobby_id in lobbies:
		var id: int = int(lobby_id)
		var name: String = SteamService.get_lobby_name(id)
		if name.is_empty():
			name = "Лобби %d" % id
		var idx := lobby_list.add_item(name)
		lobby_list.set_item_metadata(idx, id)
	_set_status("Найдено лобби: %d" % lobbies.size())


func _on_lobby_activated(index: int) -> void:
	var id: int = int(lobby_list.get_item_metadata(index))
	Network.join_steam_lobby(id)


func _on_lobby_ready(lobby_id: int) -> void:
	lobby_box.visible = true
	lobby_id_edit.text = str(lobby_id)
	_refresh_members()
	btn_start.visible = SteamService.is_lobby_owner
	btn_invite.visible = SteamService.is_lobby_owner
	_set_status("Лобби %d | скопируйте ID другу или Invite" % lobby_id)


func _refresh_members() -> void:
	var members := SteamService.get_lobby_members()
	var lines: PackedStringArray = []
	for m in members:
		var mark := " (хост)" if int(m.id) == SteamService.get_lobby_owner_id() else ""
		lines.append("%s%s" % [m.name, mark])
	members_label.text = "В лобби:\n" + "\n".join(lines)
	# Хост может стартовать когда есть 2 игрока (или один для теста)
	btn_start.disabled = false


func _on_peer_connected(_id: int) -> void:
	_refresh_members()
	_set_status("Сетевой peer подключён — можно начинать")


func _on_invite() -> void:
	Network.invite_friend()
	_set_status("Откройте Steam Overlay и пригласите друга")


func _on_start() -> void:
	if Network.mode == Network.Mode.STEAM:
		if not multiplayer.multiplayer_peer or not multiplayer.is_server():
			_set_status("Только хост может начать игру")
			return
		_rpc_start_game.rpc()
	else:
		Network.start_game_scene()


func _on_leave() -> void:
	Network.leave_session()
	lobby_box.visible = false
	_set_status("Лобби покинуто")


@rpc("authority", "call_local", "reliable")
func _rpc_start_game() -> void:
	Network.start_game_scene()
