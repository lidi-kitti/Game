// Применение эффектов карт, ловушек и реакций стихий (порт card_system.gd + новые правила).
import { cellOfPos, chebyshev, dist } from './board';
import { isCleanseCard, trapLabel } from './cards';
import {
  detectReaction,
  ICE_DEFENSE_BONUS,
  LAVA_ATTACK_BONUS,
  REACTION_INFO,
  STEAM_DAMAGE,
  type ReactionKind,
} from './elements';
import {
  ELEMENT_INFO,
  type CardDef,
  type ElementType,
  type Emotion,
  type MatchState,
  type PlayerState,
  type PublicPlayer,
  type PublicTrap,
  type Step,
  type TargetBlock,
  type TeamId,
  type TrapState,
} from './types';

export interface Recorder {
  push(step: Step): void;
}

function num(block: TargetBlock, key: string): number {
  const v = block[key];
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

export function getAlly(state: MatchState, actor: PlayerState): PlayerState | null {
  return state.players.find((p) => p.index !== actor.index && p.team === actor.team) ?? null;
}

export function getEnemies(state: MatchState, actor: PlayerState): PlayerState[] {
  return state.players.filter((p) => p.team !== actor.team);
}

export function teamAlive(state: MatchState, team: TeamId): boolean {
  return state.players.some((p) => p.team === team && p.alive && p.chain.intact);
}

/** Наносит урон цепи. Возвращает true, если цепь разрушена. */
export function damageChain(
  state: MatchState,
  playerIndex: number,
  amount: number,
  rec: Recorder,
  details: string[],
): boolean {
  const p = state.players[playerIndex];
  if (!p || !p.chain.intact || amount <= 0) return false;
  const before = p.chain.durability;
  p.chain.durability = Math.max(0, before - amount);
  details.push(`Цепь ${p.name}: ${before} → ${p.chain.durability}`);
  if (p.chain.durability <= 0) {
    destroyChain(p, rec, details);
    return true;
  }
  return false;
}

export function destroyChain(p: PlayerState, rec: Recorder, details: string[]): void {
  if (!p.chain.intact) return;
  p.chain.intact = false;
  p.chain.durability = 0;
  p.alive = false;
  details.push(`${p.name} выбывает из боя`);
  rec.push({
    kind: 'chain_destroyed',
    player: p.index,
    text: `💔 Цепь ${p.name} разрушена! ${p.name} выбывает из боя.`,
  });
}

const ELEMENT_EMOTION: Partial<Record<ElementType, Emotion>> = {
  fire: 'burning',
  water: 'frozen',
  ice: 'frozen',
  stone: 'stone',
  poison: 'poison',
};

function applyElement(p: PlayerState, el: ElementType): void {
  p.stone.element = el;
  const emo = ELEMENT_EMOTION[el];
  if (emo) p.stone.emotion = emo;
}

/** Применяет блок эффектов (self / ally / enemies) к одной цели. */
function applyBlock(
  state: MatchState,
  block: TargetBlock,
  target: PlayerState,
  actor: PlayerState,
  rec: Recorder,
  details: string[],
): void {
  const name = target.name;
  const st = target.stone;
  const ch = target.chain;

  // --- Камень ---
  const atkBoost = num(block, 'attack_boost');
  if (atkBoost !== 0) {
    const before = st.attackPower;
    st.attackPower = Math.max(1, before + atkBoost);
    if (atkBoost > 0) st.emotion = 'angry';
    details.push(`${name}: ${atkBoost > 0 ? '+' : ''}${atkBoost} к атаке (${before} → ${st.attackPower})`);
  }
  const atkPenalty = Math.abs(num(block, 'attack_penalty'));
  if (atkPenalty > 0) {
    const before = st.attackPower;
    st.attackPower = Math.max(1, before - atkPenalty);
    details.push(`${name}: −${atkPenalty} к атаке (${before} → ${st.attackPower})`);
  }
  const dodge = num(block, 'dodge_boost');
  if (dodge !== 0) {
    st.dodgeChance = Math.min(0.5, Math.max(0, st.dodgeChance + dodge / 100));
    details.push(`${name}: ${dodge > 0 ? '+' : ''}${dodge}% к уклонению (итого ${Math.round(st.dodgeChance * 100)}%)`);
  }
  const speedPenalty = num(block, 'speed_penalty');
  if (speedPenalty !== 0) {
    const before = st.attackSpeed;
    st.attackSpeed = Math.max(0.25, before + speedPenalty);
    details.push(`${name}: скорость ${before.toFixed(1)} → ${st.attackSpeed.toFixed(1)}`);
  }
  const speedBoost = num(block, 'speed_boost');
  if (speedBoost !== 0) {
    const before = st.attackSpeed;
    st.attackSpeed = Math.max(0.25, before + speedBoost);
    details.push(`${name}: скорость ${before.toFixed(1)} → ${st.attackSpeed.toFixed(1)}`);
  }
  if (typeof block.element === 'string' && block.element in ELEMENT_INFO) {
    const el = block.element as ElementType;
    applyElement(target, el);
    details.push(`${name}: стихия «${ELEMENT_INFO[el].name}»`);
  }
  if (typeof block.emotion === 'string') {
    st.emotion = block.emotion as Emotion;
  }

  // --- Цепь ---
  const defBoost = num(block, 'defense_boost');
  const durBoost = num(block, 'durability_boost');
  const heal = num(block, 'heal');
  if (target === actor && !block.emotion && (defBoost > 0 || durBoost > 0 || heal > 0)) {
    st.emotion = 'confident';
  }
  if (ch.intact) {
    if (durBoost > 0) {
      const beforeD = ch.durability;
      const beforeMax = ch.maxDurability;
      ch.maxDurability += durBoost;
      ch.durability += durBoost;
      details.push(`${name}: прочность цепи ${beforeD}/${beforeMax} → ${ch.durability}/${ch.maxDurability}`);
    }
    if (defBoost > 0) {
      ch.defense += defBoost;
      details.push(`${name}: +${defBoost} к защите цепи (итого ${ch.defense})`);
    }
    if (heal > 0) {
      const before = ch.durability;
      ch.durability = Math.min(ch.maxDurability, before + heal);
      if (ch.durability > before) {
        details.push(`${name}: лечение цепи ${before} → ${ch.durability}`);
      } else {
        details.push(`${name}: цепь уже цела`);
      }
    }
  }

  // --- Статусы и урон ---
  const poison = num(block, 'poison');
  if (poison > 0) {
    target.statuses.poison += poison;
    details.push(`${name}: отравление ×${poison} (всего ${target.statuses.poison})`);
  }
  const penaltyRaw = block.chain_penalty !== undefined ? block.chain_penalty : block.health_penalty;
  const penalty = typeof penaltyRaw === 'number' ? Math.abs(penaltyRaw) : 0;
  if (penalty > 0) {
    damageChain(state, target.index, penalty, rec, details);
  }
  const damage = num(block, 'damage');
  if (damage > 0) {
    damageChain(state, target.index, damage, rec, details);
  }
}

function applyCleanse(state: MatchState, actor: PlayerState, card: CardDef, details: string[]): void {
  const cfg = card.effects.cleanse ?? {};
  const radius = typeof cfg.radius === 'number' ? cfg.radius : 2;
  const clearStatuses = cfg.clear_statuses !== false;
  const actorCell = cellOfPos(actor.stone.pos);
  let removed = 0;
  state.traps = state.traps.filter((t) => {
    if (t.ownerTeam === actor.team) return true;
    if (chebyshev(t.cell, actorCell) <= radius) {
      removed += 1;
      return false;
    }
    return true;
  });
  details.push(`Очищение: снято ловушек — ${removed}`);
  if (clearStatuses) {
    if (actor.statuses.poison > 0 || actor.statuses.stun > 0) details.push(`${actor.name}: статусы сняты`);
    actor.statuses.poison = 0;
    actor.statuses.stun = 0;
  }
}

/** Применяет эффект карты. Возвращает человекочитаемые строки для лога. */
export function applyCard(state: MatchState, actorIndex: number, card: CardDef, rec: Recorder): string[] {
  const details: string[] = [];
  const actor = state.players[actorIndex];
  if (!actor || !actor.alive || !actor.chain.intact) return details;
  const fx = card.effects ?? {};

  if (isCleanseCard(card)) {
    applyCleanse(state, actor, card, details);
    return details;
  }

  const ally = getAlly(state, actor);
  const enemies = getEnemies(state, actor);

  if (fx.self) applyBlock(state, fx.self, actor, actor, rec, details);
  if (fx.ally && ally && ally.alive) applyBlock(state, fx.ally, ally, actor, rec, details);
  if (fx.enemies) {
    for (const enemy of enemies) {
      if (enemy.alive) applyBlock(state, fx.enemies, enemy, actor, rec, details);
    }
  }

  if (fx.aoe) {
    const enemyDmg = Number(fx.aoe.enemy_chain_damage ?? 0);
    const selfDmg = Number(fx.aoe.self_chain_damage ?? 0);
    if (enemyDmg > 0) {
      for (const enemy of enemies) {
        if (enemy.alive && enemy.chain.intact) damageChain(state, enemy.index, enemyDmg, rec, details);
      }
    }
    if (selfDmg > 0) damageChain(state, actor.index, selfDmg, rec, details);
  }

  if (fx.transfer_defense) {
    const amount = Number(fx.transfer_defense.amount ?? 0);
    if (amount > 0 && actor.chain.intact && ally && ally.alive && ally.chain.intact) {
      // Своя цепь не может разрушиться от передачи — оставляем минимум 1 прочности.
      const taken = Math.min(amount, actor.chain.durability - 1);
      if (taken > 0) {
        const actorBefore = actor.chain.durability;
        actor.chain.durability -= taken;
        const allyBefore = ally.chain.durability;
        ally.chain.durability = Math.min(ally.chain.maxDurability, allyBefore + taken);
        const healed = ally.chain.durability - allyBefore;
        details.push(`Цепь ${actor.name}: ${actorBefore} → ${actor.chain.durability}`);
        details.push(`Цепь ${ally.name}: ${allyBefore} → ${ally.chain.durability}`);
        if (healed === 0) details.push(`Цепь ${ally.name} уже цела — передача не помогла`);
      } else {
        details.push(`Цепь ${actor.name} слишком хрупкая для передачи прочности`);
      }
    }
  }

  if (fx.swap_positions) {
    const targets = enemies.filter((e) => e.alive && e.chain.intact);
    if (targets.length > 0) {
      const nearest = targets.reduce((best, e) =>
        dist(actor.stone.pos, e.stone.pos) < dist(actor.stone.pos, best.stone.pos) ? e : best,
      );
      const tmp = actor.stone.pos;
      actor.stone.pos = nearest.stone.pos;
      nearest.stone.pos = tmp;
      details.push(`Обмен позициями: ${actor.name} ↔ ${nearest.name}`);
    }
  }

  return details;
}

/** Эффект сработавшей ловушки на камне игрока targetIndex. */
export function applyTrap(
  state: MatchState,
  trap: TrapState,
  targetIndex: number,
  rec: Recorder,
): { details: string[]; headline: string } {
  const details: string[] = [];
  const target = state.players[targetIndex];
  const st = target.stone;
  const headline = `${trapLabel(trap.effectType, trap.value)}`;
  switch (trap.effectType) {
    case 'chain_damage': {
      damageChain(state, target.index, trap.value, rec, details);
      break;
    }
    case 'damage':
    case 'attack_reduce':
    case 'tripwire': {
      const before = st.attackPower;
      st.attackPower = Math.max(1, before - trap.value);
      st.emotion = 'scared';
      details.push(`${target.name}: −${trap.value} к атаке (${before} → ${st.attackPower})`);
      break;
    }
    case 'slow': {
      const before = st.attackSpeed;
      st.attackSpeed = Math.max(0.25, before - trap.value * 0.1);
      details.push(`${target.name}: скорость ${before.toFixed(1)} → ${st.attackSpeed.toFixed(1)}`);
      break;
    }
    case 'poison': {
      target.statuses.poison += trap.value;
      details.push(`${target.name}: отравление ×${trap.value} (всего ${target.statuses.poison})`);
      break;
    }
    case 'stun': {
      target.statuses.stun += 1;
      details.push(`${target.name}: оглушён — пропустит следующую атаку`);
      break;
    }
    default: {
      damageChain(state, target.index, Math.max(1, trap.value), rec, details);
    }
  }
  return { details, headline };
}

/** Реакция стихий команды team. Возвращает цели и строки для лога. */
export function applyReaction(
  state: MatchState,
  team: TeamId,
  kind: ReactionKind,
  rec: Recorder,
): { targets: number[]; details: string[] } {
  const details: string[] = [];
  const targets: number[] = [];
  const mates = state.players.filter((p) => p.team === team && p.alive && p.chain.intact);
  if (kind === 'steam') {
    const enemies = state.players.filter((p) => p.team !== team && p.alive && p.chain.intact);
    for (const e of enemies) {
      targets.push(e.index);
      damageChain(state, e.index, STEAM_DAMAGE, rec, details);
    }
  } else if (kind === 'lava') {
    for (const m of mates) {
      targets.push(m.index);
      const before = m.stone.attackPower;
      m.stone.attackPower += LAVA_ATTACK_BONUS;
      m.stone.emotion = 'burning';
      details.push(`${m.name}: +${LAVA_ATTACK_BONUS} к атаке (${before} → ${m.stone.attackPower})`);
    }
  } else if (kind === 'ice') {
    for (const m of mates) {
      targets.push(m.index);
      if (m.chain.intact) {
        m.chain.defense += ICE_DEFENSE_BONUS;
        m.stone.emotion = 'confident';
        details.push(`${m.name}: +${ICE_DEFENSE_BONUS} к защите цепи (итого ${m.chain.defense})`);
      }
    }
  }
  return { targets, details };
}

/** Реакции обеих команд в конце применения карт (порядок: команда 0, затем команда 1). */
export function resolveReactions(state: MatchState, rec: Recorder): void {
  for (const team of [0, 1] as TeamId[]) {
    const elements = state.players
      .filter((p) => p.team === team && p.alive && p.chain.intact)
      .map((p) => p.stone.element);
    const kind = detectReaction(elements);
    if (!kind) continue;
    const info = REACTION_INFO[kind];
    // Разрушения цепей от реакции показываем после шага реакции.
    const buffered: Step[] = [];
    const bufRec: Recorder = { push: (s) => buffered.push(s) };
    const { targets, details } = applyReaction(state, team, kind, bufRec);
    rec.push({
      kind: 'reaction',
      team,
      reaction: kind,
      targets,
      details,
      text: `${info.icon} Команда ${team + 1}: реакция «${info.name}» (${info.pair}) — ${info.desc}!`,
    });
    for (const s of buffered) rec.push(s);
  }
}

// ---------------------------------------------------------------------------
// Предпросмотр эффектов карты в интерфейсе (бейджи над целями)
// ---------------------------------------------------------------------------

export interface PreviewBadge {
  target: number;
  text: string;
  tone: 'buff' | 'debuff' | 'neutral';
}

function blockBadges(block: TargetBlock, target: number): PreviewBadge[] {
  const out: PreviewBadge[] = [];
  const add = (text: string, tone: PreviewBadge['tone']) => out.push({ target, text, tone });
  const n = (k: string) => num(block, k);
  if (n('attack_boost')) add(`+${n('attack_boost')} атака`, 'buff');
  if (n('attack_penalty')) add(`−${Math.abs(n('attack_penalty'))} атака`, 'debuff');
  if (n('defense_boost')) add(`+${n('defense_boost')} защита`, 'buff');
  if (n('durability_boost')) add(`+${n('durability_boost')} прочность`, 'buff');
  if (n('heal')) add(`+${n('heal')} цепи`, 'buff');
  if (n('damage')) add(`−${n('damage')} цепи`, 'debuff');
  if (n('poison')) add(`☠ ${n('poison')}`, 'debuff');
  if (block.chain_penalty || block.health_penalty) {
    add(`−${Math.abs(Number(block.chain_penalty ?? block.health_penalty ?? 0))} цепи`, 'debuff');
  }
  if (n('dodge_boost')) add(`+${n('dodge_boost')}% уклон`, 'buff');
  if (typeof block.element === 'string' && block.element !== 'none') {
    const info = ELEMENT_INFO[block.element as ElementType];
    if (info) add(`${info.icon} ${info.name}`, 'neutral');
  }
  return out;
}

export function previewCard(
  players: readonly PublicPlayer[],
  traps: readonly PublicTrap[] | undefined,
  actorIndex: number,
  card: CardDef,
): PreviewBadge[] {
  const actor = players.find((p) => p.index === actorIndex);
  if (!actor) return [];
  const fx = card.effects ?? {};
  const out: PreviewBadge[] = [];
  if (isCleanseCard(card)) {
    const radius = fx.cleanse?.radius ?? 2;
    const actorCell = cellOfPos(actor.stone.pos);
    const removed = (traps ?? []).filter((t) => t.ownerTeam !== actor.team && chebyshev(t.cell, actorCell) <= radius).length;
    out.push({ target: actorIndex, text: `✨ снять ловушек: ${removed}`, tone: 'neutral' });
    return out;
  }
  const ally = players.find((p) => p.index !== actorIndex && p.team === actor.team) ?? null;
  const enemies = players.filter((p) => p.team !== actor.team && p.alive && p.chain.intact);

  if (fx.self) out.push(...blockBadges(fx.self, actorIndex));
  if (fx.ally && ally && ally.alive) out.push(...blockBadges(fx.ally, ally.index));
  if (fx.enemies) {
    for (const e of enemies) out.push(...blockBadges(fx.enemies, e.index));
  }
  if (fx.aoe) {
    const e = Number(fx.aoe.enemy_chain_damage ?? 0);
    const s = Number(fx.aoe.self_chain_damage ?? 0);
    if (e > 0) for (const en of enemies) out.push({ target: en.index, text: `−${e} всем цепям`, tone: 'debuff' });
    if (s > 0) out.push({ target: actorIndex, text: `−${s} своя цепь`, tone: 'debuff' });
  }
  if (fx.transfer_defense) {
    const amount = fx.transfer_defense.amount;
    out.push({ target: actorIndex, text: `−${amount} цепи`, tone: 'debuff' });
    if (ally && ally.alive) out.push({ target: ally.index, text: `+${amount} цепи`, tone: 'buff' });
  }
  if (fx.swap_positions) out.push({ target: actorIndex, text: '⇄ обмен', tone: 'neutral' });
  if (fx.trap || card.type === 'trap') out.push({ target: actorIndex, text: '🪤 на поле', tone: 'neutral' });
  // Подсказка о реакции стихий, которую карта может собрать с союзником.
  const allyEl = ally?.stone.element;
  const selfEl = (fx.self?.element as ElementType | undefined) ?? actor.stone.element;
  if (allyEl && selfEl) {
    const kind = detectReaction([allyEl, selfEl]);
    if (kind) {
      const info = REACTION_INFO[kind];
      out.push({ target: actorIndex, text: `${info.icon} ${info.name}!`, tone: 'buff' });
    }
  }
  return out;
}
