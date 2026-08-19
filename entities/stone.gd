## stone.gd
## Камень — атака, эмоции, кастомизация, тактическая позиция.
class_name Stone
extends CharacterBody2D

signal attack_started(target: Chain)
signal attack_finished(damage_dealt: int)
signal stats_changed()
signal emotion_changed(emotion: String)
signal element_changed(element: String)
signal appearance_updated()

const EMOTION_COLORS := {
	"neutral": Color(0.75, 0.78, 0.85),
	"angry": Color(0.95, 0.35, 0.25),
	"happy": Color(0.95, 0.85, 0.35),
	"confident": Color(0.95, 0.82, 0.35),
	"scared": Color(0.65, 0.7, 0.85),
	"fire": Color(1.0, 0.45, 0.15),
	"burning": Color(1.0, 0.45, 0.15),
	"ice": Color(0.45, 0.75, 1.0),
	"frozen": Color(0.45, 0.75, 1.0),
	"stone": Color(0.55, 0.52, 0.48),
	"poison": Color(0.45, 0.85, 0.35),
}

const STATE_ALIASES := {
	"fire": "burning",
	"ice": "frozen",
	"happy": "confident",
}

@export var base_attack: int = 5
@export var base_speed: float = 1.0
@export var max_health: int = 10

var attack_power: int = 5
var attack_speed: float = 1.0
var health: int = 10
var emotion_state: String = "neutral"
var element: String = "none"
var position_tier: String = "mid"
var dodge_chance: float = 0.0
var attack_range_modifier: float = 1.0
var damage_taken_modifier: float = 1.0

var home_position: Vector2 = Vector2.ZERO
var _visual_sprite: Sprite2D
var _visual_poly: Polygon2D
var _glow: Polygon2D
var _face_label: Label
var _hp_label: Label
var _attack_tween: Tween
var _shake_tween: Tween
var _base_scale: float = 1.0
var _preview_scale_delta: float = 0.0


func _ready() -> void:
	home_position = position
	_build_visual()
	reset_stats()
	if UserPreferences:
		UserPreferences.preferences_changed.connect(_apply_user_customization)
	_apply_user_customization()


func set_home(pos: Vector2) -> void:
	home_position = pos
	position = pos


func reset_stats() -> void:
	attack_power = base_attack
	attack_speed = base_speed
	health = max_health
	emotion_state = "neutral"
	element = "none"
	position_tier = "mid"
	dodge_chance = 0.0
	attack_range_modifier = 1.0
	damage_taken_modifier = 1.0
	_preview_scale_delta = 0.0
	update_appearance("neutral", _compute_size_modifier())
	stats_changed.emit()


func add_attack(amount: int) -> void:
	attack_power += amount
	if amount > 0:
		set_emotion("angry")
	stats_changed.emit()
	update_appearance(emotion_state, _compute_size_modifier())


func modify_speed(delta_speed: float) -> void:
	attack_speed = maxf(0.25, attack_speed + delta_speed)
	stats_changed.emit()


func set_emotion(emotion: String) -> void:
	emotion_state = emotion
	emotion_changed.emit(emotion)
	update_appearance(emotion, _compute_size_modifier())


func set_element(el: String) -> void:
	element = el
	element_changed.emit(el)
	match el:
		"fire":
			set_emotion("burning")
		"water", "ice":
			set_emotion("frozen")
		"stone":
			set_emotion("stone")
		"poison":
			set_emotion("poison")
	stats_changed.emit()


func on_damaged() -> void:
	set_emotion("scared")
	_play_shake()
	update_appearance("scared", _compute_size_modifier())


func on_defense_card() -> void:
	set_emotion("confident")
	update_appearance("confident", _compute_size_modifier())


func set_position_tier(tier: String, enemy_stone: Stone = null) -> void:
	position_tier = tier
	dodge_chance = 0.0
	attack_range_modifier = 1.0
	damage_taken_modifier = 1.0
	var dist := 999.0
	if enemy_stone:
		dist = global_position.distance_to(enemy_stone.global_position)
	match tier:
		"close":
			attack_range_modifier = 1.2
			damage_taken_modifier = 1.2
		"far":
			attack_range_modifier = 0.8
			damage_taken_modifier = 0.8
		"side":
			dodge_chance = 0.15
		_:
			if dist < 100.0:
				attack_range_modifier = 1.2
				damage_taken_modifier = 1.2
			elif dist > 180.0:
				attack_range_modifier = 0.8
				damage_taken_modifier = 0.8
				dodge_chance = 0.0
			else:
				dodge_chance = 0.15
	stats_changed.emit()


func move_to_tactical(target: Vector2) -> void:
	if _attack_tween and _attack_tween.is_valid():
		_attack_tween.kill()
	_attack_tween = create_tween()
	_attack_tween.tween_property(self, "position", target, 0.35).set_ease(Tween.EASE_IN_OUT)
	home_position = target


func apply_trap_effect(effect_type: String, value: int) -> void:
	match effect_type:
		"attack_reduce", "damage":
			attack_power = maxi(1, attack_power - value)
		"slow":
			modify_speed(-float(value) * 0.1)
		_:
			attack_power = maxi(1, attack_power - value)
	on_damaged()
	stats_changed.emit()


