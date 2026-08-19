## trap_system.gd
## Размещение и активация ловушек на сетке поля (локальные координаты арены).
## Autoload: TrapSystem
extends Node

signal trap_placed(trap: Trap)
signal trap_triggered(trap: Trap, stone: Stone)
signal placement_mode_changed(active: bool, player_index: int)

const CELL_SIZE := 56

var traps: Array[Trap] = []
var _placement_active: bool = false
var _pending_player_index: int = -1
var _pending_card: CardData = null
var _arena_origin: Vector2 = Vector2.ZERO
var _grid_cols: int = 10
var _grid_rows: int = 5
var _parent_layer: Node2D = null


func begin_placement(player_index: int, card: CardData, layer: Node2D, arena_origin: Vector2) -> void:
	_pending_player_index = player_index
	_pending_card = card
	_parent_layer = layer
	_arena_origin = arena_origin
	_placement_active = true
	placement_mode_changed.emit(true, player_index)


func cancel_placement() -> void:
	_placement_active = false
	_pending_player_index = -1
	_pending_card = null
	placement_mode_changed.emit(false, -1)


func is_placement_active() -> bool:
	return _placement_active


func try_place_at_local(local_pos: Vector2, player: PlayerEntity) -> bool:
	if not _placement_active or _pending_card == null or player == null or _parent_layer == null:
		return false
	var cell := world_to_cell(local_pos)
	if not _is_valid_cell(cell, player):
		return false
	var trap_data: Dictionary = _pending_card.effects.get("trap", _pending_card.effects)
	var effect_type := str(trap_data.get("effect_type", trap_data.get("type", "damage")))
	var effect_value := int(trap_data.get("value", trap_data.get("damage", 2)))
	var trap := Trap.new()
	trap.position = cell_to_world(cell)
	_parent_layer.add_child(trap)
	trap.setup(player.player_index, player.team_id, effect_type, effect_value, cell, _pending_card.id)
	traps.append(trap)
	trap_placed.emit(trap)
	cancel_placement()
	return true


func try_auto_place(player: PlayerEntity) -> bool:
	var cells := get_highlight_cells(player)
	if cells.is_empty():
		return false
	return try_place_at_local(cell_to_world(cells[0]), player)


func cleanse_at(local_pos: Vector2, radius_cells: int, cleanser_team: int) -> int:
	var removed := 0
	var to_remove: Array[Trap] = []
	for trap: Trap in traps:
		if trap.owner_team_id == cleanser_team:
			continue
		if trap.position.distance_to(local_pos) <= float(radius_cells * CELL_SIZE):
			to_remove.append(trap)
	for trap: Trap in to_remove:
		traps.erase(trap)
		trap.queue_free()
		removed += 1
	return removed


func check_triggers_moving_stone(stone: Stone, player: PlayerEntity) -> void:
	if stone == null or player == null:
		return
	for trap: Trap in traps.duplicate():
		if stone.position.distance_to(trap.position) < CELL_SIZE * 0.45:
			trap.activate_on(stone, player)
			traps.erase(trap)
			trap_triggered.emit(trap, stone)


func update_visibility(viewer_team: int, viewer_index: int) -> void:
	for trap: Trap in traps:
		trap.set_viewer_context(viewer_team, viewer_index)


func clear_all() -> void:
	for trap: Trap in traps:
		trap.queue_free()
	traps.clear()
	cancel_placement()


func get_highlight_cells(player: PlayerEntity) -> Array[Vector2i]:
	var cells: Array[Vector2i] = []
	if player == null:
		return cells
	for x in _grid_cols:
		for y in _grid_rows:
			var c := Vector2i(x, y)
			if _is_valid_cell(c, player):
				cells.append(c)
	return cells


func cell_to_world(cell: Vector2i) -> Vector2:
	return _arena_origin + Vector2(float(cell.x) + 0.5, float(cell.y) + 0.5) * float(CELL_SIZE)


func world_to_cell(local_pos: Vector2) -> Vector2i:
	var rel := local_pos - _arena_origin
	return Vector2i(int(floor(rel.x / CELL_SIZE)), int(floor(rel.y / CELL_SIZE)))


func _is_valid_cell(cell: Vector2i, player: PlayerEntity) -> bool:
	if cell.x < 0 or cell.y < 0 or cell.x >= _grid_cols or cell.y >= _grid_rows:
		return false
	for trap: Trap in traps:
		if trap.grid_cell == cell:
			return false
	var cell_pos := cell_to_world(cell)
	if player.stone and player.stone.position.distance_to(cell_pos) < CELL_SIZE * 0.55:
		return false
	for p: PlayerEntity in GameManager.players:
		if p.stone and p != player:
			if p.stone.position.distance_to(cell_pos) < CELL_SIZE * 0.55:
				return false
	return true
