## battle_scene.gd
## Бой 2v2: 3 колоды, счёт, позиционирование, ловушки, предпросмотр.
extends Node2D

const PLAYER_NAMES := ["Алекс", "Борис", "Вика", "Глеб"]
const HAND_PANEL_H := 280.0
const ARENA_TOP := 96.0

var _hand_scroll: ScrollContainer
var _hand_row: HBoxContainer
var _trap_panel: HBoxContainer
var _phase_label: Label
var _timer_label: Label
var _score_label: Label
var _log_box: RichTextLabel
var _selector_label: Label
var _hand_panel: PanelContainer
var _position_panel: HBoxContainer
var _overlay: ColorRect
var _overlay_title: Label
var _arena_layer: Node2D
var _grid_layer: Node2D
var _hud_root: Control
var _name_labels: Array[Label] = []
var _refresh_token: int = 0
var _team_a_label: Label
var _team_b_label: Label
var _arena_origin: Vector2 = Vector2(200, 120)


func _ready() -> void:
	_build_field()
	_build_hud()
	_spawn_players()
	PreviewSystem.bind_parent(_hud_root)
	get_viewport().size_changed.connect(_relayout)
	GameManager.log_message.connect(_on_log)
	GameManager.battle_phase_changed.connect(_on_phase)
	GameManager.round_started.connect(func(_r: int) -> void: _request_hand_refresh())
	GameManager.round_ended.connect(_on_round_ended)
	GameManager.score_changed.connect(_on_score_changed)
	TrapSystem.placement_mode_changed.connect(_on_trap_mode)
	set_process(false)


func _process(_delta: float) -> void:
	if _timer_label == null:
		return
	match GameManager.battle_phase:
		"select":
			_timer_label.text = "%.0f с" % GameManager.select_time_left
		"position":
			_timer_label.text = "%.0f с" % GameManager.position_time_left
		_:
			_timer_label.text = "—"


func _build_field() -> void:
	var layer := CanvasLayer.new()
	layer.layer = -1
	add_child(layer)
	var root_ctrl := Control.new()
	root_ctrl.set_anchors_preset(Control.PRESET_FULL_RECT)
	layer.add_child(root_ctrl)

	var bg := ColorRect.new()
	bg.color = UIKit.BG
	bg.set_anchors_preset(Control.PRESET_FULL_RECT)
	root_ctrl.add_child(bg)

	var arena := PanelContainer.new()
	arena.set_anchors_preset(Control.PRESET_FULL_RECT)
	arena.offset_left = 80
	arena.offset_right = -80
	arena.offset_top = ARENA_TOP
	arena.offset_bottom = -(HAND_PANEL_H + 24)
	var arena_style := StyleBoxFlat.new()
	arena_style.bg_color = Color(0.11, 0.15, 0.2, 0.92)
	arena_style.set_border_width_all(2)
	arena_style.border_color = UIKit.PANEL_BORDER
	arena_style.set_corner_radius_all(16)
	arena.add_theme_stylebox_override("panel", arena_style)
	root_ctrl.add_child(arena)

	_arena_layer = Node2D.new()
	_arena_layer.name = "ArenaEntities"
	add_child(_arena_layer)

	_grid_layer = Node2D.new()
	_grid_layer.name = "TrapGrid"
	_arena_layer.add_child(_grid_layer)


