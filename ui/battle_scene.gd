## battle_scene.gd
## Локальный тестовый бой 2v2: поле, камни, цепи, рука текущего игрока.
extends Node2D

const PLAYER_NAMES := ["Алекс", "Борис", "Вика", "Глеб"]
## Позиции: команда 0 слева, команда 1 справа
const STONE_POS := [
	Vector2(220, 200),
	Vector2(220, 420),
	Vector2(780, 200),
	Vector2(780, 420),
]
const CHAIN_OFFSET := [
	Vector2(-70, 0),
	Vector2(-70, 0),
	Vector2(70, 0),
	Vector2(70, 0),
]

var _hand_row: HBoxContainer
var _phase_label: Label
var _timer_label: Label
var _log_box: RichTextLabel
var _selector_label: Label
var _bg_particles: CPUParticles2D


func _ready() -> void:
	_build_field()
	_build_hud()
	_spawn_players()
	GameManager.log_message.connect(_on_log)
	GameManager.battle_phase_changed.connect(_on_phase)
	GameManager.round_started.connect(func(_r: int) -> void: _refresh_hand())
	GameManager.battle_phase_changed.connect(func(_p: String) -> void: _refresh_hand())


func _process(_delta: float) -> void:
	if _timer_label and GameManager.battle_phase == "select":
		_timer_label.text = "⏱ %.0f" % GameManager.select_time_left


func _build_field() -> void:
	# Фон
	var bg := ColorRect.new()
	bg.color = Color(0.08, 0.1, 0.14)
	bg.set_anchors_preset(Control.PRESET_FULL_RECT)
	bg.z_index = -10
	# ColorRect как Control в Node2D — обернём CanvasLayer
	var layer := CanvasLayer.new()
	layer.layer = -1
	add_child(layer)
	var root_ctrl := Control.new()
	root_ctrl.set_anchors_preset(Control.PRESET_FULL_RECT)
	layer.add_child(root_ctrl)
	bg.set_anchors_preset(Control.PRESET_FULL_RECT)
	root_ctrl.add_child(bg)

	# Градиентная «арена»
	var arena := ColorRect.new()
	arena.color = Color(0.12, 0.16, 0.22, 0.9)
	arena.position = Vector2(80, 80)
	arena.size = Vector2(840, 420)
	root_ctrl.add_child(arena)

	var mid := ColorRect.new()
	mid.color = Color(0.25, 0.35, 0.45, 0.35)
	mid.position = Vector2(490, 80)
	mid.size = Vector2(4, 420)
	root_ctrl.add_child(mid)

	var t0 := Label.new()
	t0.text = "КОМАНДА A"
	t0.position = Vector2(140, 90)
	t0.add_theme_font_size_override("font_size", 18)
	root_ctrl.add_child(t0)

	var t1 := Label.new()
	t1.text = "КОМАНДА B"
	t1.position = Vector2(700, 90)
	t1.add_theme_font_size_override("font_size", 18)
	root_ctrl.add_child(t1)

	_bg_particles = CPUParticles2D.new()
	_bg_particles.amount = 24
	_bg_particles.lifetime = 4.0
	_bg_particles.emission_shape = CPUParticles2D.EMISSION_SHAPE_RECTANGLE
	_bg_particles.emission_rect_extents = Vector2(500, 300)
	_bg_particles.position = Vector2(500, 300)
	_bg_particles.direction = Vector2(0, -1)
	_bg_particles.spread = 180
	_bg_particles.gravity = Vector2(0, 12)
	_bg_particles.initial_velocity_min = 8
	_bg_particles.initial_velocity_max = 28
	_bg_particles.scale_amount_min = 1.5
	_bg_particles.scale_amount_max = 3.0
	_bg_particles.color = Color(0.4, 0.7, 0.9, 0.35)
	add_child(_bg_particles)


