## network_manager.gd
## Сетевая синхронизация действий (выбор карт, старт раунда).
## Autoload: NetworkManager
##
## Архитектура: для старта — доверительная модель (клиенты шлют действия).
## Места под ENet и Steam P2P помечены TODO.
##
## Передаём ТОЛЬКО действия игроков; расчёт боя — локально по одной последовательности
## (при авторитетном сервере расчёт должен быть только на хосте — см. TODO).
extends Node

enum Backend { NONE, ENET, STEAM }

signal backend_changed(backend: Backend)
signal lobby_updated(slots: Array)
signal action_received(action: Dictionary)
signal session_message(text: String)

const MAX_PLAYERS := 4
const DEFAULT_PORT := 7777

var backend: Backend = Backend.NONE
var is_host: bool = true
var lobby_slots: Array = [] ## [{peer_id, name, team, ready}, ...]

var _enet_peer: ENetMultiplayerPeer = null


func _ready() -> void:
	_reset_lobby_slots()


func _reset_lobby_slots() -> void:
	lobby_slots.clear()
	for i in MAX_PLAYERS:
		lobby_slots.append({
			"peer_id": 0,
			"name": "Слот %d" % (i + 1),
			"team": 0 if i < 2 else 1,
			"ready": false,
			"occupied": false,
		})
	lobby_updated.emit(lobby_slots)


# ---------------------------------------------------------------------------
# Публичный API
# ---------------------------------------------------------------------------

func host_local_preview() -> void:
	## Локальный 2v2 без сети — все слоты заняты «ботами/локальными».
	backend = Backend.NONE
	is_host = true
	for i in MAX_PLAYERS:
		lobby_slots[i]["occupied"] = true
		lobby_slots[i]["name"] = ["Алекс", "Борис", "Вика", "Глеб"][i]
		lobby_slots[i]["ready"] = true
		lobby_slots[i]["peer_id"] = i + 1
	backend_changed.emit(backend)
	lobby_updated.emit(lobby_slots)
	session_message.emit("Локальное лобби (без сети)")


func host_enet(port: int = DEFAULT_PORT) -> Error:
	# TODO[ENet]: выделенный/listen-server на порту
	_teardown()
	_enet_peer = ENetMultiplayerPeer.new()
	var err := _enet_peer.create_server(port, MAX_PLAYERS - 1)
	if err != OK:
		session_message.emit("ENet host error: %s" % err)
		return err
	multiplayer.multiplayer_peer = _enet_peer
	_bind_mp()
	backend = Backend.ENET
	is_host = true
	lobby_slots[0]["occupied"] = true
	lobby_slots[0]["name"] = "Хост"
	lobby_slots[0]["peer_id"] = 1
	lobby_slots[0]["ready"] = true
	backend_changed.emit(backend)
	session_message.emit("ENet сервер на порту %d" % port)
	return OK


func join_enet(address: String, port: int = DEFAULT_PORT) -> Error:
	# TODO[ENet]: клиент к IP
	_teardown()
	_enet_peer = ENetMultiplayerPeer.new()
	var err := _enet_peer.create_client(address, port)
	if err != OK:
		session_message.emit("ENet join error: %s" % err)
		return err
	multiplayer.multiplayer_peer = _enet_peer
	_bind_mp()
	backend = Backend.ENET
	is_host = false
	backend_changed.emit(backend)
	session_message.emit("Подключение к %s:%d…" % [address, port])
	return OK


func host_steam() -> void:
	# TODO[Steam]: интеграция через SteamService + SteamMultiplayerPeer
	# Пример (когда GodotSteam установлен):
	#   SteamService.create_friends_lobby() с LOBBY_MAX = 4
	#   затем SteamMultiplayerPeer.host_with_lobby(lobby_id)
	session_message.emit("Steam P2P: заготовка. Установите GodotSteam и раскомментируйте код в network_manager.gd")
	# if ClassDB.class_exists("SteamMultiplayerPeer"):
	#     backend = Backend.STEAM
	#     ...


