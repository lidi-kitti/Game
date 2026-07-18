## portal.gd
## Центральный перерабатывающий портал — светящаяся вращающаяся воронка.
extends Area2D

signal trash_accepted(points: int)

@onready var funnel: Polygon2D = $Funnel
@onready var glow: Polygon2D = $Glow
@onready var ring: Polygon2D = $Ring


func _ready() -> void:
	add_to_group("portal")
	# Мягкое свечение пульсацией
	var tw := create_tween().set_loops()
	tw.tween_property(glow, "modulate:a", 0.35, 0.8)
	tw.tween_property(glow, "modulate:a", 0.85, 0.8)


func _process(delta: float) -> void:
	funnel.rotation += delta * 1.8
	ring.rotation -= delta * 1.2


func flash_coop() -> void:
	# Визуальный отклик на кооперативный бонус x2
	var tw := create_tween()
	tw.tween_property(glow, "modulate", Color(1.0, 1.0, 0.3, 1.0), 0.1)
	tw.tween_property(glow, "modulate", Color(0.4, 0.9, 1.0, 0.7), 0.35)
