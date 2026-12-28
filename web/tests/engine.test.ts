import { describe, expect, it } from 'vitest';
import { BUILTIN_CARDS, BUILTIN_CARDS_BY_ID, normalizeCard, parseTrapCard } from '../src/shared/cards';
import { cellCenter } from '../src/shared/board';
import {
  allPositionsChosen,
  allSubmitted,
  choosePosition,
  createMatch,
  placeTrap,
  resolveRound,
  skipTrap,
  submitSelection,
  toPublicState,
  validTrapCells,
  attackTargetIndex,
  personalizeSteps,
} from '../src/shared/engine';
import { aiChooseCards, aiChoosePosition, aiChooseTrapCell } from '../src/shared/ai';
import { detectReaction } from '../src/shared/elements';
import type { StepRecord, TrapState } from '../src/shared/types';
import { detailsText, forcePicks, logText, makeCard, NAMES, newState, stepsOf } from './helpers';

/** Ловушка команды 0 (Алекс) — по умолчанию срабатывает на врагах из команды 1. */
function trap(partial: Partial<TrapState> & Pick<TrapState, 'cell'>): TrapState {
  return {
    id: 'test_trap',
    ownerIndex: 0,
    ownerTeam: 0,
    cardId: 'trap_mine',
    effectType: 'chain_damage',
    value: 5,
    ...partial,
  };
}

describe('карты', () => {
  it('загружает 20 встроенных карт из ../cards и все они валидны', () => {
    expect(BUILTIN_CARDS.length).toBe(20);
    const ids = new Set(BUILTIN_CARDS.map((c) => c.id));
    expect(ids.size).toBe(20);
    for (const c of BUILTIN_CARDS) {
      expect(c.name.length).toBeGreaterThan(0);
      expect(c.cost).toBeGreaterThanOrEqual(0);
      expect(c.description.length).toBeGreaterThan(0);
    }
    expect(BUILTIN_CARDS_BY_ID.fire_strike.cost).toBe(2);
    expect(BUILTIN_CARDS_BY_ID.tripwire.collection).toBe('special');
  });

  it('валидирует пользовательские карты и отклоняет некорректные', () => {
    const ok = normalizeCard({ id: 'my_card', name: 'Моя карта', type: 'attack', cost: 1, effects: { self: { attack_boost: 2 } } });
    expect(ok.errors).toEqual([]);
    expect(ok.card?.collection).toBe('stone');

    expect(normalizeCard({ id: 'Bad-Id', name: 'x', effects: {} }).errors.length).toBeGreaterThan(0);
    expect(normalizeCard({ id: 'ok_id', name: '', effects: {} }).errors.length).toBeGreaterThan(0);
    expect(normalizeCard({ id: 'ok_id', name: 'x', cost: -1, effects: {} }).errors.length).toBeGreaterThan(0);
    expect(normalizeCard({ id: 'ok_id', name: 'x', effects: { self: { damage: -3 } } }).errors.length).toBeGreaterThan(0);
    expect(normalizeCard({ id: 'ok_id', name: 'x', effects: { self: { chain_penalty: -2 } } }).errors).toEqual([]);
    expect(normalizeCard(null).card).toBeNull();
  });

  it('разбирает ловушки из карт', () => {
    expect(parseTrapCard(BUILTIN_CARDS_BY_ID.trap_mine)).toEqual({ effectType: 'chain_damage', value: 5 });
    expect(parseTrapCard(BUILTIN_CARDS_BY_ID.trap_tar)).toEqual({ effectType: 'slow', value: 3 });
    expect(parseTrapCard(BUILTIN_CARDS_BY_ID.tripwire)).toEqual({ effectType: 'tripwire', value: 1 });
  });
});

