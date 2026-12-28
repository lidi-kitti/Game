// СГЕНЕРИРОВАНО scripts/gen-cards.mjs из ../cards/**.json — не редактировать вручную.
// Обновите карты в Godot-папке cards/ и выполните: npm run gen:cards
/* eslint-disable */
export const RAW_BUILTIN_CARDS: unknown[] = [
  {
    "id": "ally_shield",
    "name": "Щит союзника",
    "type": "team_effect",
    "collection": "special",
    "description": "Передаёт 2 прочности со своей цепи на цепь союзника.",
    "icon": "res://icons/ally_shield.png",
    "effects": {
      "transfer_defense": {
        "amount": 2
      }
    },
    "rarity": "uncommon",
    "cost": 1,
    "_source": "../cards/ally_shield.json"
  },
  {
    "id": "ally_shield_50",
    "name": "Щит союзника",
    "type": "defense",
    "collection": "chain",
    "description": "Передаёт 3 прочности своей цепи союзнику.",
    "icon": "res://icons/ally_shield.png",
    "effects": {
      "transfer_defense": {
        "amount": 3
      }
    },
    "rarity": "rare",
    "cost": 2,
    "_source": "../cards/chain_collection/ally_shield_50.json"
  },
  {
    "id": "regeneration",
    "name": "Регенерация",
    "type": "defense",
    "collection": "chain",
    "description": "Восстанавливает 3 прочности цепи.",
    "icon": "res://icons/regeneration.png",
    "effects": {
      "self": {
        "heal": 3,
        "emotion": "happy"
      }
    },
    "rarity": "uncommon",
    "cost": 2,
    "_source": "../cards/chain_collection/regeneration.json"
  },
  {
    "id": "steel_links",
    "name": "Стальные звенья",
    "type": "defense",
    "collection": "chain",
    "description": "+6 к прочности цепи.",
    "icon": "res://icons/steel_links.png",
    "effects": {
      "self": {
        "durability_boost": 6,
        "emotion": "confident"
      }
    },
    "rarity": "uncommon",
    "cost": 2,
    "_source": "../cards/chain_collection/steel_links.json"
  },
  {
    "id": "fire_and_water",
    "name": "Огонь и вода",
    "type": "team_effect",
    "collection": "special",
    "description": "Вы — огненный камень, союзник — водный. При столкновении стихий у союзника −2 к цепи.",
    "icon": "res://icons/fire_water.png",
    "effects": {
      "self": {
        "attack_boost": 3,
        "element": "fire"
      },
      "ally": {
        "health_penalty": -2,
        "element": "water"
      }
    },
    "rarity": "rare",
    "cost": 2,
    "_source": "../cards/fire_and_water.json"
  },
  {
    "id": "fire_strike",
    "name": "Огненный удар",
    "type": "attack",
    "collection": "stone",
    "description": "+3 к атаке камня, но −1 к прочности своей цепи. Дилемма: сила ценой брони.",
    "icon": "res://icons/fire_strike.png",
    "effects": {
      "self": {
        "attack_boost": 3,
        "element": "fire",
        "emotion": "angry",
        "chain_penalty": -1
      }
    },
    "rarity": "common",
    "cost": 2,
    "_source": "../cards/fire_strike.json"
  },
  {
    "id": "heal",
    "name": "Исцеление",
    "type": "defense",
    "collection": "chain",
    "description": "Восстанавливает 3 прочности своей цепи.",
    "icon": "res://icons/heal.png",
    "effects": {
      "self": {
        "heal": 3,
        "emotion": "happy"
      }
    },
    "rarity": "common",
    "cost": 1,
    "_source": "../cards/heal.json"
  },
  {
    "id": "poison_bite",
    "name": "Отравленный укус",
    "type": "attack",
    "collection": "stone",
    "description": "2 урона цепи противника напротив и отравление (−1 прочности каждый раунд).",
    "icon": "res://icons/poison_bite.png",
    "effects": {
      "self": {
        "element": "poison",
        "emotion": "poison"
      },
      "enemies": {
        "damage": 2,
        "poison": 3
      }
    },
    "rarity": "uncommon",
    "cost": 2,
    "_source": "../cards/poison_bite.json"
  },
  {
    "id": "shockwave",
    "name": "Взрывная волна",
    "type": "attack",
    "collection": "stone",
    "description": "4 урона всем цепям противников, но 1 урон своей цепи.",
    "icon": "res://icons/shockwave.png",
    "effects": {
      "self": {
        "emotion": "angry"
      },
      "aoe": {
        "enemy_chain_damage": 4,
        "self_chain_damage": 1
      }
    },
    "rarity": "rare",
    "cost": 3,
    "_source": "../cards/shockwave.json"
  },
  {
    "id": "cleanse",
    "name": "Очищение",
    "type": "cleanse",
    "collection": "special",
    "description": "Удаляет ловушки врагов в радиусе 2 клеток и снимает статусы.",
    "icon": "res://icons/cleanse.png",
    "effects": {
      "cleanse": {
        "radius": 2,
        "clear_statuses": true
      }
    },
    "rarity": "rare",
    "cost": 2,
    "_source": "../cards/special_collection/cleanse.json"
  },
  {
    "id": "swap_positions",
    "name": "Обмен",
    "type": "team_effect",
    "collection": "special",
    "description": "Меняет позиции вашего камня и ближайшего врага.",
    "icon": "res://icons/swap.png",
    "effects": {
      "swap_positions": true
    },
    "rarity": "epic",
    "cost": 3,
    "_source": "../cards/special_collection/swap_positions.json"
  },
  {
    "id": "team_spirit",
    "name": "Командный дух",
    "type": "team_effect",
    "collection": "special",
    "description": "Все союзники получают +2 к атаке.",
    "icon": "res://icons/team_spirit.png",
    "effects": {
      "self": {
        "attack_boost": 2
      },
      "ally": {
        "attack_boost": 2,
        "emotion": "confident"
      }
    },
    "rarity": "uncommon",
    "cost": 2,
    "_source": "../cards/special_collection/team_spirit.json"
  },
  {
    "id": "trap_mine",
    "name": "Ловушка: Мина",
    "type": "trap",
    "collection": "special",
    "description": "Разместите ловушку: 5 урона цепи при наступлении.",
    "icon": "res://trap_icons/trap_damage.png",
    "effects": {
      "trap": {
        "effect_type": "chain_damage",
        "value": 5
      }
    },
    "rarity": "uncommon",
    "cost": 2,
    "_source": "../cards/special_collection/trap_mine.json"
  },
  {
    "id": "trap_tar",
    "name": "Ловушка: Липкая смола",
    "type": "trap",
    "collection": "special",
    "description": "Замедляет камень противника (−30% скорости).",
    "icon": "res://trap_icons/trap_slow.png",
    "effects": {
      "trap": {
        "effect_type": "slow",
        "value": 3
      }
    },
    "rarity": "uncommon",
    "cost": 1,
    "_source": "../cards/special_collection/trap_tar.json"
  },
  {
    "id": "steel_chain",
    "name": "Стальная цепь",
    "type": "defense",
    "collection": "chain",
    "description": "+5 к максимальной прочности цепи. Надёжный танк, без урона.",
    "icon": "res://icons/steel_chain.png",
    "effects": {
      "self": {
        "durability_boost": 5
      }
    },
    "rarity": "common",
    "cost": 2,
    "_source": "../cards/steel_chain.json"
  },
  {
    "id": "dodge_stance",
    "name": "Уклонение",
    "type": "attack",
    "collection": "stone",
    "description": "+15% шанс уклонения при движении вбок.",
    "icon": "res://icons/dodge.png",
    "effects": {
      "self": {
        "dodge_boost": 15,
        "emotion": "confident"
      }
    },
    "rarity": "uncommon",
    "cost": 1,
    "_source": "../cards/stone_collection/dodge_stance.json"
  },
  {
    "id": "rage",
    "name": "Ярость",
    "type": "attack",
    "collection": "stone",
    "description": "+4 к атаке камня, −2 к защите цепи.",
    "icon": "res://icons/rage.png",
    "effects": {
      "self": {
        "attack_boost": 4,
        "emotion": "angry",
        "chain_penalty": -2
      }
    },
    "rarity": "uncommon",
    "cost": 2,
    "_source": "../cards/stone_collection/rage.json"
  },
  {
    "id": "rockfall",
    "name": "Камнепад",
    "type": "attack",
    "collection": "stone",
    "description": "4 урона всем цепям врагов, −1 к своей защите.",
    "icon": "res://icons/rockfall.png",
    "effects": {
      "self": {
        "element": "stone",
        "chain_penalty": -1
      },
      "aoe": {
        "enemy_chain_damage": 4,
        "self_chain_damage": 0
      }
    },
    "rarity": "rare",
    "cost": 3,
    "_source": "../cards/stone_collection/rockfall.json"
  },
  {
    "id": "stone_skin",
    "name": "Каменная кожа",
    "type": "defense",
    "collection": "chain",
    "description": "+2 к защите цепи, но скорость атаки камня снижена. Медленный, но крепкий.",
    "icon": "res://icons/stone_skin.png",
    "effects": {
      "self": {
        "defense_boost": 2,
        "element": "stone",
        "speed_penalty": -0.4
      }
    },
    "rarity": "common",
    "cost": 1,
    "_source": "../cards/stone_skin.json"
  },
  {
    "id": "tripwire",
    "name": "Растяжка",
    "type": "trap",
    "collection": "special",
    "description": "Ловушка: при атаке по вашей цепи враг получает −1 к атаке до конца раунда (регистрируется в контексте).",
    "icon": "res://icons/tripwire.png",
    "effects": {
      "trap": {
        "on_attacked": {
          "attacker_attack_penalty": 1
        }
      },
      "self": {
        "defense_boost": 1
      }
    },
    "rarity": "uncommon",
    "cost": 1,
    "_source": "../cards/tripwire.json"
  }
];
