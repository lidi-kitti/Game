## movement_system.gd
## Тактическое перемещение камней: близко / далеко / сбоку.
## Autoload: MovementSystem
extends Node

signal position_changed(player_index: int, tier: String)

enum PositionTier { MID, CLOSE, FAR, SIDE }

const TIER_NAMES := {
	PositionTier.MID: "mid",
	PositionTier.CLOSE: "close",
	PositionTier.FAR: "far",
	PositionTier.SIDE: "side",
}


func apply_tier(stone: Stone, tier: PositionTier, enemy_stone: Stone = null) -> void:
	if stone == null:
		return
	var tier_name: String = TIER_NAMES.get(tier, "mid")
	stone.set_position_tier(tier_name, enemy_stone)
	position_changed.emit(stone.get_meta("owner_index", 0) if stone.has_meta("owner_index") else 0, tier_name)


func get_tier_for_player(player: PlayerEntity) -> PositionTier:
	if player == null or player.stone == null:
		return PositionTier.MID
	match player.stone.position_tier:
		"close":
			return PositionTier.CLOSE
		"far":
			return PositionTier.FAR
		"side":
			return PositionTier.SIDE
		_:
			return PositionTier.MID


func move_stone_to_tier(player: PlayerEntity, tier: PositionTier, base_pos: Vector2, enemy_pos: Vector2) -> void:
	if player == null or player.stone == null:
		return
	var offset := _offset_for_tier(tier, base_pos, enemy_pos)
	var target := base_pos + offset
	player.stone.move_to_tactical(target)
	var enemy_stone: Stone = null
	for p: PlayerEntity in GameManager.players:
		if p.team_id != player.team_id and p.stone:
			enemy_stone = p.stone
			break
	apply_tier(player.stone, tier, enemy_stone)


func _offset_for_tier(tier: PositionTier, base: Vector2, enemy: Vector2) -> Vector2:
	var dir := (enemy - base).normalized()
	var side := Vector2(-dir.y, dir.x)
	match tier:
		PositionTier.CLOSE:
			return dir * 36.0
		PositionTier.FAR:
			return -dir * 36.0
		PositionTier.SIDE:
			return side * 42.0
		_:
			return Vector2.ZERO