func _build_hud() -> void:
	var hud := CanvasLayer.new()
	hud.layer = 10
	add_child(hud)
	_hud_root = Control.new()
	_hud_root.set_anchors_preset(Control.PRESET_FULL_RECT)
	_hud_root.mouse_filter = Control.MOUSE_FILTER_IGNORE
	hud.add_child(_hud_root)

	# Счёт
	_score_label = UIKit.title_label("Команда 1: 0  |  Команда 2: 0", 22)
	_score_label.set_anchors_preset(Control.PRESET_CENTER_TOP)
	_score_label.offset_left = -280
	_score_label.offset_right = 280
	_score_label.offset_top = 4
	_score_label.offset_bottom = 36
	_hud_root.add_child(_score_label)

	var teams_bar := HBoxContainer.new()
	teams_bar.set_anchors_preset(Control.PRESET_TOP_WIDE)
	teams_bar.offset_left = 96
	teams_bar.offset_right = -96
	teams_bar.offset_top = ARENA_TOP - 28
	teams_bar.offset_bottom = ARENA_TOP - 4
	teams_bar.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_hud_root.add_child(teams_bar)

	_team_a_label = UIKit.body_label("КОМАНДА А", 18)
	_team_a_label.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_team_a_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_LEFT
	_team_a_label.add_theme_color_override("font_color", Color(0.55, 0.85, 1.0))
	teams_bar.add_child(_team_a_label)

	_team_b_label = UIKit.body_label("КОМАНДА Б", 18)
	_team_b_label.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_team_b_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	_team_b_label.add_theme_color_override("font_color", Color(1.0, 0.7, 0.45))
	teams_bar.add_child(_team_b_label)

	var top := HBoxContainer.new()
	top.set_anchors_preset(Control.PRESET_TOP_WIDE)
	top.offset_left = 24
	top.offset_right = -24
	top.offset_top = 64
	top.offset_bottom = 104
	top.add_theme_constant_override("separation", 16)
	_hud_root.add_child(top)

	_phase_label = UIKit.body_label("Лоб в лоб", 18)
	_phase_label.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	top.add_child(_phase_label)

	_timer_label = UIKit.body_label("—", 20)
	_timer_label.add_theme_color_override("font_color", Color(1.0, 0.85, 0.4))
	top.add_child(_timer_label)

	var skip_btn := Button.new()
	skip_btn.text = "Пропустить"
	skip_btn.pressed.connect(func() -> void:
		match GameManager.battle_phase:
			"select":
				GameManager.force_finish_selection()
			"trap_place":
				GameManager.skip_trap_placement()
	)
	top.add_child(skip_btn)

	var btn_back := Button.new()
	btn_back.text = "В меню"
	btn_back.pressed.connect(func() -> void:
		GameManager.clear_battle()
		GameManager.go_menu()
	)
	top.add_child(btn_back)

	_log_box = RichTextLabel.new()
	_log_box.set_anchors_preset(Control.PRESET_CENTER_TOP)
	_log_box.offset_left = -240
	_log_box.offset_right = 240
	_log_box.offset_top = 108
	_log_box.offset_bottom = 168
	_log_box.scroll_following = true
	_log_box.add_theme_color_override("default_color", UIKit.MUTED)
	_hud_root.add_child(_log_box)

	_hand_panel = PanelContainer.new()
	_hand_panel.set_anchors_preset(Control.PRESET_BOTTOM_WIDE)
	_hand_panel.offset_left = 24
	_hand_panel.offset_right = -24
	_hand_panel.offset_top = -HAND_PANEL_H
	_hand_panel.offset_bottom = -8
	_hand_panel.add_theme_stylebox_override("panel", UIKit.panel_style())
	_hud_root.add_child(_hand_panel)

	var hand_vbox := VBoxContainer.new()
	hand_vbox.add_theme_constant_override("separation", 6)
	_hand_panel.add_child(hand_vbox)

	_selector_label = UIKit.body_label("", 16)
	hand_vbox.add_child(_selector_label)

	_hand_scroll = ScrollContainer.new()
	_hand_scroll.custom_minimum_size = Vector2(0, 210)
	_hand_scroll.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_hand_scroll.size_flags_vertical = Control.SIZE_SHRINK_BEGIN
	_hand_scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_AUTO
	_hand_scroll.vertical_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	hand_vbox.add_child(_hand_scroll)

	_hand_row = HBoxContainer.new()
	_hand_row.add_theme_constant_override("separation", 12)
	_hand_row.alignment = BoxContainer.ALIGNMENT_BEGIN
	_hand_row.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN
	_hand_row.size_flags_vertical = Control.SIZE_SHRINK_BEGIN
	_hand_scroll.add_child(_hand_row)

	_trap_panel = HBoxContainer.new()
	_trap_panel.alignment = BoxContainer.ALIGNMENT_CENTER
	_trap_panel.add_theme_constant_override("separation", 8)
	_trap_panel.visible = false
	hand_vbox.add_child(_trap_panel)
	var trap_hint := UIKit.body_label("Клик по зелёной клетке на поле", 13)
	_trap_panel.add_child(trap_hint)
	var trap_skip := Button.new()
	trap_skip.text = "Пропустить ловушку"
	trap_skip.pressed.connect(func() -> void: GameManager.skip_trap_placement())
	_trap_panel.add_child(trap_skip)

	_position_panel = HBoxContainer.new()
	_position_panel.alignment = BoxContainer.ALIGNMENT_CENTER
	_position_panel.add_theme_constant_override("separation", 8)
	_position_panel.visible = false
	hand_vbox.add_child(_position_panel)
	for tier_data: Array in [["close", "Ближе (+ATK)"], ["mid", "Центр"], ["far", "Дальше (-DMG)"], ["side", "Сбоку (dodge)"]]:
		var b := Button.new()
		b.text = tier_data[1]
		var tier: String = tier_data[0]
		b.pressed.connect(func() -> void: _on_position_clicked(tier))
		_position_panel.add_child(b)

	_build_overlay()