describe('создание матча и выбор карт', () => {
  it('раздаёт по 5 уникальных карт каждому и ставит фазу выбора', () => {
    const state = newState();
    expect(state.phase).toBe('select');
    expect(state.round).toBe(1);
    expect(state.energy).toBe(3);
    expect(state.players.map((p) => p.team)).toEqual([0, 0, 1, 1]);
    for (const p of state.players) {
      const hand = state.hands[p.index];
      expect(hand).toHaveLength(5);
      expect(new Set(hand).size).toBe(5);
    }
  });

  it('проверяет энергию, руку и повторный выбор', () => {
    const state = newState();
    state.hands[0] = ['shockwave', 'heal', 'rage', 'fire_strike', 'steel_chain'];

    const over = submitSelection(state, 0, ['shockwave', 'heal']); // 3 + 1 > 3
    expect(over.ok).toBe(false);
    expect(submitSelection(state, 0, ['shockwave', 'shockwave']).ok).toBe(false);
    expect(submitSelection(state, 0, ['cleanse']).ok).toBe(false);
    expect(submitSelection(state, 4, ['heal']).ok).toBe(false);

    const ok = submitSelection(state, 0, ['rage', 'heal']); // 2 + 1 = 3
    expect(ok.ok).toBe(true);
    expect(state.picks[0]).toEqual(['rage', 'heal']);
    expect(submitSelection(state, 0, ['heal']).ok).toBe(false);

    // Остальные пасуют — после последнего выбор фаза сменяется на позиционирование.
    expect(submitSelection(state, 1, []).ok).toBe(true);
    expect(submitSelection(state, 2, []).ok).toBe(true);
    expect(submitSelection(state, 3, []).ok).toBe(true);
    expect(state.phase).toBe('position');
    expect(allPositionsChosen(state)).toBe(false);
    for (const p of state.players) expect(choosePosition(state, p.index, 'mid').ok).toBe(true);
    expect(allPositionsChosen(state)).toBe(true);
    expect(choosePosition(state, 0, 'close').ok).toBe(false);
  });

  it('вне своей фазы действия не принимаются', () => {
    const state = newState();
    state.phase = 'trap_place';
    expect(submitSelection(state, 0, []).ok).toBe(false);
    expect(choosePosition(state, 0, 'close').ok).toBe(false);
    state.phase = 'resolving';
    expect(submitSelection(state, 0, []).ok).toBe(false);
    expect(choosePosition(state, 0, 'close').ok).toBe(false);
  });
});