func apply_preview_from_card(card: CardData) -> void:
	if card == null:
		return
	var block: Dictionary = card.effects.get("self", {})
	if block.has("attack_boost"):
		_preview_scale_delta += 0.08
	if block.has("defense_boost") or block.has("durability_boost"):
		on_defense_card()
	update_appearance(emotion_state, _compute_size_modifier() + _preview_scale_delta)


func clear_preview_modifiers() -> void:
	_preview_scale_delta = 0.0
	update_appearance(emotion_state, _compute_size_modifier())


func update_appearance(state: String = "", size_modifier: float = 1.0) -> void:
	var visual_state := state if not state.is_empty() else emotion_state
	visual_state = str(STATE_ALIASES.get(visual_state, visual_state))
	var tex_path := UserPreferences.get_texture_path_for_state(visual_state) if UserPreferences else ""
	if _visual_sprite:
		if not tex_path.is_empty() and ResourceLoader.exists(tex_path):
			_visual_sprite.texture = load(tex_path)
			_visual_sprite.visible = true
			if _visual_poly:
				_visual_poly.visible = false
		else:
			_visual_sprite.visible = false
			if _visual_poly:
				_visual_poly.visible = true
				_visual_poly.color = EMOTION_COLORS.get(visual_state, UserPreferences.base_color if UserPreferences else EMOTION_COLORS["neutral"])
	var pref_scale := UserPreferences.size_scale if UserPreferences else 1.0
	scale = Vector2.ONE * pref_scale * size_modifier
	_base_scale = pref_scale * size_modifier
	if _glow and UserPreferences:
		_glow.visible = UserPreferences.glow_enabled
		if UserPreferences.glow_enabled:
			_glow.color = Color(UserPreferences.glow_color, 0.35)
	_refresh_labels()
	appearance_updated.emit()


func perform_attack(target: Chain) -> int:
	if target == null or not target.is_intact():
		return 0
	if randf() < dodge_chance:
		return 0
	attack_started.emit(target)
	var raw := int(float(attack_power) * attack_range_modifier)
	var mitigated := maxi(0, raw - target.defense)
	if attack_speed >= 1.5 and randf() < 0.25:
		mitigated += 1
	_play_lunge_toward(target.global_position)
	target.take_damage(mitigated)
	attack_finished.emit(mitigated)
	return mitigated


func _compute_size_modifier() -> float:
	var hp_ratio := float(health) / float(maxi(1, max_health))
	return clampf(0.75 + hp_ratio * 0.35 + float(attack_power - base_attack) * 0.02, 0.6, 1.4)


func _apply_user_customization() -> void:
	update_appearance(emotion_state, _compute_size_modifier())


func _play_lunge_toward(world_pos: Vector2) -> void:
	if _attack_tween and _attack_tween.is_valid():
		_attack_tween.kill()
	var duration := clampf(0.35 / attack_speed, 0.15, 0.5)
	var return_pos := home_position
	if get_parent() is Node2D:
		return_pos = (get_parent() as Node2D).to_global(home_position)
	_attack_tween = create_tween()
	_attack_tween.tween_property(self, "global_position", world_pos, duration * 0.55).set_ease(Tween.EASE_OUT)
	_attack_tween.tween_property(self, "global_position", return_pos, duration * 0.45).set_ease(Tween.EASE_IN)


func _play_shake() -> void:
	if _shake_tween and _shake_tween.is_valid():
		_shake_tween.kill()
	var origin := position
	_shake_tween = create_tween()
	_shake_tween.tween_property(self, "position", origin + Vector2(4, 0), 0.04)
	_shake_tween.tween_property(self, "position", origin + Vector2(-4, 0), 0.04)
	_shake_tween.tween_property(self, "position", origin, 0.04)


func _build_visual() -> void:
	_visual_sprite = Sprite2D.new()
	_visual_sprite.scale = Vector2(0.12, 0.12)
	add_child(_visual_sprite)

	_visual_poly = Polygon2D.new()
	_visual_poly.polygon = _circle_points(28, 16)
	add_child(_visual_poly)

	_glow = Polygon2D.new()
	_glow.polygon = _circle_points(34, 16)
	_glow.color = Color(1, 0.85, 0.35, 0.25)
	_glow.visible = false
	add_child(_glow)

	_face_label = Label.new()
	_face_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_face_label.position = Vector2(-20, -14)
	_face_label.size = Vector2(40, 28)
	_face_label.add_theme_font_size_override("font_size", 18)
	add_child(_face_label)

	_hp_label = Label.new()
	_hp_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_hp_label.position = Vector2(-40, -52)
	_hp_label.size = Vector2(80, 20)
	_hp_label.add_theme_font_size_override("font_size", 12)
	add_child(_hp_label)


func _refresh_labels() -> void:
	if _face_label:
		_face_label.text = _face_for_emotion(emotion_state)
	if _hp_label:
		_hp_label.text = "ATK %d  HP %d" % [attack_power, health]


func _face_for_emotion(emotion: String) -> String:
	match emotion:
		"angry", "fire", "burning":
			return ">_<"
		"happy", "confident":
			return "^_^"
		"scared":
			return "O_O"
		"ice", "frozen":
			return "-.-"
		"poison":
			return "x_x"
		"stone":
			return "o_o"
		_:
			return "•_•"


func _circle_points(radius: float, segments: int) -> PackedVector2Array:
	var pts: PackedVector2Array = []
	for i in segments:
		var a := TAU * float(i) / float(segments)
		pts.append(Vector2(cos(a), sin(a)) * radius)
	return pts
