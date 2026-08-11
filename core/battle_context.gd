## battle_context.gd
## Контекст боя: кто ходит, команды, ссылки на сущности.
## Передаётся в CardSystem.apply_card_effect.
class_name BattleContext
extends RefCounted

## Индекс активного игрока (0..3)
var actor_index: int = 0
## Все участники боя
var players: Array = [] ## Array[PlayerEntity]
## Команда актора: 0 или 1
var actor_team: int = 0
## Случайный сид для детерминизма в сети (опционально)
var rng_seed: int = 0
## Фаза: "select" | "resolve" | "attack" | "reward"
var phase: String = "select"
## Доп. флаги эффектов (ловушки, отравление и т.д.)
var flags: Dictionary = {}


func get_actor() -> PlayerEntity:
	if actor_index < 0 or actor_index >= players.size():
		return null
	return players[actor_index] as PlayerEntity


func get_ally() -> PlayerEntity:
	var actor := get_actor()
	if actor == null:
		return null
	for p: PlayerEntity in players:
		if p != actor and p.team_id == actor.team_id:
			return p
	return null


func get_enemies() -> Array[PlayerEntity]:
	var result: Array[PlayerEntity] = []
	var actor := get_actor()
	if actor == null:
		return result
	for p: PlayerEntity in players:
		if p.team_id != actor.team_id:
			result.append(p)
	return result


func get_team_players(team_id: int) -> Array[PlayerEntity]:
	var result: Array[PlayerEntity] = []
	for p: PlayerEntity in players:
		if p.team_id == team_id:
			result.append(p)
	return result
