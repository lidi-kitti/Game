## network.gd
## Режимы: LOCAL | STEAM. Поднимает SteamMultiplayerPeer и ведёт сессию.
extends Node

enum Mode { LOCAL, STEAM }

signal mode_changed(mode: Mode)
signal peer_ready(is_server: bool)
signal peer_connected(peer_id: int)
signal peer_disconnected(peer_id: int)
signal connection_failed(reason: String)
signal session_message(text: String)

var mode: Mode = Mode.LOCAL
var is_server: bool = true
var remote_peer_id: int = 0 ## peer id второго игрока (клиент)
var pending_start_game: bool = false

var _peer: MultiplayerPeer = null


func is_online() -> bool:
	return mode == Mode.STEAM and multiplayer.multiplayer_peer != null \
		and multiplayer.multiplayer_peer.get_connection_status() == MultiplayerPeer.CONNECTION_CONNECTED


func play_local() -> void:
	_teardown_peer()
	mode = Mode.LOCAL
	is_server = true
	remote_peer_id = 0
	mode_changed.emit(mode)
	get_tree().change_scene_to_file("res://scenes/main.tscn")


func host_steam_lobby() -> void:
	if not SteamService.is_available:
		connection_failed.emit("Установите GodotSteam (см. README)")
		return
	mode = Mode.STEAM
	pending_start_game = true
	session_message.emit("Создание Steam-лобби…")
	if not SteamService.lobby_ready.is_connected(_on_lobby_ready_host):
		SteamService.lobby_ready.connect(_on_lobby_ready_host, CONNECT_ONE_SHOT)
	if not SteamService.lobby_failed.is_connected(_on_lobby_failed):
		SteamService.lobby_failed.connect(_on_lobby_failed, CONNECT_ONE_SHOT)
	SteamService.create_friends_lobby()


func join_steam_lobby(lobby_id: int) -> void:
	if not SteamService.is_available:
		connection_failed.emit("Установите GodotSteam (см. README)")
		return
	mode = Mode.STEAM
	pending_start_game = true
	session_message.emit("Подключение к лобби %d…" % lobby_id)
	if not SteamService.lobby_ready.is_connected(_on_lobby_ready_client):
		SteamService.lobby_ready.connect(_on_lobby_ready_client, CONNECT_ONE_SHOT)
	if not SteamService.lobby_failed.is_connected(_on_lobby_failed):
		SteamService.lobby_failed.connect(_on_lobby_failed, CONNECT_ONE_SHOT)
	SteamService.join_lobby(lobby_id)


func invite_friend() -> void:
	SteamService.open_invite_overlay()


func return_to_menu() -> void:
	SteamService.leave_lobby()
	_teardown_peer()
	mode = Mode.LOCAL
	get_tree().change_scene_to_file("res://scenes/menu.tscn")


func leave_session() -> void:
	SteamService.leave_lobby()
	_teardown_peer()
	mode = Mode.LOCAL
	session_message.emit("Сессия закрыта")


func _on_lobby_failed(reason: String) -> void:
	pending_start_game = false
	connection_failed.emit(reason)


func _on_lobby_ready_host(lobby_id: int) -> void:
	var err := _create_steam_host(lobby_id)
	if err != OK:
		connection_failed.emit("SteamMultiplayerPeer host error: %s" % err)
		return
	is_server = true
	session_message.emit("Лобби готово. Пригласите друга (Steam Overlay).")
	peer_ready.emit(true)
	# Ждём второго игрока — игра стартует в меню или сразу
	_goto_lobby_or_game()


func _on_lobby_ready_client(lobby_id: int) -> void:
	var err := _create_steam_client(lobby_id)
	if err != OK:
		connection_failed.emit("SteamMultiplayerPeer client error: %s" % err)
		return
	is_server = false
	session_message.emit("Подключено к хосту.")
	peer_ready.emit(false)
	_goto_lobby_or_game()


