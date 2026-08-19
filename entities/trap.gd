## trap.gd
## Ловушка на поле. Видна владельцу/союзникам, скрыта для врагов.
class_name Trap
extends Node2D

signal trap_activated(trap: Trap, target_stone: Stone)

var owner_player_index: int = 0
var owner_team_id: int = 0
var effect_type: String = "damage"
var effect_value: int = 1
var duration_rounds: int = 1
var grid_cell: Vector2i = Vector2i.ZERO
var card_id: String = ""

var _sprite: Sprite2D
var _icon: ColorRect


func _ready() -> void:
	add_to_group("traps")
	_build_visual()


func setup(p_owner_index: int, p_team: int, p_type: String, p_value: int, p_cell: Vector2i, p_card_id: String = "") -> void:
	owner_player_index = p_owner_index
	owner_team_id = p_team
	effect_type = p_type
	effect_value = p_value
	grid_cell = p_cell
	card_id = p_card_id
	_refresh_visual()


func is_visible_to(viewer_team: int, viewer_index: int) -> bool:
	return viewer_team == owner_team_id


func set_viewer_context(viewer_team: int, _viewer_index: int) -> void:
	modulate.a = 0.55 if viewer_team == owner_team_id else 0.0
	visible = viewer_team == owner_team_id or modulate.a > 0.01


func activate_on(stone: Stone, target_player: PlayerEntity) -> void:
	trap_activated.emit(self, stone)
	match effect_type:
		"damage", "attack_reduce":
			if stone:
				stone.apply_trap_effect("attack_reduce", effect_value)
		"slow":
			if stone:
				stone.apply_trap_effect("slow", effect_value)
		"poison":
			if target_player:
				target_player.add_status("poison", effect_value)
		"stun":
			if target_player:
				target_player.add_status("stun", 1)
		"chain_damage":
			if target_player and target_player.chain:
				target_player.chain.take_damage(effect_value)
		_:
			if target_player and target_player.chain:
				target_player.chain.take_damage(maxi(1, effect_value))
	_play_activation_fx()
	queue_free()


func _play_activation_fx() -> void:
	var burst := CPUParticles2D.new()
	burst.amount = 12
	burst.lifetime = 0.4
	burst.one_shot = true
	burst.explosiveness = 1.0
	burst.direction = Vector2(0, -1)
	burst.spread = 180.0
	burst.initial_velocity_min = 40
	burst.initial_velocity_max = 90
	burst.color = Color(1.0, 0.5, 0.2, 0.9)
	add_child(burst)
	burst.emitting = true
	var tw := create_tween()
	tw.tween_interval(0.5)
	tw.tween_callback(queue_free)


func _build_visual() -> void:
	_icon = ColorRect.new()
	_icon.size = Vector2(28, 28)
	_icon.position = Vector2(-14, -14)
	_icon.color = Color(0.9, 0.35, 0.25, 0.45)
	add_child(_icon)

	_sprite = Sprite2D.new()
	_sprite.scale = Vector2(0.35, 0.35)
	var tex_path := "res://trap_icons/trap_%s.png" % effect_type
	if ResourceLoader.exists(tex_path):
		_sprite.texture = load(tex_path)
	add_child(_sprite)


func _refresh_visual() -> void:
	match effect_type:
		"slow":
			_icon.color = Color(0.4, 0.6, 0.95, 0.45)
		"poison":
			_icon.color = Color(0.4, 0.9, 0.35, 0.45)
		"stun":
			_icon.color = Color(0.95, 0.9, 0.3, 0.45)
		_:
			_icon.color = Color(0.9, 0.35, 0.25, 0.45)