func _build_overlay() -> void:
	_overlay = ColorRect.new()
	_overlay.color = Color(0.02, 0.03, 0.05, 0.78)
	_overlay.set_anchors_preset(Control.PRESET_FULL_RECT)
	_overlay.visible = false
	_hud_root.add_child(_overlay)
	var ov_center := CenterContainer.new()
	ov_center.set_anchors_preset(Control.PRESET_FULL_RECT)
	_overlay.add_child(ov_center)
	var ov_box := VBoxContainer.new()
	ov_box.add_theme_constant_override("separation", 16)
	ov_center.add_child(ov_box)
	_overlay_title = UIKit.title_label("Победа!", 36)
	ov_box.add_child(_overlay_title)
	var again := UIKit.primary_button("Играть снова", 280, 48)
	again.pressed.connect(func() -> void:
		GameManager.clear_battle()
		GameManager.start_local_battle()
	)
	ov_box.add_child(again)
	var menu := UIKit.primary_button("В меню", 280, 44)
	menu.pressed.connect(func() -> void:
		GameManager.clear_battle()
		GameManager.go_menu()
	)
	ov_box.add_child(menu)


func _spawn_positions() -> Array[Vector2]:
	var vs := get_viewport().get_visible_rect().size
	var arena_h := vs.y - ARENA_TOP - HAND_PANEL_H - 24.0
	var cx := vs.x * 0.5
	var left_x := cx - vs.x * 0.28
	var right_x := cx + vs.x * 0.28
	var top_y := ARENA_TOP + arena_h * 0.32
	var bot_y := ARENA_TOP + arena_h * 0.68
	return [Vector2(left_x, top_y), Vector2(left_x, bot_y), Vector2(right_x, top_y), Vector2(right_x, bot_y)]


func _chain_offset_for(i: int) -> Vector2:
	return Vector2(-78, 0) if i < 2 else Vector2(78, 0)


func _spawn_players() -> void:
	var list: Array[PlayerEntity] = []
	var base_deck := CardSystemService.build_deck(2)
	var positions := _spawn_positions()
	_name_labels.clear()
	_arena_origin = Vector2(positions[0].x - 120, positions[0].y - 100)

	for i in 4:
		var stone := Stone.new()
		stone.name = "Stone_%d" % i
		stone.position = positions[i]
		stone.set_meta("owner_index", i)
		_arena_layer.add_child(stone)

		var chain := Chain.new()
		chain.position = positions[i] + _chain_offset_for(i)
		_arena_layer.add_child(chain)

		var player := PlayerEntity.new()
		player.position = positions[i]
		_arena_layer.add_child(player)
		player.setup(i, 0 if i < 2 else 1, PLAYER_NAMES[i], stone, chain)

		var deck := base_deck.duplicate()
		deck.shuffle()
		player.reset_for_match(deck)
		list.append(player)

		var name_lbl := Label.new()
		name_lbl.text = PLAYER_NAMES[i]
		name_lbl.position = positions[i] + Vector2(-40, 52)
		name_lbl.add_theme_color_override("font_color", UIKit.TEXT)
		_arena_layer.add_child(name_lbl)
		_name_labels.append(name_lbl)

	GameManager.register_battle_players(list)
	_request_hand_refresh()


func _relayout() -> void:
	if GameManager.players.is_empty():
		return
	var positions := _spawn_positions()
	for i in mini(4, GameManager.players.size()):
		var p: PlayerEntity = GameManager.players[i]
		p.position = positions[i]
		if p.stone:
			p.stone.position = positions[i]
			p.stone.set_home(positions[i])
		if p.chain:
			p.chain.position = positions[i] + _chain_offset_for(i)
		if i < _name_labels.size():
			_name_labels[i].position = positions[i] + Vector2(-40, 52)


func _request_hand_refresh() -> void:
	_refresh_token += 1
	call_deferred("_refresh_hand", _refresh_token)


func _clear_hand_row() -> void:
	if _hand_row == null:
		return
	for c in _hand_row.get_children():
		_hand_row.remove_child(c)
		c.queue_free()


