## steam_service.gd
## Обёртка над GodotSteam. Работает без плагина (is_available == false).
## Установка: AssetLib / https://godotsteam.com → addons/godotsteam
extends Node

signal steam_ready(ok: bool, message: String)
signal lobby_ready(lobby_id: int)
signal lobby_failed(reason: String)
signal join_requested(lobby_id: int)
signal lobby_member_update()
signal lobby_list_updated(lobbies: Array)

const APP_ID := 480 ## Spacewar — для тестов. Замените на свой App ID перед релизом.
const LOBBY_MAX := 2

var is_available: bool = false
var is_initialized: bool = false
var steam_id: int = 0
var steam_name: String = "Player"
var lobby_id: int = 0
var is_lobby_owner: bool = false

var _steam: Object = null


func _ready() -> void:
	_steam = _resolve_steam()
	if _steam == null:
		steam_ready.emit(false, "GodotSteam не установлен. Локальный кооп доступен.")
		return
	_init_steam()


func _process(_delta: float) -> void:
	if is_initialized and _steam != null:
		_steam.run_callbacks()


func _resolve_steam() -> Object:
	if Engine.has_singleton("Steam"):
		return Engine.get_singleton("Steam")
	var root := get_tree().root
	if root.has_node("Steam"):
		return root.get_node("Steam")
	return null


func _init_steam() -> void:
	OS.set_environment("SteamAppId", str(APP_ID))
	OS.set_environment("SteamGameId", str(APP_ID))

	var result: Variant
	# Разные сигнатуры steamInitEx в версиях GodotSteam
	if _steam.has_method("steamInitEx"):
		result = _steam.call("steamInitEx", APP_ID, true)
		if typeof(result) == TYPE_DICTIONARY and int(result.get("status", 0)) != 0:
			result = _steam.call("steamInitEx", true, APP_ID)
	else:
		result = _steam.call("steamInit", true)

	var status: int = 0
	var verbal: String = ""
	if typeof(result) == TYPE_DICTIONARY:
		status = int(result.get("status", 0))
		verbal = str(result.get("verbal", ""))
	elif typeof(result) == TYPE_BOOL:
		status = 0 if result else 1

	if status != 0:
		is_available = false
		steam_ready.emit(false, "Steam init failed: %s (%s)" % [verbal, status])
		return

	is_available = true
	is_initialized = true
	steam_id = int(_steam.call("getSteamID"))
	steam_name = str(_steam.call("getPersonaName"))
	if _steam.has_method("initRelayNetworkAccess"):
		_steam.call("initRelayNetworkAccess")

	_connect_steam_signals()
	steam_ready.emit(true, "Steam OK: %s [%d]" % [steam_name, steam_id])
	print("[Steam] Инициализирован: ", steam_name, " / ", steam_id)


func _connect_steam_signals() -> void:
	_safe_connect("lobby_created", _on_lobby_created)
	_safe_connect("lobby_joined", _on_lobby_joined)
	_safe_connect("lobby_chat_update", _on_lobby_chat_update)
	_safe_connect("join_requested", _on_join_requested)
	_safe_connect("lobby_invite", _on_lobby_invite)
	_safe_connect("lobby_match_list", _on_lobby_match_list)


func _safe_connect(sig: String, callable: Callable) -> void:
	if _steam == null:
		return
	if _steam.has_signal(sig) and not _steam.is_connected(sig, callable):
		_steam.connect(sig, callable)


func create_friends_lobby() -> void:
	if not is_available:
		lobby_failed.emit("Steam недоступен")
		return
	# LOBBY_TYPE_PUBLIC = 2 — видно в поиске; для тестов с друзьями удобнее
	var lobby_type: int = 2
	if _steam.get("LOBBY_TYPE_PUBLIC") != null:
		lobby_type = int(_steam.get("LOBBY_TYPE_PUBLIC"))
	_steam.call("createLobby", lobby_type, LOBBY_MAX)


func join_lobby(id: int) -> void:
	if not is_available:
		lobby_failed.emit("Steam недоступен")
		return
	_steam.call("joinLobby", id)


func leave_lobby() -> void:
	if lobby_id != 0 and _steam != null:
		_steam.call("leaveLobby", lobby_id)
	lobby_id = 0
	is_lobby_owner = false


func open_invite_overlay() -> void:
	if not is_available or lobby_id == 0:
		return
	# Друзья → пригласить в лобби
	_steam.call("activateGameOverlayInviteDialog", lobby_id)


func request_lobby_list() -> void:
	if not is_available:
		return
	_steam.call("addRequestLobbyListDistanceFilter", 3) ## worldwide
	_steam.call("addRequestLobbyListStringFilter", "game", "astro_cleaners", 0) ## equal
	_steam.call("requestLobbyList")


func get_lobby_members() -> Array:
	var members: Array = []
	if _steam == null or lobby_id == 0:
		return members
	var count: int = int(_steam.call("getNumLobbyMembers", lobby_id))
	for i in count:
		var mid: int = int(_steam.call("getLobbyMemberByIndex", lobby_id, i))
		var name: String = str(_steam.call("getFriendPersonaName", mid))
		members.append({"id": mid, "name": name})
	return members


func get_lobby_owner_id() -> int:
	if _steam == null or lobby_id == 0:
		return 0
	return int(_steam.call("getLobbyOwner", lobby_id))


func get_lobby_name(id: int) -> String:
	if _steam == null:
		return ""
	return str(_steam.call("getLobbyData", id, "name"))


func _on_lobby_created(result: int, new_lobby_id: int) -> void:
	if result != 1: ## 1 = OK в Steamworks EResult
		# Некоторые версии отдают 0 как успех — проверим lobby id
		if new_lobby_id == 0:
			lobby_failed.emit("Не удалось создать лобби (code %d)" % result)
			return
	lobby_id = new_lobby_id
	is_lobby_owner = true
	_steam.call("setLobbyData", lobby_id, "game", "astro_cleaners")
	_steam.call("setLobbyData", lobby_id, "name", "%s's Astro Cleaners" % steam_name)
	lobby_ready.emit(lobby_id)
	print("[Steam] Лобби создано: ", lobby_id)


func _on_lobby_joined(new_lobby_id: int, _permissions: int, _locked: bool, response: int) -> void:
	# response: 1 = success (EChatRoomEnterResponse OK)
	if response != 1 and new_lobby_id == 0:
		lobby_failed.emit("Не удалось войти в лобби (code %d)" % response)
		return
	lobby_id = new_lobby_id
	var owner_id: int = get_lobby_owner_id()
	is_lobby_owner = owner_id == steam_id
	lobby_ready.emit(lobby_id)
	lobby_member_update.emit()
	print("[Steam] Вход в лобби: ", lobby_id, " owner=", is_lobby_owner)


func _on_lobby_chat_update(_lid: int, _changed_id: int, _making_change_id: int, _chat_state: int) -> void:
	lobby_member_update.emit()


func _on_join_requested(new_lobby_id: int, _friend_id: int) -> void:
	join_requested.emit(new_lobby_id)
	join_lobby(new_lobby_id)


func _on_lobby_invite(_friend_id: int, new_lobby_id: int, _game_id: int) -> void:
	join_requested.emit(new_lobby_id)


func _on_lobby_match_list(lobbies: Array) -> void:
	lobby_list_updated.emit(lobbies)
