// Движок матча: фазы раунда, энергия, выбор карт, ловушки, позиции, разыгровка.
// Чистый TypeScript без DOM и Node API — используется сервером, тестами и (для предпросмотра) клиентом.
import {
  cellCenter,
  cellOfPos,
  chebyshev,
  dist,
  homePos,
  inGrid,
  sameCell,
  tierPosition,
} from './board';
import { BUILTIN_CARDS, isCleanseCard, isTrapCard, parseTrapDef } from './cards';
import {
  applyCard,
  applyTrap,
  destroyChain,
  getAlly,
  resolveReactions,
  teamAlive,
  type Recorder,
} from './effects';
import { nextRandom, shuffle } from './rng';
import {
  BASE_ATTACK,
  BASE_CHAIN_DURABILITY,
  BASE_SPEED,
  CELL,
  ENERGY_PER_ROUND,
  GRID_COLS,
  GRID_ROWS,
  MAX_ROUNDS,
  MIRROR,
  ROUND_HAND_SIZE,
  TIER_INFO,
  type CardDef,
  type Cell,
  type MatchState,
  type Phase,
  type PlayerState,
  type PositionTier,
  type PublicPlayer,
  type PublicState,
  type PublicTrap,
  type Step,
  type StepRecord,
  type TeamId,
  type TrapQueueItem,
  type TrapState,
} from './types';

export const TIER_ATTACK_MULT = 1.25;
export const TIER_INCOMING_MULT = 0.75;
export const TIER_SIDE_DODGE = 0.15;
export const SPEED_BONUS_THRESHOLD = 1.5;
export const SPEED_BONUS_CHANCE = 0.25;

export type ActionResult = { ok: true } | { ok: false; error: string };

function fail(error: string): ActionResult {
  return { ok: false, error };
}

const TIERS: PositionTier[] = ['close', 'mid', 'far', 'side'];

export interface MatchPlayerInput {
  name: string;
  isBot: boolean;
}

export interface CreateMatchOptions {
  players: MatchPlayerInput[];
  seed?: number;
  cards?: CardDef[];
  energy?: number;
  maxRounds?: number;
}

function makePlayer(input: MatchPlayerInput, index: number): PlayerState {
  return {
    index,
    team: index < 2 ? 0 : 1,
    name: input.name,
    isBot: input.isBot,
    alive: true,
    stone: {
      attackPower: BASE_ATTACK,
      attackSpeed: BASE_SPEED,
      element: 'none',
      emotion: 'neutral',
      dodgeChance: 0,
      pos: homePos(index),
    },
    chain: { durability: BASE_CHAIN_DURABILITY, maxDurability: BASE_CHAIN_DURABILITY, defense: 0, intact: true },
    statuses: { poison: 0, stun: 0 },
    positionTier: 'mid',
  };
}

/** Создаёт новый матч и сразу начинает первый раунд (фаза select). */
export function createMatch(opts: CreateMatchOptions): MatchState {
  const players = opts.players.map((p, i) => makePlayer(p, i));
  const pool = opts.cards && opts.cards.length > 0 ? opts.cards.slice() : BUILTIN_CARDS.slice();
  const cardsById: Record<string, CardDef> = {};
  for (const c of pool) cardsById[c.id] = c;
  const seed = (opts.seed ?? (Date.now() ^ Math.floor(Math.random() * 0xffffffff))) >>> 0;
  const state: MatchState = {
    seed,
    rngState: seed,
    round: 0,
    maxRounds: opts.maxRounds ?? MAX_ROUNDS,
    phase: 'select',
    energy: opts.energy ?? ENERGY_PER_ROUND,
    players,
    hands: {},
    picks: {},
    submitted: {},
    traps: [],
    nextTrapId: 1,
    trapQueue: [],
    positions: {},
    positionChosen: {},
    winnerTeam: null,
    pool,
    cardsById,
  };
  startRound(state);
  return state;
}

