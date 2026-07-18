## trash.gd
## Мусор / радиоактивные отходы. RigidBody2D — можно толкать и «цеплять» к игроку.
extends RigidBody2D

enum TrashKind { NORMAL, TOXIC }

@export var kind: TrashKind = TrashKind.NORMAL

var is_held: bool = false
var trash_type: String = "normal" ## "normal" | "toxic" — читает Player

@onready var visual: Polygon2D = $Visual
@onready var emoji: Label = $Emoji


func _ready() -> void:
	add_to_group("trash")
	contact_monitor = true
	max_contacts_reported = 4
	gravity_scale = 0.0 ## в космосе почти нет гравитации
	linear_damp = 2.5
	angular_damp = 3.0
	_apply_kind()


func setup(kind_value: TrashKind) -> void:
	kind = kind_value
	if is_inside_tree():
		_apply_kind()


func _apply_kind() -> void:
	match kind:
		TrashKind.TOXIC:
			trash_type = "toxic"
			visual.color = Color(0.95, 0.2, 0.15)
			emoji.text = "💀"
			# Круглый «шар» — токсичные отходы
			visual.polygon = PackedVector2Array([
				Vector2(0, -12), Vector2(8, -8), Vector2(12, 0), Vector2(8, 8),
				Vector2(0, 12), Vector2(-8, 8), Vector2(-12, 0), Vector2(-8, -8)
			])
		TrashKind.NORMAL:
			trash_type = "normal"
			visual.color = Color(0.55, 0.55, 0.6)
			emoji.text = "📦"
			visual.polygon = PackedVector2Array([
				Vector2(-10, -10), Vector2(10, -10), Vector2(10, 10), Vector2(-10, 10)
			])


func on_picked_up(_by: Node) -> void:
	is_held = true
	freeze = true
	collision_layer = 0
	collision_mask = 0


func on_deposited() -> void:
	# Небольшая вспышка перед удалением
	var tw := create_tween()
	tw.tween_property(self, "scale", Vector2.ZERO, 0.15)
	tw.tween_callback(queue_free)
