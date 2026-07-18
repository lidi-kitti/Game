## main.gd
## Главная сцена. LOCAL — оба на одном ПК. STEAM — хост авторитетен (таймер/спавн).
extends Node2D

const GAME_TIME := 120.0
const SPAWN_INTERVAL := 30.0
const INITIAL_TRASH := 8
const PLANET_CENTER := Vector2(500, 380)
const PLANET_RADIUS := 260.0

@export var trash_scene: PackedScene

@onready var player1: CharacterBody2D = $Player1
@onready var player2: CharacterBody2D = $Player2
@onready var portal: Area2D = $Portal
@onready var trash_container: Node2D = $TrashContainer
@onready var timer_label: Label = $UI/HUD/TimerLabel
@onready var score_p1: Label = $UI/HUD/ScoreP1
@onready var score_p2: Label = $UI/HUD/ScoreP2
@onready var message_label: Label = $UI/HUD/MessageLabel
@onready var help_label: Label = $UI/HUD/HelpLabel
@onready var end_panel: PanelContainer = $UI/EndPanel
@onready var end_label: Label = $UI/EndPanel/VBox/EndLabel
@onready var restart_btn: Button = $UI/EndPanel/VBox/RestartButton
@onready var stars: CPUParticles2D = $Stars
@onready var planet: Polygon2D = $Planet
@onready var planet_rim: Polygon2D = $PlanetRim

var time_left: float = GAME_TIME
var spawn_timer: float = SPAWN_INTERVAL
var game_over: bool = false
var _rng := RandomNumberGenerator.new()
var _trash_seq: int = 0


func _ready() -> void:
	_rng.randomize()
	end_panel.visible = false
	message_label.text = ""
	_setup_planet()
	_setup_players()
	_setup_stars()
	_setup_help()
	restart_btn.pressed.connect(_restart)

	player1.score_changed.connect(_on_score_changed)
	player2.score_changed.connect(_on_score_changed)
	player1.deposited.connect(_on_deposited)
	player2.deposited.connect(_on_deposited)

	if _is_host_logic():
		for i in INITIAL_TRASH:
			_host_spawn_trash()
	elif Network.mode == Network.Mode.STEAM:
		# Клиент запрашивает мир у хоста (на случай гонки со стартом)
		await get_tree().create_timer(0.15).timeout
		_request_world_sync.rpc_id(1)

	_update_hud()


func _is_host_logic() -> bool:
	# Локально всегда «хост». В Steam — только server.
	if Network.mode == Network.Mode.LOCAL:
		return true
	return multiplayer.has_multiplayer_peer() and multiplayer.is_server()


@rpc("any_peer", "reliable")
func _request_world_sync() -> void:
	if not multiplayer.is_server():
		return
	var to_id := multiplayer.get_remote_sender_id()
	for trash in trash_container.get_children():
		var kind := 0
		if "kind" in trash:
			kind = int(trash.kind)
		_spawn_trash_rpc.rpc_id(to_id, trash.global_position, kind, trash.name)
	_sync_timer.rpc_id(to_id, time_left)
	_sync_scores.rpc_id(to_id, player1.score, player2.score)


func _setup_help() -> void:
	if Network.mode == Network.Mode.STEAM:
		help_label.text = "Онлайн (Steam): WASD + E  |  Кооп x2 у портала вместе  |  Esc — меню"
	else:
		help_label.text = "P1: WASD + E   |   P2: Стрелки + Shift (или Enter)   |   Вместе у портала = x2  |  Esc — меню"


