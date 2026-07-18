## player.gd
## Астро-уборщик. LOCAL: P1 WASD+E / P2 стрелки+Shift.
## STEAM: каждый peer — WASD+E.
extends CharacterBody2D

signal score_changed(player_id: int, score: int)
signal deposited(player_id: int, points: int, coop_bonus: bool)

@export var player_id: int = 1
@export var speed: float = 220.0
@export var friction: float = 8.0
@export var pickup_radius: float = 50.0
@export var body_color: Color = Color(0.25, 0.55, 1.0)

var score: int = 0
var held_trash: Node2D = null
var _pull_targets: Array[Node2D] = []
var interact_pulse: float = 0.0
var steam_name: String = ""
var _interact_queued: bool = false

@onready var visual: Polygon2D = $Visual
@onready var label: Label = $Label
@onready var pickup_area: Area2D = $PickupArea
@onready var hold_point: Marker2D = $HoldPoint


func _ready() -> void:
	add_to_group("players")
	_apply_visuals()
	pickup_area.monitoring = true
	pickup_area.monitorable = false
	pickup_area.body_entered.connect(_on_body_entered_pickup)
	pickup_area.body_exited.connect(_on_body_exited_pickup)


func setup_network_authority(peer_id: int) -> void:
	set_multiplayer_authority(peer_id)
	if Network.mode == Network.Mode.STEAM and is_multiplayer_authority():
		steam_name = SteamService.steam_name
		_apply_visuals()
		_sync_name.rpc(steam_name)


@rpc("any_peer", "call_local", "reliable")
func _sync_name(n: String) -> void:
	steam_name = n
	_apply_visuals()


func _input_prefix() -> String:
	if Network.mode == Network.Mode.STEAM:
		return "p1"
	return "p%d" % player_id


func _is_locally_controlled() -> bool:
	if Network.mode == Network.Mode.LOCAL:
		return true
	return is_multiplayer_authority()


func _apply_visuals() -> void:
	if player_id == 2:
		body_color = Color(1.0, 0.55, 0.15)
	else:
		body_color = Color(0.25, 0.55, 1.0)
	visual.color = body_color
	if steam_name != "":
		label.text = steam_name.substr(0, 10)
	else:
		label.text = "P%d" % player_id
	label.add_theme_color_override("font_color", body_color)
	var shape := pickup_area.get_node("CollisionShape2D") as CollisionShape2D
	if shape and shape.shape is CircleShape2D:
		(shape.shape as CircleShape2D).radius = pickup_radius


## Важно: just_pressed в _physics_process часто пропускает кадр ввода
func _unhandled_input(event: InputEvent) -> void:
	if not _is_locally_controlled():
		return
	if event.is_echo():
		return
	var p := _input_prefix()
	if event.is_action_pressed("interact_" + p):
		_interact_queued = true
		get_viewport().set_input_as_handled()


func _physics_process(delta: float) -> void:
	if not _is_locally_controlled():
		return

	if interact_pulse > 0.0:
		interact_pulse = maxf(0.0, interact_pulse - delta)

	var p := _input_prefix()
	var input_dir := Input.get_vector(
		"move_left_" + p,
		"move_right_" + p,
		"move_up_" + p,
		"move_down_" + p
	)
	if input_dir != Vector2.ZERO:
		velocity = velocity.lerp(input_dir * speed, friction * delta)
	else:
		velocity = velocity.lerp(Vector2.ZERO, friction * delta)

	move_and_slide()
	_clamp_to_planet()
	_animate_pull()

	if _interact_queued:
		_interact_queued = false
		interact_pulse = 0.28
		_try_interact()


func _clamp_to_planet() -> void:
	var center: Vector2 = get_meta("planet_center", Vector2(500, 380))
	var radius: float = get_meta("planet_radius", 260.0)
	var offset := global_position - center
	if offset.length() > radius:
		global_position = center + offset.limit_length(radius)


func _animate_pull() -> void:
	if has_held_trash():
		return
	for t in _pull_targets:
		if not is_instance_valid(t) or t.get("is_held"):
			continue
		if t is RigidBody2D and not t.is_held:
			var dir := (global_position - t.global_position).normalized()
			t.apply_central_force(dir * 180.0)


func _on_body_entered_pickup(body: Node2D) -> void:
	if body.is_in_group("trash") and body not in _pull_targets:
		_pull_targets.append(body)


func _on_body_exited_pickup(body: Node2D) -> void:
	_pull_targets.erase(body)


func has_held_trash() -> bool:
	return is_instance_valid(held_trash)


func get_held_trash() -> Node2D:
	return held_trash if is_instance_valid(held_trash) else null


func _try_interact() -> void:
	if has_held_trash():
		_try_deposit()
	else:
		_try_pickup()


func _find_nearest_trash() -> Node2D:
	var nearest: Node2D = null
	var nearest_dist := pickup_radius
	for t in _pull_targets:
		if not is_instance_valid(t) or t.get("is_held"):
			continue
		var d := global_position.distance_to(t.global_position)
		if d < nearest_dist:
			nearest_dist = d
			nearest = t
	# Fallback по группе — если Area2D не поймала пересечение
	for t in get_tree().get_nodes_in_group("trash"):
		if not is_instance_valid(t) or t.get("is_held"):
			continue
		var d2: float = global_position.distance_to((t as Node2D).global_position)
		if d2 < nearest_dist:
			nearest_dist = d2
			nearest = t as Node2D
	return nearest