func _refresh_hand(token: int) -> void:
	if token != _refresh_token:
		return
	_clear_hand_row()
	PreviewSystem.clear_preview()

	var selector := GameManager.get_current_selector()
	_position_panel.visible = GameManager.battle_phase == "position"
	_trap_panel.visible = GameManager.battle_phase == "trap_place"
	_hand_scroll.visible = GameManager.battle_phase == "select"

	if selector == null:
		_selector_label.text = ""
		return

	match GameManager.battle_phase:
		"select":
			_selector_label.text = "%s — выберите 1 карту из %d" % [selector.display_name, selector.round_hand.size()]
			for cid: String in selector.round_hand:
				var data: CardData = CardSystemService.get_card(cid)
				if data == null:
					continue
				var view := CardView.new()
				_hand_row.add_child(view)
				view.bind_data(data)
				if selector.round_selected_id == cid:
					view.set_selected(true)
				view.card_clicked.connect(func(id: String = cid) -> void: _on_hand_clicked(id))
				view.card_hovered.connect(func(id: String = cid) -> void:
					_on_card_hover(id, selector)
				)
				view.card_unhovered.connect(func() -> void: PreviewSystem.clear_preview())
			_update_hand_row_size()
		"trap_place":
			_selector_label.text = "%s — установите ловушку на поле" % selector.display_name
			_draw_trap_grid(selector)
		"position":
			_selector_label.text = "%s — выберите позицию камня" % selector.display_name
		_:
			_selector_label.text = "Фаза: %s" % GameManager.battle_phase


func _update_hand_row_size() -> void:
	if _hand_row == null:
		return
	var count := _hand_row.get_child_count()
	if count == 0:
		_hand_row.custom_minimum_size = Vector2.ZERO
		return
	var sep := 12
	var card_w := CardView.CARD_SIZE.x
	var total_w := count * card_w + (count - 1) * sep
	_hand_row.custom_minimum_size = Vector2(total_w, CardView.CARD_SIZE.y)


func _on_hand_clicked(card_id: String) -> void:
	var selector := GameManager.get_current_selector()
	if selector == null:
		return
	GameManager.submit_hand_choice(selector.player_index, card_id)
	_request_hand_refresh()


func _on_card_hover(card_id: String, player: PlayerEntity) -> void:
	var card: CardData = CardSystemService.get_card(card_id)
	PreviewSystem.show_card_preview(card, player)


func _on_position_clicked(tier: String) -> void:
	var selector := GameManager.get_current_selector()
	if selector == null:
		return
	GameManager.submit_position_choice(selector.player_index, tier)
	_request_hand_refresh()


func _on_trap_mode(active: bool, _player_index: int) -> void:
	if active:
		_request_hand_refresh()


func _draw_trap_grid(player: PlayerEntity) -> void:
	for c in _grid_layer.get_children():
		c.queue_free()
	var cells := TrapSystem.get_highlight_cells(player)
	for cell: Vector2i in cells:
		var marker := Polygon2D.new()
		marker.color = Color(0.3, 0.8, 0.4, 0.25)
		marker.polygon = PackedVector2Array([
			Vector2(-28, -28), Vector2(28, -28), Vector2(28, 28), Vector2(-28, 28)
		])
		marker.position = TrapSystem.cell_to_world(cell)
		_grid_layer.add_child(marker)


func _input(event: InputEvent) -> void:
	if GameManager.battle_phase != "trap_place":
		return
	if event is InputEventMouseButton and event.pressed:
		var local_pos := _arena_layer.to_local(event.global_position)
		if event.button_index == MOUSE_BUTTON_LEFT:
			GameManager.submit_trap_placement(local_pos)
			_request_hand_refresh()
			get_viewport().set_input_as_handled()
		elif event.button_index == MOUSE_BUTTON_RIGHT:
			GameManager.skip_trap_placement()
			_request_hand_refresh()
			get_viewport().set_input_as_handled()


func _on_log(text: String) -> void:
	if _log_box:
		_log_box.append_text(text + "\n")


func _on_phase(phase: String) -> void:
	if _phase_label:
		_phase_label.text = "Фаза: %s  ·  Раунд %d" % [phase, GameManager.round_index]
	set_process(phase in ["select", "position"])
	if phase == "match_over":
		_show_overlay()
	if phase == "trap_place":
		var selector := GameManager.get_current_selector()
		if selector and not selector.pending_trap_card_id.is_empty():
			var card: CardData = CardSystemService.get_card(selector.pending_trap_card_id)
			TrapSystem.begin_placement(selector.player_index, card, _arena_layer, _arena_origin)
			_draw_trap_grid(selector)
	elif phase != "trap_place":
		for c in _grid_layer.get_children():
			c.queue_free()
	_request_hand_refresh()


func _on_score_changed(t0: int, t1: int) -> void:
	if _score_label:
		_score_label.text = "Команда 1: %d  |  Команда 2: %d" % [t0, t1]
		var tw := create_tween()
		tw.tween_property(_score_label, "scale", Vector2(1.15, 1.15), 0.1)
		tw.tween_property(_score_label, "scale", Vector2.ONE, 0.12)


func _on_round_ended(winning_team: int) -> void:
	if _overlay_title:
		_overlay_title.text = "Победа команды %d!" % (winning_team + 1)


func _show_overlay() -> void:
	if _overlay:
		_overlay.visible = true