func _goto_lobby_or_game() -> void:
	# Меню само решит; если уже ждём старт — можно грузить игру когда peer connected
	pass


func start_game_scene() -> void:
	get_tree().change_scene_to_file("res://scenes/main.tscn")


func _create_steam_host(lobby_id: int) -> Error:
	_teardown_peer()
	if not ClassDB.class_exists("SteamMultiplayerPeer"):
		return ERR_UNAVAILABLE
	_peer = ClassDB.instantiate("SteamMultiplayerPeer") as MultiplayerPeer
	if _peer == null:
		return ERR_CANT_CREATE

	var err: Error = OK
	# Предпочтительно host_with_lobby (GodotSteam 4.17+)
	if _peer.has_method("host_with_lobby"):
		err = _peer.call("host_with_lobby", lobby_id) as Error
	elif _peer.has_method("create_host"):
		err = _peer.call("create_host", 0) as Error
	else:
		return ERR_METHOD_NOT_FOUND

	if err != OK:
		return err

	_bind_multiplayer_signals()
	multiplayer.multiplayer_peer = _peer
	multiplayer.server_relay = true
	mode_changed.emit(mode)
	return OK


func _create_steam_client(lobby_id: int) -> Error:
	_teardown_peer()
	if not ClassDB.class_exists("SteamMultiplayerPeer"):
		return ERR_UNAVAILABLE
	_peer = ClassDB.instantiate("SteamMultiplayerPeer") as MultiplayerPeer
	if _peer == null:
		return ERR_CANT_CREATE

	var err: Error = OK
	if _peer.has_method("connect_to_lobby"):
		err = _peer.call("connect_to_lobby", lobby_id) as Error
	else:
		# Fallback: клиент к Steam ID владельца лобби
		var owner_id: int = SteamService.get_lobby_owner_id()
		if owner_id == 0 or not _peer.has_method("create_client"):
			return ERR_METHOD_NOT_FOUND
		err = _peer.call("create_client", owner_id, 0) as Error

	if err != OK:
		return err

	_bind_multiplayer_signals()
	multiplayer.multiplayer_peer = _peer
	multiplayer.server_relay = true
	mode_changed.emit(mode)
	return OK


func _bind_multiplayer_signals() -> void:
	if not multiplayer.peer_connected.is_connected(_on_peer_connected):
		multiplayer.peer_connected.connect(_on_peer_connected)
	if not multiplayer.peer_disconnected.is_connected(_on_peer_disconnected):
		multiplayer.peer_disconnected.connect(_on_peer_disconnected)
	if not multiplayer.connected_to_server.is_connected(_on_connected_to_server):
		multiplayer.connected_to_server.connect(_on_connected_to_server)
	if not multiplayer.connection_failed.is_connected(_on_connection_failed):
		multiplayer.connection_failed.connect(_on_connection_failed)
	if not multiplayer.server_disconnected.is_connected(_on_server_disconnected):
		multiplayer.server_disconnected.connect(_on_server_disconnected)


func _on_peer_connected(id: int) -> void:
	print("[Net] peer_connected: ", id)
	if multiplayer.is_server():
		remote_peer_id = id
	peer_connected.emit(id)
	session_message.emit("Игрок подключился (id %d)" % id)


func _on_peer_disconnected(id: int) -> void:
	print("[Net] peer_disconnected: ", id)
	if remote_peer_id == id:
		remote_peer_id = 0
	peer_disconnected.emit(id)
	session_message.emit("Игрок отключился (id %d)" % id)


func _on_connected_to_server() -> void:
	session_message.emit("Связь с хостом установлена")


func _on_connection_failed() -> void:
	connection_failed.emit("Не удалось подключиться к хосту")


func _on_server_disconnected() -> void:
	session_message.emit("Хост отключился")
	return_to_menu()


func _teardown_peer() -> void:
	if multiplayer.multiplayer_peer != null:
		multiplayer.multiplayer_peer.close()
		multiplayer.multiplayer_peer = null
	_peer = null
	remote_peer_id = 0