/** Сбрасывает временные за раунд параметры и раздаёт новые руки. */
export function startRound(state: MatchState): void {
  state.round += 1;
  state.picks = {};
  state.submitted = {};
  state.trapQueue = [];
  state.positions = {};
  state.positionChosen = {};
  state.hands = {};
  state.phase = 'select';

  for (const p of state.players) {
    if (p.alive && p.chain.intact) {
      p.stone.attackPower = BASE_ATTACK;
      p.stone.attackSpeed = BASE_SPEED;
      p.stone.element = 'none';
      p.stone.emotion = 'neutral';
      p.stone.dodgeChance = 0;
      p.stone.pos = homePos(p.index);
      // Защита цепи от карт действует только текущий раунд; прочность и максимум сохраняются.
      p.chain.defense = 0;
      p.positionTier = 'mid';
      state.positions[p.index] = 'mid';
      state.positionChosen[p.index] = false;
    } else {
      p.alive = false;
      p.chain.intact = false;
      p.chain.durability = 0;
    }
  }

  const ids = state.pool.map((c) => c.id);
  for (const p of state.players) {
    if (!p.alive) continue;
    state.hands[p.index] = shuffle(state, ids).slice(0, Math.min(ROUND_HAND_SIZE, ids.length));
  }
}

export function alivePlayers(state: MatchState): PlayerState[] {
  return state.players.filter((p) => p.alive && p.chain.intact);
}

export function allSubmitted(state: MatchState): boolean {
  return alivePlayers(state).every((p) => !!state.submitted[p.index]);
}

export function allPositionsChosen(state: MatchState): boolean {
  return alivePlayers(state).every((p) => !!state.positionChosen[p.index]);
}

// ---------------------------------------------------------------------------
// Выбор карт
// ---------------------------------------------------------------------------

export function selectionCost(state: MatchState, cardIds: readonly string[]): number {
  let total = 0;
  for (const id of cardIds) total += state.cardsById[id]?.cost ?? 0;
  return total;
}

export function submitSelection(state: MatchState, playerIndex: number, cardIds: string[]): ActionResult {
  if (state.phase !== 'select') return fail('Сейчас нельзя выбирать карты');
  const p = state.players[playerIndex];
  if (!p || !p.alive) return fail('Вы вне игры');
  if (state.submitted[playerIndex]) return fail('Выбор уже сделан');
  if (!Array.isArray(cardIds)) return fail('Некорректный выбор карт');
  const hand = state.hands[playerIndex] ?? [];
  if (new Set(cardIds).size !== cardIds.length) return fail('Одну карту нельзя выбрать дважды');
  let cost = 0;
  for (const id of cardIds) {
    if (!hand.includes(id)) return fail('Этой карты нет в руке');
    const card = state.cardsById[id];
    if (!card) return fail('Неизвестная карта');
    cost += card.cost;
  }
  if (cost > state.energy) return fail(`Не хватает энергии: нужно ${cost}, доступно ${state.energy}`);

  state.picks[playerIndex] = cardIds.slice();
  state.submitted[playerIndex] = true;

  if (allSubmitted(state)) {
    buildTrapQueue(state);
    advanceTrapPhase(state);
  }
  return { ok: true };
}

function buildTrapQueue(state: MatchState): void {
  const queue: TrapQueueItem[] = [];
  for (const p of state.players) {
    if (!p.alive) continue;
    for (const id of state.picks[p.index] ?? []) {
      const card = state.cardsById[id];
      if (card && isTrapCard(card)) queue.push({ playerIndex: p.index, cardId: id });
    }
  }
  state.trapQueue = queue;
}

function advanceTrapPhase(state: MatchState): void {
  while (state.trapQueue.length > 0) {
    const head = state.trapQueue[0];
    if (validTrapCells(state, head.playerIndex).length === 0) {
      state.trapQueue.shift();
      continue;
    }
    state.phase = 'trap_place';
    return;
  }
  beginPositionPhase(state);
}

function beginPositionPhase(state: MatchState): void {
  state.phase = 'position';
  state.positions = {};
  state.positionChosen = {};
  for (const p of alivePlayers(state)) {
    state.positions[p.index] = 'mid';
    state.positionChosen[p.index] = false;
    p.positionTier = 'mid';
    p.stone.pos = homePos(p.index);
  }
}

// ---------------------------------------------------------------------------
// Ловушки
// ---------------------------------------------------------------------------

