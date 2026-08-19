## user_preferences.gd
## Сохранение кастомизации камня в user://user_data/user_preferences.json
## Autoload: UserPreferences
extends Node

signal preferences_changed()

const PREFS_PATH := "user://user_data/user_preferences.json"
const TEXTURES_DIR := "res://stone_textures"

var stone_texture: String = "stone_neutral.png"
var base_color: Color = Color(0.75, 0.78, 0.85)
var glow_enabled: bool = false
var glow_color: Color = Color(1.0, 0.85, 0.35)
var size_scale: float = 1.0


func _ready() -> void:
	_ensure_dirs()
	load_preferences()


func load_preferences() -> void:
	var data := DataLoader.load_json_file(PREFS_PATH)
	if data.is_empty():
		return
	stone_texture = str(data.get("stone_texture", stone_texture))
	var bc: Variant = data.get("base_color", [])
	if typeof(bc) == TYPE_ARRAY and (bc as Array).size() >= 3:
		base_color = Color(float(bc[0]), float(bc[1]), float(bc[2]))
	glow_enabled = bool(data.get("glow_enabled", false))
	var gc: Variant = data.get("glow_color", [])
	if typeof(gc) == TYPE_ARRAY and (gc as Array).size() >= 3:
		glow_color = Color(float(gc[0]), float(gc[1]), float(gc[2]))
	size_scale = clampf(float(data.get("size_scale", 1.0)), 0.5, 1.5)
	preferences_changed.emit()


func save_preferences() -> Error:
	var data := {
		"stone_texture": stone_texture,
		"base_color": [base_color.r, base_color.g, base_color.b],
		"glow_enabled": glow_enabled,
		"glow_color": [glow_color.r, glow_color.g, glow_color.b],
		"size_scale": size_scale,
	}
	var err := DataLoader.save_json_file(PREFS_PATH, data)
	if err == OK:
		preferences_changed.emit()
	return err


func reset_to_defaults() -> void:
	stone_texture = "stone_neutral.png"
	base_color = Color(0.75, 0.78, 0.85)
	glow_enabled = false
	glow_color = Color(1.0, 0.85, 0.35)
	size_scale = 1.0
	save_preferences()


func get_texture_path_for_state(state: String) -> String:
	var fname := "stone_%s.png" % state
	var path := "%s/%s" % [TEXTURES_DIR, fname]
	if ResourceLoader.exists(path):
		return path
	if ResourceLoader.exists("%s/%s" % [TEXTURES_DIR, stone_texture]):
		return "%s/%s" % [TEXTURES_DIR, stone_texture]
	return ""


func list_available_textures() -> PackedStringArray:
	var list: PackedStringArray = []
	var dir := DirAccess.open(TEXTURES_DIR)
	if dir == null:
		return list
	dir.list_dir_begin()
	var f := dir.get_next()
	while f != "":
		if not dir.current_is_dir() and f.ends_with(".png"):
			list.append(f)
		f = dir.get_next()
	dir.list_dir_end()
	list.sort()
	return list


func _ensure_dirs() -> void:
	var abs := ProjectSettings.globalize_path("user://user_data")
	if not DirAccess.dir_exists_absolute(abs):
		DirAccess.make_dir_recursive_absolute(abs)