describe('эффекты карт', () => {
  it('fire_strike: +3 атаки, огонь, −1 своей цепи', () => {
    const state = newState();
    const steps = forcePicks(state, { 0: ['fire_strike'] });
    const log = detailsText(steps);
    expect(log).toContain('+3 к атаке (5 → 8)');
    expect(log).toContain('стихия «Огонь»');
    expect(state.players[0].chain.durability).toBe(4); // 10 − 1 − 5 (атака Вики)
    expect(state.players[2].chain.durability).toBe(2); // 10 − 8
    // временные бонусы сброшены в новом раунде
    expect(state.players[0].stone.attackPower).toBe(5);
    expect(state.players[0].stone.element).toBe('none');
    expect(state.phase).toBe('select');
    expect(state.round).toBe(2);
  });

  it('steel_chain: +5 к максимальной и текущей прочности', () => {
    const state = newState();
    forcePicks(state, { 0: ['steel_chain'] });
    // 10 + 5 = 15, затем атака Вики на 5
    expect(state.players[0].chain.maxDurability).toBe(15);
    expect(state.players[0].chain.durability).toBe(10);
  });

  it('stone_skin: +2 защиты, камень, −0.4 скорости', () => {
    const state = newState();
    const steps = forcePicks(state, { 0: ['stone_skin'] });
    const cardStep = steps.find((r) => r.step.kind === 'card');
    expect(cardStep?.snapshot.players[0].chain.defense).toBe(2);
    expect(cardStep?.snapshot.players[0].stone.emotion).toBe('confident');
    expect(cardStep?.snapshot.players[0].stone.attackSpeed).toBeCloseTo(0.6);
    // урон Вики 5 − 2 защиты = 3 → 10 − 3 = 7
    expect(state.players[0].chain.durability).toBe(7);
    // сброс к следующему раунду
    expect(state.players[0].chain.defense).toBe(0);
    expect(state.players[0].stone.attackSpeed).toBe(1);
  });

  it('heal: лечит цепь не выше максимума', () => {
    const state = newState();
    state.players[0].chain.durability = 5;
    const steps = forcePicks(state, { 0: ['heal'] });
    expect(detailsText(steps)).toContain('лечение цепи 5 → 8');
    expect(state.players[0].chain.durability).toBe(3); // 8 − 5 (атака Вики)
  });

  it('rage: +4 атаки, −2 цепи', () => {
    const state = newState();
    const steps = forcePicks(state, { 0: ['rage'] });
    expect(stepsOf(steps, 'attack').find((a) => a.attacker === 0)?.damage).toBe(9);
    expect(state.players[2].chain.durability).toBe(1); // 10 − 9
    expect(state.players[0].chain.durability).toBe(3); // 10 − 2 − 5
  });

  it('shockwave: 4 урона всем врагам и 1 своей цепи', () => {
    const state = newState();
    forcePicks(state, { 0: ['shockwave'] });
    // p2: 10−4−5=1, p3: 10−4−5=1, p0: 10−1−5=4, p1: 10−5=5
    expect(state.players[2].chain.durability).toBe(1);
    expect(state.players[3].chain.durability).toBe(1);
    expect(state.players[0].chain.durability).toBe(4);
    expect(state.players[1].chain.durability).toBe(5);
  });

  it('poison_bite: 2 урона, отравление 3 и тик яда в конце раунда', () => {
    const state = newState();
    forcePicks(state, { 0: ['poison_bite'] });
    // p2: 10 − 2 − 5 (атака) − 1 (яд) = 2, яд остался 2
    expect(state.players[2].chain.durability).toBe(2);
    expect(state.players[2].statuses.poison).toBe(2);
    expect(state.players[2].stone.element).toBe('none'); // сброс стихии в новом раунде
    expect(state.players[3].chain.durability).toBe(2);
    expect(state.players[3].statuses.poison).toBe(2);
    expect(state.players[0].chain.durability).toBe(5);
  });

  it('яд может добить цепь и завершить матч', () => {
    const state = newState();
    state.players[0].statuses.stun = 1;
    state.players[1].statuses.stun = 1;
    state.players[2].chain.durability = 1;
    state.players[2].statuses.poison = 1;
    state.players[3].chain.durability = 1;
    state.players[3].statuses.poison = 1;
    const steps = forcePicks(state, {});
    const ticks = stepsOf(steps, 'status_tick');
    expect(ticks.map((t) => t.player)).toEqual([2, 3]);
    expect(stepsOf(steps, 'chain_destroyed').map((s) => s.player)).toEqual([2, 3]);
    expect(state.phase).toBe('match_over');
    expect(state.winnerTeam).toBe(0);
    expect(steps[steps.length - 1].step.kind).toBe('match_over');
  });

  it('ally_shield: передаёт 2 прочности союзнику, не убивая свою цепь', () => {
    const state = newState();
    state.players[1].chain.durability = 4;
    forcePicks(state, { 0: ['ally_shield'] });
    // p0: 10−2−5=3, p1: 4+2−5=1
    expect(state.players[0].chain.durability).toBe(3);
    expect(state.players[1].chain.durability).toBe(1);

    const state2 = newState();
    state2.players[0].chain.durability = 1;
    state2.players[1].chain.durability = 4;
    const steps2 = forcePicks(state2, { 0: ['ally_shield'] });
    expect(detailsText(steps2)).toContain('слишком хрупкая');
    // передача не состоялась: союзник получил 4 − 5 = 0 и выбыл, своя цепь 1 − 5 тоже
    expect(state2.players[1].alive).toBe(false);
    expect(state2.phase).toBe('match_over');
    expect(state2.winnerTeam).toBe(1);
  });

  it('ally_shield_50: передаёт 3 прочности', () => {
    const state = newState();
    state.players[1].chain.durability = 4;
    forcePicks(state, { 0: ['ally_shield_50'] });
    // p0: 10−3−5=2, p1: 4+3−5=2
    expect(state.players[0].chain.durability).toBe(2);
    expect(state.players[1].chain.durability).toBe(2);
  });

  it('fire_and_water: реакция «Пар» бьёт по всем вражеским цепям', () => {
    const state = newState();
    const steps = forcePicks(state, { 0: ['fire_and_water'] });
    const log = logText(steps);
    expect(log).toContain('реакция «Пар»');
    expect(detailsText(steps)).toContain('Цепь Борис: 10 → 8');
    // p1: 10 − 2 (союзнику) ; p2: 10 − 2 (пар) − 8 (атака p0) = 0 → разрушена
    expect(stepsOf(steps, 'reaction')[0]).toMatchObject({ team: 0, reaction: 'steam', targets: [2, 3] });
    expect(stepsOf(steps, 'chain_destroyed').map((s) => s.player)).toEqual([2]);
    expect(state.players[1].chain.durability).toBe(3); // 10−2−5 (атака Глеба)
    expect(state.players[2].alive).toBe(false);
    expect(state.players[3].chain.durability).toBe(3); // 10−2−5
  });

  it('team_spirit: +2 атаки себе и союзнику', () => {
    const state = newState();
    const steps = forcePicks(state, { 0: ['team_spirit'] });
    expect(stepsOf(steps, 'attack').find((a) => a.attacker === 0)).toMatchObject({ raw: 7, damage: 7 });
    expect(stepsOf(steps, 'attack').find((a) => a.attacker === 1)).toMatchObject({ raw: 7, damage: 7 });
    expect(state.players[2].chain.durability).toBe(3);
    expect(state.players[3].chain.durability).toBe(3);
  });

  it('dodge_stance: +15% уклонения', () => {
    const state = newState();
    const steps = forcePicks(state, { 0: ['dodge_stance'] });
    const cardStep = steps.find((r) => r.step.kind === 'card');
    expect(cardStep?.snapshot.players[0].stone.dodgeChance).toBeCloseTo(0.15);
    expect(cardStep?.snapshot.players[0].stone.emotion).toBe('confident');
  });

  it('rockfall: 4 урона всем врагам, −1 своей цепи', () => {
    const state = newState();
    forcePicks(state, { 0: ['rockfall'] });
    // p0: 10−1−5=4; p2: 10−4−5=1; p3: 10−4−5=1; p1: 10−5=5
    expect(state.players[0].chain.durability).toBe(4);
    expect(state.players[2].chain.durability).toBe(1);
    expect(state.players[3].chain.durability).toBe(1);
    expect(state.players[1].chain.durability).toBe(5);
  });

  it('swap_positions: меняет позицию с ближайшим врагом', () => {
    const state = newState();
    const steps = forcePicks(state, { 0: ['swap_positions'] });
    const cardStep = steps.find((r) => r.step.kind === 'card');
    expect(cardStep?.snapshot.players[0].stone.pos).toEqual({ x: 480, y: 96 });
    expect(cardStep?.snapshot.players[2].stone.pos).toEqual({ x: 160, y: 96 });
    // в новом раунде камни возвращаются на домашние позиции
    expect(state.players[0].stone.pos).toEqual({ x: 160, y: 96 });
  });

  it('regeneration и steel_links: лечение и прочность', () => {
    const s1 = newState();
    s1.players[1].chain.durability = 5;
    forcePicks(s1, { 1: ['regeneration'] });
    // p1: 5+3−5 (атака Глеба) = 3
    expect(s1.players[1].chain.durability).toBe(3);

    const s2 = newState();
    forcePicks(s2, { 0: ['steel_links'] });
    // p0: 10+6−5 = 11, максимум 16
    expect(s2.players[0].chain.maxDurability).toBe(16);
    expect(s2.players[0].chain.durability).toBe(11);
  });

  it('cleanse: снимает вражеские ловушки в радиусе и статусы', () => {
    const state = newState();
    state.traps = [
      trap({ id: 'near', ownerIndex: 2, ownerTeam: 1, cell: { x: 3, y: 1 } }),
      trap({ id: 'far', ownerIndex: 2, ownerTeam: 1, cell: { x: 8, y: 4 } }),
      trap({ id: 'own', ownerIndex: 0, ownerTeam: 0, cell: { x: 1, y: 1 } }),
    ];
    state.players[0].statuses.poison = 2;
    const steps = forcePicks(state, { 0: ['cleanse'] });
    expect(state.traps.map((t) => t.id).sort()).toEqual(['far', 'own']);
    expect(stepsOf(steps, 'trap_triggered')).toHaveLength(0);
    expect(state.players[0].statuses.poison).toBe(0);
    expect(detailsText(steps)).toContain('снято ловушек — 1');
  });

  it('реакция «Лава» (огонь + камень): +2 атаки обоим', () => {
    const fireSelf = makeCard({ id: 'fire_self', effects: { self: { element: 'fire' } } });
    const state = newState(42, [fireSelf]);
    const steps = forcePicks(state, { 0: ['fire_self'], 1: ['stone_skin'] });
    const reaction = stepsOf(steps, 'reaction')[0];
    expect(reaction).toMatchObject({ team: 0, reaction: 'lava', targets: [0, 1] });
    const atk0 = stepsOf(steps, 'attack').find((a) => a.attacker === 0);
    const atk1 = stepsOf(steps, 'attack').find((a) => a.attacker === 1);
    expect(atk0?.raw).toBe(7); // 5 + 2
    expect(atk1?.raw).toBe(7); // 5 + 2
  });

  it('реакция «Ледяная броня» (вода + камень): +2 защиты обеим цепям', () => {
    const waterSelf = makeCard({ id: 'water_self', effects: { self: { element: 'water' } } });
    const state = newState(42, [waterSelf]);
    const steps = forcePicks(state, { 0: ['water_self'], 1: ['stone_skin'] });
    const reaction = stepsOf(steps, 'reaction')[0];
    expect(reaction).toMatchObject({ team: 0, reaction: 'ice', targets: [0, 1] });
    // p0: защита 2 → атака Вики 5−2=3 → 7; p1: защита 4 → атака Глеба 5−4=1 → 9
    expect(state.players[0].chain.durability).toBe(7);
    expect(state.players[1].chain.durability).toBe(9);
  });

  it('detectReaction выбирает реакцию по паре стихий', () => {
    expect(detectReaction(['fire', 'water'])).toBe('steam');
    expect(detectReaction(['fire', 'ice'])).toBe('steam');
    expect(detectReaction(['fire', 'stone'])).toBe('lava');
    expect(detectReaction(['water', 'stone'])).toBe('ice');
    expect(detectReaction(['fire', 'fire'])).toBeNull();
    expect(detectReaction(['poison', 'water'])).toBeNull();
    expect(detectReaction(['fire', 'none'])).toBeNull();
  });
});