func _setup_planet() -> void:
	var pts := PackedVector2Array()
	var n := 48
	for i in n:
		var a := TAU * float(i) / float(n)
		pts.append(Vector2(cos(a), sin(a)) * PLANET_RADIUS)
	planet.polygon = pts
	planet.position = PLANET_CENTER
	planet.color = Color(0.35, 0.22, 0.18)

	var rim_pts := PackedVector2Array()
	for i in n:
		var a := TAU * float(i) / float(n)
		rim_pts.append(Vector2(cos(a), sin(a)) * (PLANET_RADIUS + 8))
	planet_rim.polygon = rim_pts
	planet_rim.position = PLANET_CENTER
	planet_rim.color = Color(0.55, 0.35, 0.25, 0.5)

	_add_planet_spot(Vector2(-80, -40), 40, Color(0.28, 0.16, 0.12))
	_add_planet_spot(Vector2(60, 70), 55, Color(0.42, 0.28, 0.2))
	_add_planet_spot(Vector2(100, -90), 30, Color(0.3, 0.18, 0.14))
	_add_planet_spot(Vector2(-120, 50), 35, Color(0.4, 0.25, 0.18))


func _add_planet_spot(offset: Vector2, radius: float, color: Color) -> void:
	var spot := Polygon2D.new()
	var pts := PackedVector2Array()
	for i in 24:
		var a := TAU * float(i) / 24.0
		pts.append(offset + Vector2(cos(a), sin(a)) * radius)
	spot.polygon = pts
	spot.color = color
	planet.add_child(spot)


func _setup_players() -> void:
	player1.player_id = 1
	player2.player_id = 2
	player1.global_position = PLANET_CENTER + Vector2(-80, 40)
	player2.global_position = PLANET_CENTER + Vector2(80, 40)
	for p in [player1, player2]:
		p.set_meta("planet_center", PLANET_CENTER)
		p.set_meta("planet_radius", PLANET_RADIUS - 20.0)

	if Network.mode == Network.Mode.STEAM:
		# Host = peer 1 → Player1; клиент → Player2
		player1.setup_network_authority(1)
		var client_id := Network.remote_peer_id
		if client_id == 0:
			# Клиент ещё не знает remote — на клиенте unique_id это мы
			if not multiplayer.is_server():
				client_id = multiplayer.get_unique_id()
				Network.remote_peer_id = client_id
			else:
				# Хост ждёт peer_connected — подстрахуемся
				for id in multiplayer.get_peers():
					client_id = id
					Network.remote_peer_id = id
					break
		if client_id != 0:
			player2.setup_network_authority(client_id)
		else:
			player2.setup_network_authority(1) ## временно, обновим при connect
		if not multiplayer.peer_connected.is_connected(_on_net_peer_connected):
			multiplayer.peer_connected.connect(_on_net_peer_connected)


func _on_net_peer_connected(id: int) -> void:
	if multiplayer.is_server():
		Network.remote_peer_id = id
		player2.setup_network_authority(id)
		for trash in trash_container.get_children():
			var kind := 0
			if "kind" in trash:
				kind = int(trash.kind)
			_spawn_trash_rpc.rpc_id(id, trash.global_position, kind, trash.name)
		_sync_timer.rpc_id(id, time_left)
		_sync_scores.rpc_id(id, player1.score, player2.score)


func _setup_stars() -> void:
	stars.emitting = true
	stars.amount = 80
	stars.lifetime = 4.0
	stars.emission_shape = CPUParticles2D.EMISSION_SHAPE_RECTANGLE
	stars.emission_rect_extents = Vector2(500, 350)
	stars.gravity = Vector2.ZERO
	stars.scale_amount_min = 1.0
	stars.scale_amount_max = 2.5
	stars.color = Color(0.9, 0.95, 1.0, 0.85)


func _process(delta: float) -> void:
	if Input.is_action_just_pressed("ui_cancel"):
		Network.return_to_menu()
		return

	if game_over:
		return

	# Таймер и спавн — только хост, остальным шлём состояние
	if _is_host_logic():
		time_left -= delta
		spawn_timer -= delta
		if spawn_timer <= 0.0:
			spawn_timer = SPAWN_INTERVAL
			_host_spawn_trash()
			_host_spawn_trash()
			_flash_message("Новый мусор на планете!", 1.5)
		if time_left <= 0.0:
			time_left = 0.0
			_finish_game()
		if Network.mode == Network.Mode.STEAM:
			_sync_timer.rpc(time_left)

	_update_hud()