/** Клетки, куда игрок может поставить ловушку: в пределах сетки, без других ловушек и камней рядом. */
export function validTrapCells(state: MatchState, _playerIndex: number): Cell[] {
  const out: Cell[] = [];
  for (let y = 0; y < GRID_ROWS; y++) {
    for (let x = 0; x < GRID_COLS; x++) {
      const cell = { x, y };
      if (state.traps.some((t) => sameCell(t.cell, cell))) continue;
      const center = cellCenter(cell);
      const blockedByStone = state.players.some((p) => p.alive && dist(p.stone.pos, center) < CELL * 0.55);
      if (blockedByStone) continue;
      out.push(cell);
    }
  }
  return out;
}

export function placeTrap(state: MatchState, playerIndex: number, cell: Cell): ActionResult {
  if (state.phase !== 'trap_place') return fail('Сейчас нельзя ставить ловушку');
  const head = state.trapQueue[0];
  if (!head || head.playerIndex !== playerIndex) return fail('Сейчас ставит ловушку другой игрок');
  const card = state.cardsById[head.cardId];
  if (!card) return fail('Неизвестная карта ловушки');
  const target: Cell = { x: Math.floor(Number(cell?.x)), y: Math.floor(Number(cell?.y)) };
  if (!inGrid(target)) return fail('Клетка вне поля');
  if (!validTrapCells(state, playerIndex).some((c) => sameCell(c, target))) {
    return fail('Сюда нельзя поставить ловушку');
  }
  const parsed = parseTrapDef(card.effects.trap);
  const owner = state.players[playerIndex];
  state.traps.push({
    id: `t${state.nextTrapId++}`,
    ownerIndex: playerIndex,
    ownerTeam: owner.team,
    effectType: parsed.effectType,
    value: parsed.value,
    cell: target,
    cardId: card.id,
  });
  state.trapQueue.shift();
  advanceTrapPhase(state);
  return { ok: true };
}

export function skipTrap(state: MatchState, playerIndex: number): ActionResult {
  if (state.phase !== 'trap_place') return fail('Сейчас нет фазы установки ловушек');
  const head = state.trapQueue[0];
  if (!head || head.playerIndex !== playerIndex) return fail('Сейчас ход другого игрока');
  state.trapQueue.shift();
  advanceTrapPhase(state);
  return { ok: true };
}

/** Первая допустимая клетка для автопостановки ловушки по таймауту. */
export function firstValidTrapCell(state: MatchState, playerIndex: number): Cell | null {
  const cells = validTrapCells(state, playerIndex);
  return cells.length > 0 ? cells[0] : null;
}

// ---------------------------------------------------------------------------
// Позиции
// ---------------------------------------------------------------------------