func _build_hud() -> void:
	var hud := CanvasLayer.new()
	add_child(hud)
	var root := Control.new()
	root.set_anchors_preset(Control.PRESET_FULL_RECT)
	hud.add_child(root)

	_phase_label = Label.new()
	_phase_label.position = Vector2(20, 12)
	_phase_label.add_theme_font_size_override("font_size", 20)
	_phase_label.text = "Лоб в лоб — локальный бой"
	root.add_child(_phase_label)

	_timer_label = Label.new()
	_timer_label.position = Vector2(460, 12)
	_timer_label.add_theme_font_size_override("font_size", 20)
	root.add_child(_timer_label)

	_selector_label = Label.new()
	_selector_label.position = Vector2(20, 520)
	_selector_label.add_theme_font_size_override("font_size", 16)
	root.add_child(_selector_label)

	_hand_row = HBoxContainer.new()
	_hand_row.position = Vector2(20, 550)
	_hand_row.add_theme_constant_override("separation", 12)
	root.add_child(_hand_row)

	var btn_back := Button.new()
	btn_back.text = "В меню"
	btn_back.position = Vector2(880, 12)
	btn_back.pressed.connect(func() -> void: GameManager.go_menu())
	root.add_child(btn_back)

	_log_box = RichTextLabel.new()
	_log_box.position = Vector2(620, 520)
	_log_box.size = Vector2(360, 160)
	_log_box.bbcode_enabled = true
	_log_box.scroll_following = true
	root.add_child(_log_box)


func _spawn_players() -> void:
	var list: Array[PlayerEntity] = []
	var base_deck := CardSystemService.build_deck(2)

	for i in 4:
		var stone := Stone.new()
		stone.name = "Stone_%d" % i
		stone.position = STONE_POS[i]
		stone.base_attack = 5
		add_child(stone)

		var chain := Chain.new()
		chain.name = "Chain_%d" % i
		chain.position = STONE_POS[i] + CHAIN_OFFSET[i]
		chain.max_durability = 10
		add_child(chain)

		var player := PlayerEntity.new()
		player.name = "Player_%d" % i
		player.position = STONE_POS[i]
		add_child(player)
		var team := 0 if i < 2 else 1
		player.setup(i, team, PLAYER_NAMES[i], stone, chain)

		# Уникальная колода на игрока (перемешанная копия)
		var deck := base_deck.duplicate()
		deck.shuffle()
		player.reset_for_match(deck)
		list.append(player)

		var name_lbl := Label.new()
		name_lbl.text = PLAYER_NAMES[i]
		name_lbl.position = STONE_POS[i] + Vector2(-30, 40)
		add_child(name_lbl)

	GameManager.register_battle_players(list)
	_refresh_hand()


func _refresh_hand() -> void:
	for c in _hand_row.get_children():
		c.queue_free()

	var selector := GameManager.get_current_selector()
	if selector == null:
		_selector_label.text = ""
		return

	_selector_label.text = "Выбирает: %s (команда %d)" % [selector.display_name, selector.team_id + 1]

	if GameManager.battle_phase != "select":
		return

	for cid: String in selector.hand:
		var data: CardData = CardSystemService.get_card(cid)
		if data == null:
			continue
		var view := CardView.new()
		_hand_row.add_child(view)
		view.bind_data(data)
		if selector.selected_card_id == cid:
			view.set_selected(true)
		view.card_clicked.connect(_on_card_clicked)


func _on_card_clicked(card_id: String) -> void:
	var selector := GameManager.get_current_selector()
	if selector == null:
		return
	GameManager.submit_card_choice(selector.player_index, card_id)
	_refresh_hand()


func _on_log(text: String) -> void:
	if _log_box:
		_log_box.append_text(text + "\n")


func _on_phase(phase: String) -> void:
	if _phase_label:
		_phase_label.text = "Фаза: %s | Раунд %d" % [phase, GameManager.round_index]
	_refresh_hand()
