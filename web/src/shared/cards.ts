// Схема карт: нормализация, валидация, разбор ловушек, справочники.
// Формат совместим с Godot-версией (cards/**.json).
import {
  COLLECTION_INFO,
  ELEMENT_INFO,
  RARITY_INFO,
  TYPE_INFO,
  type CardDef,
  type CardEffects,
  type CardType,
  type Collection,
  type Rarity,
  type TrapDef,
  type TrapEffectType,
} from './types';
import { RAW_BUILTIN_CARDS } from './cards.generated';

const CARD_TYPES: CardType[] = ['attack', 'defense', 'team_effect', 'trap', 'cleanse'];
const COLLECTIONS: Collection[] = ['stone', 'chain', 'special'];
const RARITIES: Rarity[] = ['common', 'uncommon', 'rare', 'epic'];
const NON_NEGATIVE_KEYS = ['attack_boost', 'damage', 'heal', 'durability_boost', 'defense_boost'];
const ID_RE = /^[a-z0-9_]+$/;

export const MAX_CUSTOM_CARDS = 40;
export const MAX_CARD_COST = 6;

export interface ValidationResult {
  card: CardDef | null;
  errors: string[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function collectNumberErrors(node: Record<string, unknown>, errors: string[], prefix: string): void {
  for (const [key, value] of Object.entries(node)) {
    const path = `${prefix}.${key}`;
    if (isRecord(value)) {
      collectNumberErrors(value, errors, path);
    } else if (typeof value === 'number') {
      if (!Number.isFinite(value)) {
        errors.push(`${path}: должно быть числом`);
      } else if (NON_NEGATIVE_KEYS.includes(key) && value < 0) {
        errors.push(`${path} не может быть отрицательным (используйте penalty-поля)`);
      }
    }
  }
}

export function normalizeCard(raw: unknown): ValidationResult {
  const errors: string[] = [];
  if (!isRecord(raw)) return { card: null, errors: ['карта должна быть объектом JSON'] };

  const id = String(raw.id ?? '').trim();
  const name = String(raw.name ?? '').trim();
  const typeRaw = String(raw.type ?? 'attack').toLowerCase();
  const type: CardType = (CARD_TYPES as string[]).includes(typeRaw) ? (typeRaw as CardType) : 'attack';
  const collectionDefault: Collection = type === 'attack' ? 'stone' : type === 'defense' ? 'chain' : 'special';
  const collectionRaw = String(raw.collection ?? collectionDefault).toLowerCase();
  const collection: Collection = (COLLECTIONS as string[]).includes(collectionRaw)
    ? (collectionRaw as Collection)
    : collectionDefault;
  const rarityRaw = String(raw.rarity ?? 'common').toLowerCase();
  const rarity: Rarity = (RARITIES as string[]).includes(rarityRaw) ? (rarityRaw as Rarity) : 'common';
  const costNum = Number(raw.cost ?? 0);
  const costRawValid = Number.isFinite(costNum);
  const cost = costRawValid ? Math.max(0, Math.floor(costNum)) : 0;
  const effects: CardEffects = isRecord(raw.effects) ? (raw.effects as CardEffects) : {};

  if (!id) errors.push('id не может быть пустым');
  else if (!ID_RE.test(id)) errors.push('id должен быть в формате snake_case (a-z, 0-9, _)');
  if (id.length > 48) errors.push('id слишком длинный (максимум 48 символов)');
  if (!name) errors.push('name не может быть пустым');
  if (name.length > 40) errors.push('name слишком длинное (максимум 40 символов)');
  if (costRawValid && costNum < 0) errors.push('cost не может быть отрицательным');
  if (cost > MAX_CARD_COST) errors.push(`cost не может быть больше ${MAX_CARD_COST}`);
  if (!isRecord(raw.effects)) errors.push('effects должен быть объектом');
  collectNumberErrors(effects as Record<string, unknown>, errors, 'effects');

  if (errors.length > 0) return { card: null, errors };

  const card: CardDef = {
    id,
    name,
    type,
    collection,
    description: String(raw.description ?? '').slice(0, 400),
    icon: String(raw.icon ?? ''),
    effects,
    rarity,
    cost,
  };
  return { card, errors: [] };
}

/** Встроенные карты из ../cards (сгенерированы scripts/gen-cards.mjs). */
export const BUILTIN_CARDS: CardDef[] = RAW_BUILTIN_CARDS.map((raw) => normalizeCard(raw).card).filter(
  (c): c is CardDef => c !== null,
);

export const BUILTIN_CARDS_BY_ID: Record<string, CardDef> = Object.fromEntries(
  BUILTIN_CARDS.map((c) => [c.id, c]),
);

export function isTrapCard(card: CardDef): boolean {
  return card.type === 'trap' || !!card.effects.trap;
}

export function isCleanseCard(card: CardDef): boolean {
  return card.type === 'cleanse' || !!card.effects.cleanse;
}

export interface ParsedTrap {
  effectType: TrapEffectType;
  value: number;
}

const KNOWN_TRAP_TYPES: TrapEffectType[] = [
  'chain_damage',
  'damage',
  'attack_reduce',
  'slow',
  'poison',
  'stun',
  'tripwire',
];

/** Разбор блока effects.trap карты в конкретный эффект ловушки. */
export function parseTrapDef(def: TrapDef | undefined): ParsedTrap {
  if (!def || !isRecord(def)) return { effectType: 'damage', value: 2 };
  if (isRecord(def.on_attacked)) {
    const penalty = Number(def.on_attacked.attacker_attack_penalty ?? 1);
    return { effectType: 'tripwire', value: Math.max(1, Math.abs(Math.floor(penalty)) || 1) };
  }
  const rawType = String(def.effect_type ?? def.type ?? 'damage');
  const effectType = (KNOWN_TRAP_TYPES as string[]).includes(rawType) ? (rawType as TrapEffectType) : 'damage';
  const rawValue = Number(def.value ?? def.damage ?? 2);
  const value = Number.isFinite(rawValue) ? Math.max(1, Math.abs(Math.floor(rawValue))) : 2;
  return { effectType, value };
}

export function parseTrapCard(card: CardDef): ParsedTrap {
  return parseTrapDef(card.effects.trap);
}

export const TRAP_LABELS: Record<TrapEffectType, string> = {
  chain_damage: 'Мина',
  damage: 'Шипы',
  attack_reduce: 'Ослабление',
  slow: 'Смола',
  poison: 'Яд',
  stun: 'Оглушение',
  tripwire: 'Растяжка',
};

export const TRAP_ICONS: Record<TrapEffectType, string> = {
  chain_damage: '💥',
  damage: '🪤',
  attack_reduce: '⬇️',
  slow: '🕸️',
  poison: '☠️',
  stun: '💫',
  tripwire: '🪤',
};

export function trapLabel(effectType: TrapEffectType, value: number): string {
  const base = TRAP_LABELS[effectType] ?? 'Ловушка';
  switch (effectType) {
    case 'chain_damage':
      return `${base}: ${value} урона цепи`;
    case 'attack_reduce':
    case 'tripwire':
      return `${base}: −${value} к атаке`;
    case 'slow':
      return `${base}: −${Math.round(value * 10)}% скорости`;
    case 'poison':
      return `${base}: отравление ×${value}`;
    case 'stun':
      return `${base}: пропуск атаки`;
    default:
      return `${base}: ${value}`;
  }
}

/** Описание карты для интерфейса: из JSON, либо сгенерированное из эффектов. */
export function cardDescription(card: CardDef): string {
  if (card.description && card.description.trim()) return card.description.trim();
  return generateDescription(card);
}

const ELEMENT_NAMES = ELEMENT_INFO;

export function generateDescription(card: CardDef): string {
  const parts: string[] = [];
  const fx = card.effects;
  const blockText = (b: Record<string, unknown>, who: string): string[] => {
    const out: string[] = [];
    const n = (k: string) => (typeof b[k] === 'number' ? (b[k] as number) : 0);
    if (n('attack_boost')) out.push(`${who}+${n('attack_boost')} к атаке`);
    if (n('attack_penalty')) out.push(`${who}−${Math.abs(n('attack_penalty'))} к атаке`);
    if (n('defense_boost')) out.push(`${who}+${n('defense_boost')} к защите цепи`);
    if (n('durability_boost')) out.push(`${who}+${n('durability_boost')} к прочности цепи`);
    if (n('heal')) out.push(`${who}лечит ${n('heal')} прочности цепи`);
    if (n('damage')) out.push(`${who}${n('damage')} урона цепи`);
    if (b.chain_penalty || b.health_penalty) {
      out.push(`${who}−${Math.abs(Number(b.chain_penalty ?? b.health_penalty ?? 0))} к прочности цепи`);
    }
    if (n('poison')) out.push(`${who}отравление на ${n('poison')} раундов`);
    if (n('dodge_boost')) out.push(`${who}+${n('dodge_boost')}% к уклонению`);
    if (typeof b.element === 'string' && b.element !== 'none') {
      out.push(`${who}стихия «${ELEMENT_NAMES[b.element as keyof typeof ELEMENT_NAMES]?.name ?? b.element}»`);
    }
    return out;
  };
  if (fx.self) parts.push(...blockText(fx.self as Record<string, unknown>, 'Себе: '));
  if (fx.ally) parts.push(...blockText(fx.ally as Record<string, unknown>, 'Союзнику: '));
  if (fx.enemies) parts.push(...blockText(fx.enemies as Record<string, unknown>, 'Врагам: '));
  if (fx.aoe) {
    const e = Number(fx.aoe.enemy_chain_damage ?? 0);
    const s = Number(fx.aoe.self_chain_damage ?? 0);
    if (e) parts.push(`Всем врагам: ${e} урона цепям`);
    if (s) parts.push(`Себе: ${s} урона своей цепи`);
  }
  if (fx.transfer_defense) parts.push(`Передаёт ${fx.transfer_defense.amount} прочности цепи союзнику`);
  if (fx.swap_positions) parts.push('Меняет позицию с ближайшим врагом');
  if (fx.cleanse) parts.push(`Снимает ловушки врагов в радиусе ${fx.cleanse.radius ?? 2} клеток и свои статусы`);
  if (fx.trap || card.type === 'trap') {
    const t = parseTrapDef(fx.trap);
    parts.push(`Ловушка (${trapLabel(t.effectType, t.value)}), ставится на поле до позиционирования`);
  }
  return parts.join('. ') + (parts.length ? '.' : '');
}

export function cardMeta(card: CardDef): { typeName: string; typeColor: string; collectionName: string; rarityName: string; rarityColor: string } {
  const t = TYPE_INFO[card.type] ?? TYPE_INFO.attack;
  const r = RARITY_INFO[card.rarity] ?? RARITY_INFO.common;
  return {
    typeName: t.name,
    typeColor: t.color,
    collectionName: COLLECTION_INFO[card.collection] ?? 'Спец.',
    rarityName: r.name,
    rarityColor: r.color,
  };
}