func join_steam(_lobby_id: int) -> void:
	# TODO[Steam]: join lobby + connect_to_lobby
	session_message.emit("Steam join: заготовка (lobby_id=%d)" % _lobby_id)


func invite_friend() -> void:
	# TODO[Steam]: SteamService.open_invite_overlay()
	session_message.emit("Приглашение друзей: требуется Steam overlay")


func set_ready(slot: int, ready: bool) -> void:
	if slot < 0 or slot >= lobby_slots.size():
		return
	lobby_slots[slot]["ready"] = ready
	lobby_updated.emit(lobby_slots)
	_rpc_lobby_sync()


func assign_team(slot: int, team: int) -> void:
	if slot < 0 or slot >= lobby_slots.size():
		return
	lobby_slots[slot]["team"] = clampi(team, 0, 1)
	lobby_updated.emit(lobby_slots)
	_rpc_lobby_sync()


func all_ready() -> bool:
	var occupied := 0
	for s in lobby_slots:
		if s["occupied"]:
			occupied += 1
			if not s["ready"]:
				return false
	return occupied >= 2  # минимум 2 для теста; для релиза — 4


## Рассылка выбора карты. В локальном режиме — no-op.
func broadcast_card_choice(player_index: int, card_id: String) -> void:
	if backend == Backend.NONE:
		return
	var action := {"type": "card_choice", "player": player_index, "card_id": card_id}
	_send_action(action)


func broadcast_phase(phase: String, round_index: int) -> void:
	if backend == Backend.NONE:
		return
	_send_action({"type": "phase", "phase": phase, "round": round_index})


func leave_session() -> void:
	_teardown()
	_reset_lobby_slots()
	backend = Backend.NONE
	backend_changed.emit(backend)
	session_message.emit("Сессия закрыта")


# ---------------------------------------------------------------------------
# Внутреннее
# ---------------------------------------------------------------------------

func _send_action(action: Dictionary) -> void:
	# TODO[Auth]: на авторитетном сервере клиенты шлют только на хост;
	# хост валидирует и реплицирует результат.
	if multiplayer.multiplayer_peer == null:
		return
	rpc_id(0, "_rpc_action", action)


@rpc("any_peer", "reliable")
func _rpc_action(action: Dictionary) -> void:
	action_received.emit(action)
	# Проксируем в GameManager при сетевом бое:
	# if action.get("type") == "card_choice":
	#     GameManager.submit_card_choice(action.player, action.card_id)


func _rpc_lobby_sync() -> void:
	if multiplayer.multiplayer_peer == null:
		return
	rpc("_rpc_set_lobby", lobby_slots)


@rpc("any_peer", "reliable", "call_local")
func _rpc_set_lobby(slots: Array) -> void:
	lobby_slots = slots
	lobby_updated.emit(lobby_slots)


func _bind_mp() -> void:
	if not multiplayer.peer_connected.is_connected(_on_peer_connected):
		multiplayer.peer_connected.connect(_on_peer_connected)
	if not multiplayer.peer_disconnected.is_connected(_on_peer_disconnected):
		multiplayer.peer_disconnected.connect(_on_peer_disconnected)


func _on_peer_connected(id: int) -> void:
	session_message.emit("Подключился peer %d" % id)
	for s in lobby_slots:
		if not s["occupied"]:
			s["occupied"] = true
			s["peer_id"] = id
			s["name"] = "Игрок %d" % id
			break
	lobby_updated.emit(lobby_slots)
	_rpc_lobby_sync()


func _on_peer_disconnected(id: int) -> void:
	session_message.emit("Отключился peer %d" % id)
	for s in lobby_slots:
		if int(s["peer_id"]) == id:
			s["occupied"] = false
			s["peer_id"] = 0
			s["ready"] = false
			s["name"] = "Свободно"
	lobby_updated.emit(lobby_slots)


func _teardown() -> void:
	if multiplayer.multiplayer_peer != null:
		multiplayer.multiplayer_peer.close()
		multiplayer.multiplayer_peer = null
	_enet_peer = null