describe('атака, позиции и перенацеливание', () => {
  it('позиция «ближе»: урон ×1.25', () => {
    const state = newState();
    const steps = forcePicks(state, {}, { 0: 'close' });
    const atk = stepsOf(steps, 'attack').find((a) => a.attacker === 0);
    expect(atk).toMatchObject({ raw: 6, damage: 6 });
    expect(state.players[2].chain.durability).toBe(4);
  });

  it('позиция «дальше»: входящий урон ×0.75', () => {
    const state = newState();
    const steps = forcePicks(state, {}, { 0: 'far' });
    const atk = stepsOf(steps, 'attack').find((a) => a.attacker === 2);
    expect(atk).toMatchObject({ target: 0, raw: 4, damage: 4 }); // 5 × 0.75 = 3.75 → 4
    expect(state.players[0].chain.durability).toBe(6);
  });

  it('позиция «сбоку»: шанс уклонения 15% и сдвиг камня к центру', () => {
    const state = newState();
    expect(choosePosition(state, 0, 'side').ok).toBe(false); // ещё не фаза позиций
    state.phase = 'position';
    expect(choosePosition(state, 0, 'side').ok).toBe(true);
    expect(state.players[0].stone.pos).toEqual({ x: 160, y: 138 });
    expect(state.players[0].stone.dodgeChance).toBeCloseTo(0.15);
  });

  it('при выбывшем зеркальном противнике удар идёт в оставшегося врага', () => {
    const state = newState();
    state.players[2].alive = false;
    state.players[2].chain.intact = false;
    state.players[2].chain.durability = 0;
    expect(attackTargetIndex(state, 0)).toBe(3);
    const steps = forcePicks(state, { 0: ['fire_strike'] });
    const attacks = stepsOf(steps, 'attack');
    // Алекс бьёт Глеба (8 урона → 2), Борис добивает Глеба (5 урона → 0), Глеб выбывает и не отвечает
    expect(attacks.map((a) => [a.attacker, a.target])).toEqual([
      [0, 3],
      [1, 3],
    ]);
    expect(stepsOf(steps, 'match_over')[0]).toMatchObject({ winnerTeam: 0 });
    expect(state.phase).toBe('match_over');
  });

  it('оглушение: камень пропускает атаку', () => {
    const state = newState();
    state.players[0].statuses.stun = 1;
    const steps = forcePicks(state, { 0: ['fire_strike'] });
    expect(stepsOf(steps, 'stunned').map((s) => s.player)).toEqual([0]);
    expect(stepsOf(steps, 'attack').some((a) => a.attacker === 0)).toBe(false);
    expect(state.players[2].chain.durability).toBe(10);
    expect(state.players[0].statuses.stun).toBe(0);
  });
});

