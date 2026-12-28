// Простой бот: выбирает карты по эвристике, позицию и клетку для ловушки.
import { cellOfPos, chebyshev } from './board';
import { parseTrapDef } from './cards';
import { validTrapCells } from './engine';
import { getAlly } from './effects';
import { nextRandom } from './rng';
import type { CardDef, Cell, MatchState, PlayerState, PositionTier, TargetBlock } from './types';

function n(block: TargetBlock, key: string): number {
  const v = block[key];
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

function scoreBlock(block: TargetBlock, target: PlayerState, allyOfBot: boolean): number {
  let s = 0;
  s += n(block, 'attack_boost') * 1.25;
  s -= Math.abs(n(block, 'attack_penalty')) * 1.1;
  s += n(block, 'defense_boost') * 1.5;
  s += n(block, 'durability_boost') * 1.15;
  const missing = Math.max(0, target.chain.maxDurability - target.chain.durability);
  s += Math.min(n(block, 'heal'), missing) * 1.2;
  s += n(block, 'dodge_boost') * 0.04;
  s += n(block, 'poison') * 0.8;
  s += n(block, 'damage') * 1.15;
  const penaltyRaw = block.chain_penalty !== undefined ? block.chain_penalty : block.health_penalty;
  const penalty = typeof penaltyRaw === 'number' ? Math.abs(penaltyRaw) : 0;
  if (penalty > 0) {
    if (allyOfBot && penalty >= target.chain.durability) s -= 50; // не убиваем свою цепь
    else s -= penalty * 1.25;
  }
  if (typeof block.element === 'string' && block.element !== 'none') s += 0.15;
  return s;
}

export function scoreCard(card: CardDef, state: MatchState, actorIndex: number): number {
  const actor = state.players[actorIndex];
  if (!actor) return 0;
  const ally = getAlly(state, actor);
  const enemies = state.players.filter((p) => p.team !== actor.team && p.alive && p.chain.intact);
  const fx = card.effects ?? {};
  let score = 0;

  if (card.type === 'trap' || fx.trap) {
    const t = parseTrapDef(fx.trap);
    score += t.effectType === 'chain_damage' ? 1.4 + t.value * 0.25 : 1.25;
  }
  if (fx.cleanse) {
    const c = cellOfPos(actor.stone.pos);
    const radius = fx.cleanse.radius ?? 2;
    const close = state.traps.filter((t) => t.ownerTeam !== actor.team && chebyshev(t.cell, c) <= radius).length;
    score += close * 1.6 + (actor.statuses.poison > 0 ? 1 : 0);
  }
  if (fx.self) score += scoreBlock(fx.self, actor, true);
  if (fx.ally && ally && ally.alive) score += scoreBlock(fx.ally, ally, true);
  if (fx.enemies) {
    for (const e of enemies) score += scoreBlock(fx.enemies, e, false);
  }
  if (fx.aoe) {
    const e = Number(fx.aoe.enemy_chain_damage ?? 0);
    const selfDmg = Number(fx.aoe.self_chain_damage ?? 0);
    score += e * enemies.length * 1.1;
    if (selfDmg > 0) score -= selfDmg >= actor.chain.durability ? 50 : selfDmg * 1.3;
  }
  if (fx.transfer_defense && ally && ally.alive && ally.chain.intact) {
    const amount = fx.transfer_defense.amount ?? 0;
    const missing = Math.max(0, ally.chain.maxDurability - ally.chain.durability);
    const effective = Math.min(amount, missing, Math.max(0, actor.chain.durability - 2));
    score += effective * 0.85;
  }
  if (fx.swap_positions) score += 0.2;
  return score;
}

/** Выбирает набор карт в пределах энергии (перебор подмножеств руки). */
export function aiChooseCards(state: MatchState, playerIndex: number): string[] {
  const hand = state.hands[playerIndex] ?? [];
  const nHand = hand.length;
  if (nHand === 0) return [];
  let bestMask = 0;
  let bestScore = 0.05; // небольшой порог, чтобы бот не «пасил» без причины
  for (let mask = 1; mask < 1 << nHand; mask++) {
    let cost = 0;
    let score = 0;
    let count = 0;
    for (let i = 0; i < nHand; i++) {
      if (!(mask & (1 << i))) continue;
      const card = state.cardsById[hand[i]];
      if (!card) continue;
      cost += card.cost;
      score += scoreCard(card, state, playerIndex);
      count += 1;
    }
    if (count === 0 || cost > state.energy) continue;
    if (score > bestScore) {
      bestScore = score;
      bestMask = mask;
    }
  }
  if (bestMask === 0) {
    const affordable = hand
      .map((id) => state.cardsById[id])
      .filter((c): c is CardDef => !!c && c.cost <= state.energy)
      .sort((a, b) => a.cost - b.cost);
    return affordable.length > 0 ? [affordable[0].id] : [];
  }
  return hand.filter((_, i) => bestMask & (1 << i));
}

export function aiChoosePosition(state: MatchState, playerIndex: number): PositionTier {
  const p = state.players[playerIndex];
  if (!p) return 'mid';
  const enemies = state.players.filter((e) => e.team !== p.team && e.alive && e.chain.intact);
  const weakestEnemy = enemies.length > 0 ? Math.min(...enemies.map((e) => e.chain.durability)) : 99;
  if (weakestEnemy <= 5) return 'close';
  if (p.chain.durability <= 4) return 'far';
  return nextRandom(state) < 0.5 ? 'side' : 'mid';
}

export function aiChooseTrapCell(state: MatchState, playerIndex: number): Cell | null {
  const cells = validTrapCells(state, playerIndex);
  if (cells.length === 0) return null;
  const me = state.players[playerIndex];
  const enemyCells = state.players
    .filter((p) => p.team !== me.team && p.alive)
    .map((p) => cellOfPos(p.stone.pos));
  const good = cells.filter((c) => enemyCells.some((ec) => chebyshev(c, ec) <= 1));
  const pool = good.length > 0 ? good : cells;
  return pool[Math.floor(nextRandom(state) * pool.length)];
}
