import { tierPosition } from '../src/shared/board';
import { BUILTIN_CARDS } from '../src/shared/cards';
import { createMatch, TIER_SIDE_DODGE, resolveRound } from '../src/shared/engine';
import type { CardDef, MatchState, PositionTier, Step, StepRecord } from '../src/shared/types';

export const NAMES = ['Алекс', 'Борис', 'Вика', 'Глеб'];

export function newState(seed = 42, extraCards: CardDef[] = [], energy?: number): MatchState {
  return createMatch({
    players: NAMES.map((name) => ({ name, isBot: false })),
    seed,
    energy,
    cards: extraCards.length > 0 ? [...BUILTIN_CARDS, ...extraCards] : undefined,
  });
}

/** Принудительно задаёт выбор карт и позиции и сразу запускает разыгровку (минуя фазы выбора/ловушек). */
export function forcePicks(
  state: MatchState,
  picks: Record<number, string[]>,
  positions: Partial<Record<number, PositionTier>> = {},
): StepRecord[] {
  state.picks = {};
  for (const [k, v] of Object.entries(picks)) state.picks[Number(k)] = v.slice();
  state.phase = 'position';
  for (const p of state.players) {
    if (!p.alive) continue;
    const tier = positions[p.index] ?? 'mid';
    state.submitted[p.index] = true;
    state.positionChosen[p.index] = true;
    state.positions[p.index] = tier;
    p.positionTier = tier;
    p.stone.pos = tierPosition(p.index, tier);
    if (tier === 'side') p.stone.dodgeChance += TIER_SIDE_DODGE;
  }
  return resolveRound(state);
}

export function stepsOf<K extends Step['kind']>(steps: StepRecord[], kind: K): Extract<Step, { kind: K }>[] {
  return steps.filter((r) => r.step.kind === kind).map((r) => r.step as Extract<Step, { kind: K }>);
}

export function logText(steps: StepRecord[]): string {
  return steps.map((r) => r.step.text).join('\n');
}

/** Текст шагов вместе с подробностями эффектов (card.details, reaction.details, trap_triggered.details). */
export function detailsText(steps: StepRecord[]): string {
  const lines: string[] = [];
  for (const r of steps) {
    const s = r.step;
    lines.push(s.text);
    if (s.kind === 'card' || s.kind === 'reaction' || s.kind === 'trap_triggered') lines.push(...s.details);
  }
  return lines.join('\n');
}

export function makeCard(partial: Partial<CardDef> & { id: string }): CardDef {
  return {
    name: partial.id,
    type: 'team_effect',
    collection: 'special',
    description: '',
    icon: '',
    effects: {},
    rarity: 'common',
    cost: 1,
    ...partial,
  };
}
