# Astro Cleaners — кооперативная уборка планет

Локальный кооп **или** онлайн через **Steam** (лобби + P2P, без проброса портов).

## Быстрый старт

1. Установите [Godot 4.2+](https://godotengine.org/download).
2. Для **Steam-онлайна** установите **GodotSteam** (см. ниже). Без него работает только локальный кооп.
3. Запустите Steam-клиент и войдите в аккаунт.
4. Откройте проект в Godot → **F5**.

## Управление

| Режим | Игрок | Движение | Действие |
|-------|-------|----------|----------|
| Локальный | P1 | WASD | E |
| Локальный | P2 | Стрелки | Shift |
| Steam | Каждый на своём ПК | WASD | E |

Мусор → портал. Вместе у портала + почти одновременный E = **x2**. Esc — в меню.

## Steam Online

### 1. Установить GodotSteam

Нужен плагин с **SteamMultiplayerPeer** (GodotSteam 4.17+ либо GodotSteam + MultiplayerPeer):

1. Скачайте GDExtension: [GodotSteam releases](https://codeberg.org/godotsteam/godotsteam/releases) / [документация](https://godotsteam.com/)
2. Распакуйте в `addons/godotsteam/` (рядом должны быть `libsteam_api` / `steam_api64.dll`)
3. Перезапустите Godot — класс `Steam` и `SteamMultiplayerPeer` появятся в ClassDB
4. В корне проекта уже есть `steam_appid.txt` с **480** (Spacewar — тестовый App ID Valve)

> Для релиза замените `480` на свой Steam App ID в `steam_appid.txt` и в `scripts/autoload/steam_service.gd` → `APP_ID`.

### 2. Как играть вдвоём

1. **Хост:** меню → «Создать лобби» → «Пригласить друга» (Steam Overlay) или скинуть Lobby ID  
2. **Гость:** ввести Lobby ID → «Войти» (или принять инвайт в Overlay)  
3. Хост жмёт **«Начать игру»**

NAT / firewall обходит **Steam Relay** — порты пробрасывать не нужно.

### 3. Требования

- Steam запущен  
- Оба игрока в друзьях (для инвайта) или знают Lobby ID  
- GodotSteam совместим с вашей версией Godot  

## Архитектура сети

```mermaid
graph LR
    Steam[Steam Lobbies] --> Host
    Steam --> Client
    Host[Host P1 + авторитет] -->|SteamMultiplayerPeer RPC| Client[Client P2]
    Host --> Timer[Таймер / спавн мусора]
    Host --> Score[Сдача и очки]
```

| Компонент | Файл |
|-----------|------|
| Steam init / лобби | `scripts/autoload/steam_service.gd` |
| Сессия / peer | `scripts/autoload/network.gd` |
| Меню | `scenes/menu.tscn` |
| Игра | `scenes/main.tscn` |

Без GodotSteam кнопки Steam неактивны, локальный режим работает как раньше.

## Структура

```
game/
├── project.godot
├── steam_appid.txt          # 480 для тестов
├── scenes/
│   ├── menu.tscn
│   ├── main.tscn
│   ├── player.tscn
│   ├── trash.tscn
│   └── portal.tscn
└── scripts/
    ├── autoload/
    │   ├── steam_service.gd
    │   └── network.gd
    ├── menu.gd
    ├── main.gd
    ├── player.gd
    ├── trash.gd
    └── portal.gd
```

## Правила матча

- 120 секунд, спавн мусора каждые 30 с  
- `📦` = 1 очко, `💀` = 2  
- Кооп x2 у портала  
- Ничья → «Дружба победила!»  
