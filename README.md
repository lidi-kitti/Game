# Лоб в лоб (Chain Breaker)

Карточная дуэль **2v2**: у каждого игрока есть **камень** (атака) и **цепь** (защита). Цель — разрушить цепи противников, сохранив свои.

> **Веб-версия (онлайн 2×2, React + TS + Node WebSocket)** живёт в папке [`web/`](web/README.md):
> `cd web && npm install && npm run dev` → http://localhost:5173. Она использует те же JSON-карты из `cards/`.

## Быстрый старт

1. Откройте проект в **Godot 4.2+** (проект помечен как 4.7).
2. F5 → главное меню.
3. **Локальный бой (тест 2v2)** — hotseat: по очереди выбираете карты за Алекса → Бориса → Вику → Глеба.
4. **Редактор карт** — создать JSON в `user://mods/`.
5. **Сетевое лобби** — ENet host/join + заготовки Steam P2P.

Подробности по контенту: [docs/ADDING_CARDS.md](docs/ADDING_CARDS.md).

## Архитектура

```
game/
├── core/
│   ├── game_manager.gd       # Состояния, раунды, фазы боя
│   ├── card_system.gd        # Загрузка/применение карт (autoload CardSystemService)
│   ├── network_manager.gd    # ENet + заготовки Steam
│   ├── data_loader.gd        # JSON I/O
│   └── battle_context.gd     # Контекст применения эффектов
├── entities/
│   ├── stone.gd              # Камень
│   ├── chain.gd              # Цепь
│   ├── card.gd               # UI карты (CardView)
│   ├── card_data.gd          # Модель из JSON
│   └── player_entity.gd      # Игрок: рука/колода/статусы
├── ui/
│   ├── menu.tscn
│   ├── battle_scene.tscn
│   ├── card_editor.tscn
│   └── lobby.tscn
├── cards/                    # Built-in JSON карты
├── mods/                     # Репозиторные моды
└── docs/ADDING_CARDS.md
```

Движок и контент разделены: новая карта = новый JSON, без пересборки логики.

## Поток боя

1. Раздача по 3 карты  
2. Выбор (15 сек / hotseat)  
3. Применение: `team_effect` → `trap` → `attack`/`defense`  
4. Атаки камней по цепям напротив (0↔2, 1↔3)  
5. Разрушение цепи → конец матча, победители забирают карты  

## Стартовые карты

| ID | Название |
|----|----------|
| `fire_strike` | Огненный удар |
| `steel_chain` | Стальная цепь |
| `fire_and_water` | Огонь и вода |
| `stone_skin` | Каменная кожа |
| `poison_bite` | Отравленный укус |
| `ally_shield` | Щит союзника |
| `shockwave` | Взрывная волна |
| `heal` | Исцеление |
| `tripwire` | Растяжка (ловушка) |

## Сеть

- **Локально** — без peer, 4 слота.  
- **ENet** — `NetworkManager.host_enet` / `join_enet`.  
- **Steam** — заготовки в `network_manager.gd` + опциональный `SteamService` (GodotSteam).  
  Синхронизируются действия (выбор карт); расчёт боя пока доверительный / локальный.

## Steam (опционально)

См. `addons/README_GODOTSTEAM.txt`. Без плагина локальный режим и ENet работают.

Тестовый App ID: `480` (`steam_appid.txt`).