export function choosePosition(state: MatchState, playerIndex: number, tier: PositionTier): ActionResult {
  if (state.phase !== 'position') return fail('Сейчас нельзя выбирать позицию');
  if (!TIERS.includes(tier)) return fail('Неизвестная позиция');
  const p = state.players[playerIndex];
  if (!p || !p.alive) return fail('Вы вне игры');
  if (state.positionChosen[playerIndex]) return fail('Позиция уже выбрана');
  state.positions[playerIndex] = tier;
  state.positionChosen[playerIndex] = true;
  p.positionTier = tier;
  p.stone.pos = tierPosition(playerIndex, tier);
  if (tier === 'side') p.stone.dodgeChance = Math.min(0.5, p.stone.dodgeChance + TIER_SIDE_DODGE);
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Публичное представление
// ---------------------------------------------------------------------------

function clonePicks(picks: Record<number, string[]>): Record<number, string[]> {
  const out: Record<number, string[]> = {};
  for (const [k, v] of Object.entries(picks)) out[Number(k)] = v.slice();
  return out;
}

function toPublicTrap(t: TrapState): PublicTrap {
  return {
    id: t.id,
    ownerIndex: t.ownerIndex,
    ownerTeam: t.ownerTeam,
    effectType: t.effectType,
    value: t.value,
    cell: { x: t.cell.x, y: t.cell.y },
  };
}

/**
 * Снимок публичного состояния. viewerTeam = null — вид «судьи» (все ловушки), иначе ловушки только своей команды.
 */
export function toPublicState(
  state: MatchState,
  viewerTeam: TeamId | null = null,
  forceRevealPicks = false,
): PublicState {
  const revealPicks = forceRevealPicks || state.phase === 'resolving' || state.phase === 'match_over';
  const players: PublicPlayer[] = state.players.map((p) => ({
    index: p.index,
    team: p.team,
    name: p.name,
    isBot: p.isBot,
    alive: p.alive,
    connected: true,
    stone: {
      attackPower: p.stone.attackPower,
      attackSpeed: p.stone.attackSpeed,
      element: p.stone.element,
      emotion: p.stone.emotion,
      dodgeChance: p.stone.dodgeChance,
      pos: { x: p.stone.pos.x, y: p.stone.pos.y },
    },
    chain: { ...p.chain },
    statuses: { ...p.statuses },
    positionTier: p.positionTier,
  }));
  const traps = state.traps.filter((t) => viewerTeam === null || t.ownerTeam === viewerTeam).map(toPublicTrap);
  const head = state.trapQueue[0];
  const activeTrap =
    state.phase === 'trap_place' && head
      ? {
          playerIndex: head.playerIndex,
          cardId: head.cardId,
          remaining: state.trapQueue.filter((q) => q.playerIndex === head.playerIndex).length,
        }
      : null;
  const submitted: Record<number, boolean> = {};
  const positionChosen: Record<number, boolean> = {};
  for (const p of state.players) {
    submitted[p.index] = !!state.submitted[p.index];
    positionChosen[p.index] = !!state.positionChosen[p.index];
  }
  return {
    round: state.round,
    maxRounds: state.maxRounds,
    phase: state.phase,
    energyPerRound: state.energy,
    players,
    traps,
    activeTrap,
    picks: revealPicks ? clonePicks(state.picks) : null,
    submitted,
    positionChosen,
    winnerTeam: state.winnerTeam,
  };
}

/** Убирает из снимков разыгровки ловушки вражеской команды. */
export function personalizeSteps(steps: readonly StepRecord[], viewerTeam: TeamId): StepRecord[] {
  return steps.map((rec) => ({
    step: rec.step,
    snapshot: {
      ...rec.snapshot,
      traps: rec.snapshot.traps
        .filter((t) => t.ownerTeam === viewerTeam)
        .map((t) => ({ ...t, cell: { x: t.cell.x, y: t.cell.y } })),
    },
  }));
}

export function phaseDurationHint(phase: Phase): string {
  switch (phase) {
    case 'select':
      return 'Выберите карты в пределах энергии';
    case 'trap_place':
      return 'Установите ловушку на поле';
    case 'position':
      return 'Выберите позицию камня';
    case 'resolving':
      return 'Разыгровка раунда';
    case 'match_over':
      return 'Матч завершён';
    default:
      return '';
  }
}

export function tierName(tier: PositionTier): string {
  return TIER_INFO[tier].name;
}

// ---------------------------------------------------------------------------
// Разыгровка раунда
// ---------------------------------------------------------------------------

/** Кого атакует камень: зеркального противника, а если тот выбыл — оставшегося врага. */
export function attackTargetIndex(state: MatchState, attackerIndex: number): number | null {
  const attacker = state.players[attackerIndex];
  if (!attacker) return null;
  const mirror = state.players[MIRROR[attackerIndex]];
  if (mirror && mirror.alive && mirror.chain.intact) return mirror.index;
  const other = state.players.find(
    (p) => p.team !== attacker.team && p.index !== mirror?.index && p.alive && p.chain.intact,
  );
  return other ? other.index : null;
}

interface OrderEntry {
  playerIndex: number;
  card: CardDef;
  priority: number;
  seq: number;
}

/**
 * Разыгрывает раунд: карты → реакции стихий → ловушки и атаки → яд → итог.
 * Мутирует state. Если матч продолжается — state.phase становится 'select' (новый раунд уже раздан);
 * если матч окончен — state.phase === 'match_over'.
 */
export function resolveRound(state: MatchState): StepRecord[] {
  if (state.phase !== 'position') {
    throw new Error(`resolveRound вызван в фазе ${state.phase}`);
  }
  // Страховка: кто не выбрал позицию — считаем «центр».
  for (const p of alivePlayers(state)) {
    if (!state.positionChosen[p.index]) {
      state.positions[p.index] = 'mid';
      state.positionChosen[p.index] = true;
      p.positionTier = 'mid';
      p.stone.pos = homePos(p.index);
    }
  }

  const steps: StepRecord[] = [];
  const rec: Recorder = {
    push(step: Step) {
      steps.push({ step, snapshot: toPublicState(state) });
    },
  };

  state.phase = 'resolving';

  // 1. Раскрытие выбора карт
  const summary = alivePlayers(state)
    .map((p) => {
      const ids = state.picks[p.index] ?? [];
      const names = ids.map((id) => state.cardsById[id]?.name ?? id);
      return `${p.name}: ${names.length > 0 ? names.join(', ') : 'пас'}`;
    })
    .join(' · ');
  rec.push({ kind: 'cards_revealed', text: `🃏 Карты раскрыты — ${summary}` });

  // 2. Применение карт: team_effect → cleanse → attack/defense; внутри приоритета — по индексу игрока
  const order: OrderEntry[] = [];
  let seq = 0;
  for (const p of state.players) {
    if (!p.alive) continue;
    for (const id of state.picks[p.index] ?? []) {
      const card = state.cardsById[id];
      if (!card || isTrapCard(card)) continue;
      const priority = card.type === 'team_effect' ? 0 : isCleanseCard(card) ? 1 : 2;
      order.push({ playerIndex: p.index, card, priority, seq: seq++ });
    }
  }
  order.sort((a, b) => a.priority - b.priority || a.playerIndex - b.playerIndex || a.seq - b.seq);

  for (const entry of order) {
    const actor = state.players[entry.playerIndex];
    rec.push({
      kind: 'card',
      player: entry.playerIndex,
      cardId: entry.card.id,
      cardName: entry.card.name,
      details: [],
      text: `${actor?.name ?? 'Игрок'} играет «${entry.card.name}»`,
    });
    const idx = steps.length - 1;
    const details = applyCard(state, entry.playerIndex, entry.card, rec);
    const step = steps[idx].step;
    if (step.kind === 'card') step.details = details;
    steps[idx].snapshot = toPublicState(state);
  }

  // 3. Реакции стихий
  resolveReactions(state, rec);

  // 4. Ловушки и атаки
  for (let i = 0; i < state.players.length; i++) {
    const attacker = state.players[i];
    if (!attacker.alive || !attacker.chain.intact) continue;

    if (attacker.statuses.stun > 0) {
      attacker.statuses.stun -= 1;
      rec.push({ kind: 'stunned', player: i, text: `💫 ${attacker.name} оглушён и пропускает атаку.` });
      continue;
    }

    // Ловушки вражеской команды в клетке камня или соседней клетке
    const attackerCell = cellOfPos(attacker.stone.pos);
    const nearTraps = state.traps.filter(
      (t) => t.ownerTeam !== attacker.team && chebyshev(t.cell, attackerCell) <= 1,
    );
    for (const trap of nearTraps) {
      if (!attacker.alive) break;
      state.traps = state.traps.filter((t) => t.id !== trap.id);
      const buffered: Step[] = [];
      const bufRec: Recorder = { push: (s) => buffered.push(s) };
      const { details, headline } = applyTrap(state, trap, i, bufRec);
      rec.push({
        kind: 'trap_triggered',
        trapId: trap.id,
        ownerIndex: trap.ownerIndex,
        player: i,
        cell: { x: trap.cell.x, y: trap.cell.y },
        effectType: trap.effectType,
        details,
        text: `🪤 ${attacker.name} подрывается на ловушке (${headline})!`,
      });
      for (const s of buffered) rec.push(s);
    }
    if (!attacker.alive || !attacker.chain.intact) continue;

    // Атака
    const targetIndex = attackTargetIndex(state, i);
    if (targetIndex === null) continue;
    const defender = state.players[targetIndex];
    if (!defender.chain.intact) continue;

    // Уклонение защищающегося (позиция «сбоку», карты)
    if (defender.stone.dodgeChance > 0 && nextRandom(state) < defender.stone.dodgeChance) {
      rec.push({
        kind: 'attack',
        attacker: i,
        target: targetIndex,
        dodged: true,
        raw: 0,
        blocked: 0,
        damage: 0,
        text: `💨 ${defender.name} уклоняется от атаки ${attacker.name}!`,
      });
      continue;
    }

    const atkMult = attacker.positionTier === 'close' ? TIER_ATTACK_MULT : 1;
    const incomingMult = defender.positionTier === 'far' ? TIER_INCOMING_MULT : 1;
    const raw = Math.floor(attacker.stone.attackPower * atkMult);
    const incoming = Math.round(raw * incomingMult);
    const blocked = Math.min(incoming, defender.chain.defense);
    let mitigated = Math.max(0, incoming - defender.chain.defense);
    let speedBonus = false;
    if (attacker.stone.attackSpeed >= SPEED_BONUS_THRESHOLD && nextRandom(state) < SPEED_BONUS_CHANCE) {
      mitigated += 1;
      speedBonus = true;
    }

    const before = defender.chain.durability;
    defender.chain.durability = Math.max(0, before - mitigated);
    const dealt = before - defender.chain.durability;

    if (dealt > 0) {
      defender.stone.emotion = 'scared';
      attacker.stone.emotion = 'angry';
    }

    const formulaParts: string[] = [`атака ${attacker.stone.attackPower}${atkMult > 1 ? ' ×1.25' : ''}`];
    if (incomingMult < 1) formulaParts.push('дальняя позиция ×0.75');
    if (defender.chain.defense > 0) formulaParts.push(`защита цепи ${defender.chain.defense}`);
    if (speedBonus) formulaParts.push('+1 за скорость');
    const text =
      dealt > 0
        ? `⚔️ ${attacker.name} бьёт по цепи ${defender.name}: ${dealt} урона (${formulaParts.join(', ')})`
        : `🛡️ ${attacker.name} атакует цепь ${defender.name}, но урон погашен (${formulaParts.join(', ')})`;

    rec.push({
      kind: 'attack',
      attacker: i,
      target: targetIndex,
      dodged: false,
      raw: incoming,
      blocked,
      damage: dealt,
      text,
    });

    if (defender.chain.durability <= 0) {
      destroyChain(defender, rec, []);
    }
  }

  // 5. Отравление в конце раунда
  for (const p of state.players) {
    if (!p.alive || p.statuses.poison <= 0) continue;
    p.statuses.poison -= 1;
    if (!p.chain.intact) continue;
    const before = p.chain.durability;
    p.chain.durability = Math.max(0, before - 1);
    rec.push({
      kind: 'status_tick',
      player: p.index,
      status: 'poison',
      damage: before - p.chain.durability,
      text: `☠ Яд: ${p.name} теряет 1 прочности цепи (${before} → ${p.chain.durability}), осталось отравлений: ${p.statuses.poison}`,
    });
    if (p.chain.durability <= 0) destroyChain(p, rec, []);
  }

  // 6. Итог раунда
  const team0 = teamAlive(state, 0);
  const team1 = teamAlive(state, 1);
  const endMatch = (winner: TeamId | null, text: string) => {
    state.winnerTeam = winner;
    state.phase = 'match_over';
    rec.push({ kind: 'match_over', winnerTeam: winner, text });
  };

  if (team0 && team1) {
    if (state.round >= state.maxRounds) {
      // Лимит раундов: побеждает команда с большей суммой оставшейся прочности цепей.
      const chainScore = (team: TeamId) =>
        state.players
          .filter((p) => p.team === team && p.alive && p.chain.intact)
          .reduce((sum, p) => sum + p.chain.durability, 0);
      const s0 = chainScore(0);
      const s1 = chainScore(1);
      const winner: TeamId | null = s0 > s1 ? 0 : s1 > s0 ? 1 : null;
      endMatch(
        winner,
        winner === null
          ? `⏳ Лимит раундов (${state.maxRounds}) — ничья (${s0} : ${s1}).`
          : `⏳ Лимит раундов (${state.maxRounds}): победа команды ${winner + 1} по прочности цепей (${s0} : ${s1})!`,
      );
    } else {
      rec.push({ kind: 'next_round', round: state.round + 1, text: `Раунд ${state.round} завершён.` });
      startRound(state);
    }
  } else {
    const winner: TeamId | null = team0 && !team1 ? 0 : team1 && !team0 ? 1 : null;
    endMatch(winner, winner === null ? 'Ничья! Обе команды лишились цепей.' : `🏆 Победа команды ${winner + 1}!`);
  }

  return steps;
}

export { getAlly, teamAlive };
