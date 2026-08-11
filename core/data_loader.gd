## data_loader.gd
## Универсальная загрузка JSON из папок контента (cards/, mods/).
## Повреждённые файлы пропускаются с сообщением в консоль.
class_name DataLoader
extends RefCounted

## Загружает все .json из директории. Возвращает массив Dictionary.
static func load_json_directory(path: String) -> Array[Dictionary]:
	var results: Array[Dictionary] = []
	var dir := DirAccess.open(path)
	if dir == null:
		push_warning("[DataLoader] Не удалось открыть папку: %s" % path)
		return results

	dir.list_dir_begin()
	var file_name := dir.get_next()
	while file_name != "":
		if not dir.current_is_dir() and file_name.ends_with(".json"):
			var full_path := path.path_join(file_name)
			var data := load_json_file(full_path)
			if not data.is_empty():
				data["_source_path"] = full_path
				results.append(data)
		file_name = dir.get_next()
	dir.list_dir_end()
	return results


## Парсит один JSON-файл. Пустой Dictionary при ошибке.
static func load_json_file(path: String) -> Dictionary:
	if not FileAccess.file_exists(path):
		push_error("[DataLoader] Файл не найден: %s" % path)
		return {}

	var file := FileAccess.open(path, FileAccess.READ)
	if file == null:
		push_error("[DataLoader] Не удалось прочитать: %s (err %s)" % [path, FileAccess.get_open_error()])
		return {}

	var text := file.get_as_text()
	file.close()

	var json := JSON.new()
	var err := json.parse(text)
	if err != OK:
		push_error("[DataLoader] Битый JSON '%s': %s (строка %d)" % [path, json.get_error_message(), json.get_error_line()])
		return {}

	var data: Variant = json.data
	if typeof(data) != TYPE_DICTIONARY:
		push_error("[DataLoader] Корень JSON должен быть объектом: %s" % path)
		return {}
	return data as Dictionary


## Сохраняет Dictionary в JSON-файл (красивый отступ).
static func save_json_file(path: String, data: Dictionary) -> Error:
	var dir_path := path.get_base_dir()
	if not DirAccess.dir_exists_absolute(ProjectSettings.globalize_path(dir_path)):
		var abs_dir := ProjectSettings.globalize_path(dir_path)
		var mk_err := DirAccess.make_dir_recursive_absolute(abs_dir)
		if mk_err != OK:
			push_error("[DataLoader] Не удалось создать папку: %s" % dir_path)
			return mk_err

	var file := FileAccess.open(path, FileAccess.WRITE)
	if file == null:
		push_error("[DataLoader] Не удалось записать: %s" % path)
		return FileAccess.get_open_error()

	file.store_string(JSON.stringify(data, "\t"))
	file.close()
	return OK