func _try_pickup() -> void:
	var nearest := _find_nearest_trash()
	if nearest == null:
		return
	if Network.mode == Network.Mode.STEAM:
		_request_pickup.rpc_id(1, nearest.get_path())
	else:
		_attach_trash(nearest)


@rpc("any_peer", "reliable")
func _request_pickup(trash_path: NodePath) -> void:
	if not multiplayer.is_server():
		return
	var trash := get_tree().root.get_node_or_null(trash_path) as Node2D
	if trash == null or trash.get("is_held"):
		return
	var sender := multiplayer.get_remote_sender_id()
	if sender == 0:
		sender = multiplayer.get_unique_id()
	var ply := _player_for_peer(sender)
	if ply == null:
		return
	if ply.global_position.distance_to(trash.global_position) > pickup_radius + 10.0:
		return
	_apply_pickup.rpc(ply.get_path(), trash.get_path())


@rpc("authority", "call_local", "reliable")
func _apply_pickup(player_path: NodePath, trash_path: NodePath) -> void:
	var ply := get_tree().root.get_node_or_null(player_path) as Node2D
	var trash := get_tree().root.get_node_or_null(trash_path) as Node2D
	if ply == null or trash == null:
		return
	if ply.has_method("_attach_trash"):
		ply._attach_trash(trash)


func _attach_trash(trash: Node2D) -> void:
	if trash.has_method("on_picked_up"):
		trash.on_picked_up(self)
	trash.reparent(hold_point)
	trash.position = Vector2.ZERO
	trash.rotation = 0.0
	held_trash = trash


func _try_deposit() -> void:
	var portal := get_tree().get_first_node_in_group("portal") as Node2D
	if portal == null or not has_held_trash():
		return
	if global_position.distance_to(portal.global_position) > 70.0:
		return

	if Network.mode == Network.Mode.STEAM:
		_request_deposit.rpc_id(1, interact_pulse > 0.0)
	else:
		var other: Node = _get_other_player()
		var coop: bool = _check_coop_bonus(portal, other)
		_deposit_held(coop)
		if coop and other != null and other.has_method("has_held_trash") and other.has_held_trash():
			other._deposit_held(true)


@rpc("any_peer", "reliable")
func _request_deposit(interact_flag: bool) -> void:
	if not multiplayer.is_server():
		return
	var sender := multiplayer.get_remote_sender_id()
	if sender == 0:
		sender = multiplayer.get_unique_id()
	var ply := _player_for_peer(sender)
	if ply == null or not ply.has_held_trash():
		return
	var portal := get_tree().get_first_node_in_group("portal") as Node2D
	if portal == null:
		return
	if ply.global_position.distance_to(portal.global_position) > 80.0:
		return

	ply.interact_pulse = 0.28 if interact_flag else ply.interact_pulse
	var other: Node = ply._get_other_player()
	var coop: bool = ply._check_coop_bonus(portal, other)
	_apply_deposit.rpc(ply.get_path(), coop)
	if coop and other != null and other.has_held_trash():
		_apply_deposit.rpc(other.get_path(), true)


@rpc("authority", "call_local", "reliable")
func _apply_deposit(player_path: NodePath, coop: bool) -> void:
	var ply := get_tree().root.get_node_or_null(player_path) as Node2D
	if ply and ply.has_method("_deposit_held"):
		ply._deposit_held(coop)


func _deposit_held(coop: bool) -> void:
	var trash := get_held_trash()
	if trash == null:
		held_trash = null
		return
	var portal := get_tree().get_first_node_in_group("portal") as Node2D
	var points := 1
	if trash.get("trash_type") == "toxic":
		points = 2
	if coop:
		points *= 2
		if portal and portal.has_method("flash_coop"):
			portal.flash_coop()

	score += points
	score_changed.emit(player_id, score)
	deposited.emit(player_id, points, coop)

	if trash.has_method("on_deposited"):
		trash.on_deposited()
	else:
		trash.queue_free()
	held_trash = null
	interact_pulse = 0.0


func _player_for_peer(peer_id: int) -> Node:
	for p in get_tree().get_nodes_in_group("players"):
		if p.get_multiplayer_authority() == peer_id:
			return p
	if peer_id == 1:
		for p in get_tree().get_nodes_in_group("players"):
			if p.player_id == 1:
				return p
	else:
		for p in get_tree().get_nodes_in_group("players"):
			if p.player_id == 2:
				return p
	return null


func _get_other_player() -> Node:
	for p in get_tree().get_nodes_in_group("players"):
		if p != self:
			return p
	return null


func _check_coop_bonus(portal: Node2D, other: Node) -> bool:
	if other == null:
		return false
	if global_position.distance_to(other.global_position) >= 100.0:
		return false
	if other.global_position.distance_to(portal.global_position) > 70.0:
		return false
	if not other.has_method("has_held_trash") or not other.has_held_trash():
		return false
	return float(other.get("interact_pulse")) > 0.0
