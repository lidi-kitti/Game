// Реакции стихий: срабатывают, когда у союзников в команде складывается пара стихий.
import type { ElementType } from './types';

export type ReactionKind = 'steam' | 'lava' | 'ice';

export interface ReactionInfo {
  name: string;
  icon: string;
  desc: string;
  /** Краткая подсказка о паре стихий. */
  pair: string;
}

export const REACTION_INFO: Record<ReactionKind, ReactionInfo> = {
  steam: {
    name: 'Пар',
    icon: '💨',
    desc: '2 урона всем вражеским цепям',
    pair: 'Огонь + Вода',
  },
  lava: {
    name: 'Лава',
    icon: '🌋',
    desc: '+2 к атаке обоим камням команды',
    pair: 'Огонь + Камень',
  },
  ice: {
    name: 'Ледяная броня',
    icon: '🧊',
    desc: '+2 к защите обеим цепям команды',
    pair: 'Вода + Камень',
  },
};

export const STEAM_DAMAGE = 2;
export const LAVA_ATTACK_BONUS = 2;
export const ICE_DEFENSE_BONUS = 2;

/** Вода и лёд считаются одной стихией «вода» для реакций. */
function normalizeForReaction(el: ElementType): 'fire' | 'water' | 'stone' | null {
  if (el === 'fire') return 'fire';
  if (el === 'water' || el === 'ice') return 'water';
  if (el === 'stone') return 'stone';
  return null;
}

/** Определяет реакцию команды по стихиям её живых камней. */
export function detectReaction(elements: readonly ElementType[]): ReactionKind | null {
  const set = new Set(elements.map(normalizeForReaction).filter((e): e is 'fire' | 'water' | 'stone' => e !== null));
  if (set.has('fire') && set.has('water')) return 'steam';
  if (set.has('fire') && set.has('stone')) return 'lava';
  if (set.has('water') && set.has('stone')) return 'ice';
  return null;
}