@rpc("authority", "call_remote", "unreliable")
func _sync_timer(t: float) -> void:
	time_left = t


func _host_spawn_trash() -> void:
	if trash_scene == null:
		return
	var kind := 1 if _rng.randf() < 0.3 else 0
	var angle := _rng.randf() * TAU
	var dist := _rng.randf_range(60.0, PLANET_RADIUS - 50.0)
	var pos := PLANET_CENTER + Vector2(cos(angle), sin(angle)) * dist
	_trash_seq += 1
	var tname := "Trash_%d" % _trash_seq
	if Network.mode == Network.Mode.STEAM:
		_spawn_trash_rpc.rpc(pos, kind, tname)
	else:
		_spawn_trash_rpc(pos, kind, tname)


@rpc("authority", "call_local", "reliable")
func _spawn_trash_rpc(pos: Vector2, kind: int, tname: String) -> void:
	if trash_container.has_node(tname):
		return
	var trash: RigidBody2D = trash_scene.instantiate()
	trash.name = tname
	if trash.has_method("setup"):
		trash.setup(kind)
	trash.global_position = pos
	# На клиентах без physics authority — замораживаем симуляцию чужого мусора слегка
	if Network.mode == Network.Mode.STEAM and not multiplayer.is_server():
		trash.freeze = false ## всё же физика локально ок для отталкивания; захват через RPC
	trash_container.add_child(trash, true)


func _on_score_changed(pid: int, score: int) -> void:
	if pid == 1:
		score_p1.text = "P1: %d" % score
	else:
		score_p2.text = "P2: %d" % score
	if Network.mode == Network.Mode.STEAM and multiplayer.is_server():
		_sync_scores.rpc(player1.score, player2.score)


@rpc("authority", "call_remote", "reliable")
func _sync_scores(s1: int, s2: int) -> void:
	player1.score = s1
	player2.score = s2
	score_p1.text = "P1: %d" % s1
	score_p2.text = "P2: %d" % s2


func _on_deposited(pid: int, points: int, coop: bool) -> void:
	if coop:
		portal.flash_coop()
		_flash_message("Кооп x2! +%d очков (P%d)" % [points, pid], 1.8)
	else:
		_flash_message("+%d (P%d)" % [points, pid], 1.0)


func _flash_message(text: String, duration: float) -> void:
	message_label.text = text
	message_label.modulate.a = 1.0
	var tw := create_tween()
	tw.tween_interval(duration)
	tw.tween_property(message_label, "modulate:a", 0.0, 0.4)


func _update_hud() -> void:
	var secs := int(ceil(time_left))
	var m := secs / 60
	var s := secs % 60
	timer_label.text = "%d:%02d" % [m, s]
	if time_left <= 20.0:
		timer_label.add_theme_color_override("font_color", Color(1.0, 0.35, 0.3))
	else:
		timer_label.add_theme_color_override("font_color", Color(0.9, 0.95, 1.0))


func _finish_game() -> void:
	game_over = true
	if Network.mode == Network.Mode.STEAM and multiplayer.is_server():
		_finish_game_rpc.rpc(player1.score, player2.score)
	_show_end(player1.score, player2.score)


@rpc("authority", "call_local", "reliable")
func _finish_game_rpc(s1: int, s2: int) -> void:
	game_over = true
	_show_end(s1, s2)


func _show_end(s1: int, s2: int) -> void:
	end_panel.visible = true
	var result: String
	if s1 > s2:
		result = "Победил Игрок 1!\n%d : %d" % [s1, s2]
	elif s2 > s1:
		result = "Победил Игрок 2!\n%d : %d" % [s1, s2]
	else:
		result = "Дружба победила!\n%d : %d" % [s1, s2]
	end_label.text = result
	player1.set_physics_process(false)
	player2.set_physics_process(false)


func _restart() -> void:
	if Network.mode == Network.Mode.STEAM:
		Network.return_to_menu()
	else:
		get_tree().reload_current_scene()
