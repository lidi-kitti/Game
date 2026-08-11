## stone.gd
## Камень — атакующая единица. Визуал отделён от логики через сигналы.
class_name Stone
extends CharacterBody2D

signal attack_started(target: Chain)
signal attack_finished(damage_dealt: int)
signal stats_changed()
signal emotion_changed(emotion: String)
signal element_changed(element: String)

const EMOTION_COLORS := {
	"neutral": Color(0.75, 0.78, 0.85),
	"angry": Color(0.95, 0.35, 0.25),
	"happy": Color(0.95, 0.85, 0.35),
	"fire": Color(1.0, 0.45, 0.15),
	"ice": Color(0.45, 0.75, 1.0),
	"stone": Color(0.55, 0.52, 0.48),
	"poison": Color(0.45, 0.85, 0.35),
}

@export var base_attack: int = 5
@export var base_speed: float = 1.0

var attack_power: int = 5
var attack_speed: float = 1.0
var emotion_state: String = "neutral"
var element: String = "none"

var _visual: Polygon2D
var _face_label: Label
var _hp_label: Label
var _home_position: Vector2 = Vector2.ZERO
var _attack_tween: Tween


func _ready() -> void:
	_home_position = position
	_build_visual()
	reset_stats()


func reset_stats() -> void:
	attack_power = base_attack
	attack_speed = base_speed
	emotion_state = "neutral"
	element = "none"
	_refresh_visual()
	stats_changed.emit()


func add_attack(amount: int) -> void:
	attack_power += amount
	if amount > 0:
		set_emotion("angry")
	stats_changed.emit()
	_refresh_visual()


func modify_speed(delta_speed: float) -> void:
	attack_speed = maxf(0.25, attack_speed + delta_speed)
	stats_changed.emit()


func set_emotion(emotion: String) -> void:
	emotion_state = emotion
	emotion_changed.emit(emotion)
	_refresh_visual()


func set_element(el: String) -> void:
	element = el
	element_changed.emit(el)
	# Элемент влияет на эмоцию/цвет
	match el:
		"fire":
			set_emotion("fire")
		"water", "ice":
			set_emotion("ice")
		"stone":
			set_emotion("stone")
		"poison":
			set_emotion("poison")
		_:
			pass
	stats_changed.emit()


## Атака по цепи противника. Урон = атака − защита цепи (мин. 0).
func perform_attack(target: Chain) -> int:
	if target == null or not target.is_intact():
		return 0
	attack_started.emit(target)
	var raw := attack_power
	var mitigated := maxi(0, raw - target.defense)
	# Скорость влияет на «крит» лёгким бонусом при высокой скорости
	if attack_speed >= 1.5 and randf() < 0.25:
		mitigated += 1
	_play_lunge_toward(target.global_position)
	target.take_damage(mitigated)
	attack_finished.emit(mitigated)
	return mitigated


func _play_lunge_toward(world_pos: Vector2) -> void:
	if _attack_tween and _attack_tween.is_valid():
		_attack_tween.kill()
	var duration := clampf(0.35 / attack_speed, 0.15, 0.5)
	_attack_tween = create_tween()
	_attack_tween.tween_property(self, "global_position", world_pos, duration * 0.55).set_ease(Tween.EASE_OUT)
	_attack_tween.tween_property(self, "global_position", _home_position, duration * 0.45).set_ease(Tween.EASE_IN)


func _build_visual() -> void:
	_visual = Polygon2D.new()
	_visual.polygon = _circle_points(28, 16)
	add_child(_visual)

	_face_label = Label.new()
	_face_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_face_label.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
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


func _refresh_visual() -> void:
	if _visual:
		_visual.color = EMOTION_COLORS.get(emotion_state, EMOTION_COLORS["neutral"])
	if _face_label:
		_face_label.text = _face_for_emotion(emotion_state)
	if _hp_label:
		_hp_label.text = "ATK %d" % attack_power


func _face_for_emotion(emotion: String) -> String:
	match emotion:
		"angry", "fire":
			return ">_<"
		"happy":
			return "^_^"
		"ice":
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