describe('ловушки', () => {
  it('полный цикл: выбор карты-ловушки → установка → фильтрация видимости', () => {
    const state = newState();
    state.hands[0] = ['trap_mine', 'fire_strike', 'heal', 'rage', 'steel_chain'];
    expect(submitSelection(state, 0, ['trap_mine']).ok).toBe(true);
    for (const i of [1, 2, 3]) expect(submitSelection(state, i, []).ok).toBe(true);
    expect(state.phase).toBe('trap_place');
    expect(state.trapQueue[0]).toEqual({ playerIndex: 0, cardId: 'trap_mine' });
    expect(toPublicState(state, 0).activeTrap).toMatchObject({ playerIndex: 0, cardId: 'trap_mine', remaining: 1 });

    // не свой ход
    expect(placeTrap(state, 1, { x: 4, y: 2 }).ok).toBe(false);
    // клетка под камнем занята
    expect(validTrapCells(state, 0).some((c) => c.x === 2 && c.y === 1)).toBe(false);
    expect(placeTrap(state, 0, { x: 2, y: 1 }).ok).toBe(false);
    // вне поля
    expect(placeTrap(state, 0, { x: 10, y: 0 }).ok).toBe(false);
    // корректная клетка
    expect(placeTrap(state, 0, { x: 4, y: 2 }).ok).toBe(true);
    expect(state.phase).toBe('position');
    expect(state.traps).toHaveLength(1);
    expect(state.traps[0]).toMatchObject({ ownerIndex: 0, ownerTeam: 0, effectType: 'chain_damage', value: 5, cell: { x: 4, y: 2 } });

    // ловушки видны только своей команде
    expect(toPublicState(state, 0).traps).toHaveLength(1);
    expect(toPublicState(state, 1).traps).toHaveLength(0);
    expect(toPublicState(state).traps).toHaveLength(1); // вид судьи

    for (const p of state.players) expect(choosePosition(state, p.index, 'mid').ok).toBe(true);
    const steps = resolveRound(state);
    // ловушка в (4,2) далеко от вражеских камней — не сработала
    expect(stepsOf(steps, 'trap_triggered')).toHaveLength(0);
    expect(state.traps).toHaveLength(1);
    expect(state.round).toBe(2);

    // шаги разыгровки не выдают вражеские ловушки
    const forTeam1 = personalizeSteps(steps, 1);
    expect(forTeam1.every((r) => r.snapshot.traps.length === 0)).toBe(true);
    const forTeam0 = personalizeSteps(steps, 0);
    expect(forTeam0[0].snapshot.traps).toHaveLength(1);
  });

  it('пропуск установки ловушки', () => {
    const state = newState();
    state.hands[0] = ['trap_tar', 'fire_strike', 'heal', 'rage', 'steel_chain'];
    submitSelection(state, 0, ['trap_tar']);
    for (const i of [1, 2, 3]) submitSelection(state, i, []);
    expect(state.phase).toBe('trap_place');
    expect(skipTrap(state, 1).ok).toBe(false);
    expect(skipTrap(state, 0).ok).toBe(true);
    expect(state.phase).toBe('position');
    expect(state.traps).toHaveLength(0);
  });

  it('несколько ловушек за раунд ставятся по очереди', () => {
    const state = newState(1, [], 6);
    state.energy = 6;
    state.hands[0] = ['trap_mine', 'trap_tar', 'fire_strike', 'heal', 'rage'];
    expect(submitSelection(state, 0, ['trap_mine', 'trap_tar']).ok).toBe(true);
    for (const i of [1, 2, 3]) submitSelection(state, i, []);
    expect(state.phase).toBe('trap_place');
    expect(toPublicState(state, 0).activeTrap).toMatchObject({ playerIndex: 0, cardId: 'trap_mine', remaining: 2 });
    expect(placeTrap(state, 0, { x: 3, y: 3 }).ok).toBe(true);
    expect(state.phase).toBe('trap_place');
    expect(toPublicState(state, 0).activeTrap).toMatchObject({ playerIndex: 0, cardId: 'trap_tar', remaining: 1 });
    expect(placeTrap(state, 0, { x: 3, y: 4 }).ok).toBe(true);
    expect(state.phase).toBe('position');
    expect(state.traps.map((t) => t.effectType)).toEqual(['chain_damage', 'slow']);
  });

  it('мина срабатывает на вражеском камне в своей или соседней клетке', () => {
    const state = newState();
    // Глеб (p3, команда 1) стоит в клетке (7,3); мина команды 0 лежит в соседней клетке (6,3)
    state.traps = [trap({ id: 'mine', cell: { x: 6, y: 3 }, effectType: 'chain_damage', value: 5 })];
    const steps = forcePicks(state, {});
    const triggered = stepsOf(steps, 'trap_triggered');
    expect(triggered).toHaveLength(1);
    expect(triggered[0]).toMatchObject({ player: 3, ownerIndex: 0, effectType: 'chain_damage' });
    // p3: 10 − 5 (мина) − 5 (атака Бориса) = 0 → разрушена
    expect(state.players[3].alive).toBe(false);
    // ловушка исчезла
    expect(state.traps).toHaveLength(0);
  });

  it('мина может уничтожить цепь до атаки — камень не бьёт', () => {
    const state = newState();
    state.traps = [trap({ id: 'mine', cell: { x: 7, y: 1 }, effectType: 'chain_damage', value: 10 })];
    const steps = forcePicks(state, {});
    const attacks = stepsOf(steps, 'attack');
    // Вика (p2) подрывается на мине в начале своей атаки и выбывает, не успев ударить
    expect(attacks.some((a) => a.attacker === 2)).toBe(false);
    const order = steps.map((r) => r.step.kind);
    expect(order.indexOf('trap_triggered')).toBeLessThan(order.indexOf('chain_destroyed'));
    expect(state.players[2].alive).toBe(false);
    // Алекс бьёт Вику до подрыва, Борис — Глеба, Глеб отвечает Борису; матч продолжается
    expect(attacks.map((a) => [a.attacker, a.target])).toEqual([
      [0, 2],
      [1, 3],
      [3, 1],
    ]);
    expect(state.phase).toBe('select');
    expect(stepsOf(steps, 'next_round')).toHaveLength(1);
    // в новом раунде Алекс перенацеливается на оставшегося врага Глеба
    const steps2 = forcePicks(state, {});
    expect(stepsOf(steps2, 'attack').find((a) => a.attacker === 0)?.target).toBe(3);
  });

  it('ловушка не срабатывает на камни своей команды', () => {
    const state = newState();
    // Мина команды 1 лежит под Викой (тоже команда 1) — на союзника не реагирует
    state.traps = [trap({ id: 'own', ownerIndex: 2, ownerTeam: 1, cell: { x: 7, y: 1 }, effectType: 'chain_damage', value: 5 })];
    const steps = forcePicks(state, {});
    expect(stepsOf(steps, 'trap_triggered')).toHaveLength(0);
    expect(state.players[2].chain.durability).toBe(5); // только атака Алекса
  });

  it('растяжка снижает атаку врага на 1', () => {
    const state = newState();
    state.traps = [trap({ id: 'wire', cell: { x: 7, y: 1 }, effectType: 'tripwire', value: 1, cardId: 'tripwire' })];
    const steps = forcePicks(state, {});
    const atk = stepsOf(steps, 'attack').find((a) => a.attacker === 2);
    expect(atk).toMatchObject({ raw: 4, damage: 4 });
    expect(state.players[0].chain.durability).toBe(6);
  });

  it('оглушающая ловушка заставляет пропустить следующую атаку', () => {
    const state = newState();
    state.traps = [trap({ id: 'stun', cell: { x: 7, y: 1 }, effectType: 'stun', value: 1 })];
    // В этом раунде Вика успевает ударить, но получает оглушение
    const steps1 = forcePicks(state, {});
    expect(stepsOf(steps1, 'attack').some((a) => a.attacker === 2)).toBe(true);
    expect(state.players[2].statuses.stun).toBe(1);
    expect(state.phase).toBe('select');
    // Подлечим цепь Вики, чтобы она дожила до своей атаки в следующем раунде
    state.players[2].chain.durability = 10;
    state.players[3].chain.durability = 10;
    // В следующем раунде Вика пропускает атаку
    const steps2 = forcePicks(state, {});
    expect(stepsOf(steps2, 'stunned').map((s) => s.player)).toEqual([2]);
    expect(stepsOf(steps2, 'attack').some((a) => a.attacker === 2)).toBe(false);
    expect(state.players[2].statuses.stun).toBe(0);
  });

  it('ловушка «смола» замедляет камень', () => {
    const state = newState();
    state.traps = [trap({ id: 'tar', cell: { x: 7, y: 1 }, effectType: 'slow', value: 3, cardId: 'trap_tar' })];
    const steps = forcePicks(state, {});
    const trapStep = steps.find((r) => r.step.kind === 'trap_triggered');
    expect(trapStep?.snapshot.players[2].stone.attackSpeed).toBeCloseTo(0.7);
  });
});

describe('полная симуляция матча с ботами', () => {
  function simulate(seed: number): { rounds: number; winner: number | null; steps: StepRecord[]; state: ReturnType<typeof createMatch> } {
    const state = createMatch({
      players: NAMES.map((name) => ({ name, isBot: true })),
      seed,
    });
    const allSteps: StepRecord[] = [];
    let guard = 0;
    while (state.phase !== 'match_over') {
      guard += 1;
      if (guard > 500) throw new Error('симуляция зависла');
      if (state.phase === 'select') {
        for (const p of state.players) {
          if (p.alive && !state.submitted[p.index]) {
            const res = submitSelection(state, p.index, aiChooseCards(state, p.index));
            expect(res.ok).toBe(true);
          }
        }
        expect(allSubmitted(state) || state.phase !== 'select').toBe(true);
      } else if (state.phase === 'trap_place') {
        const head = state.trapQueue[0];
        const cell = aiChooseTrapCell(state, head.playerIndex);
        const res = cell ? placeTrap(state, head.playerIndex, cell) : skipTrap(state, head.playerIndex);
        expect(res.ok).toBe(true);
      } else if (state.phase === 'position') {
        for (const p of state.players) {
          if (p.alive && !state.positionChosen[p.index]) {
            expect(choosePosition(state, p.index, aiChoosePosition(state, p.index)).ok).toBe(true);
          }
        }
        if (allPositionsChosen(state)) {
          const steps = resolveRound(state);
          expect(steps.length).toBeGreaterThan(0);
          expect(steps[steps.length - 1].step.kind === 'match_over' || steps[steps.length - 1].step.kind === 'next_round').toBe(true);
          allSteps.push(...steps);
        }
      } else {
        throw new Error(`неожиданная фаза ${state.phase}`);
      }
    }
    return { rounds: state.round, winner: state.winnerTeam, steps: allSteps, state };
  }

  it('матчи завершаются за конечное число раундов на 25 разных сидах', () => {
    const winners = new Set<number | null>();
    let decidedByChains = 0;
    let decidedByLimit = 0;
    for (let seed = 1; seed <= 25; seed++) {
      const res = simulate(seed);
      expect([0, 1, null]).toContain(res.winner);
      expect(res.rounds).toBeGreaterThanOrEqual(1);
      expect(res.rounds).toBeLessThanOrEqual(res.state.maxRounds);
      expect(res.state.phase).toBe('match_over');
      // Матч окончен либо потерей всех цепей одной из команд, либо по лимиту раундов
      const wiped = teamOf(res.state, 0) !== true || teamOf(res.state, 1) !== true;
      if (wiped) decidedByChains += 1;
      else decidedByLimit += 1;
      winners.add(res.winner);
    }
    expect(decidedByChains + decidedByLimit).toBe(25);
    expect(winners.size).toBeGreaterThanOrEqual(1);
  });

  it('энергия соблюдается у ботов', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const state = createMatch({ players: NAMES.map((name) => ({ name, isBot: true })), seed });
      for (const p of state.players) {
        const pick = aiChooseCards(state, p.index);
        const cost = pick.reduce((sum, id) => sum + (state.cardsById[id]?.cost ?? 0), 0);
        expect(cost).toBeLessThanOrEqual(state.energy);
        expect(pick.length).toBeGreaterThanOrEqual(1);
      }
    }
  });
});

function teamOf(state: ReturnType<typeof createMatch>, team: number): boolean {
  return state.players.some((p) => p.team === team && p.alive && p.chain.intact);
}

// Проверка, что хелпер cellCenter не потерялся при рефакторинге
it('cellCenter возвращает центр клетки', () => {
  expect(cellCenter({ x: 0, y: 0 })).toEqual({ x: 32, y: 32 });
});
