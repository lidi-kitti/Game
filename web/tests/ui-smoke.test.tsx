// Дымовые SSR-тесты интерфейса: каждый экран и каждая фаза боя рендерятся без ошибок.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Battle } from '../src/client/Battle';
import { CardEditor } from '../src/client/CardEditor';
import { Customize } from '../src/client/Customize';
import { Lobby } from '../src/client/Lobby';
import { Menu } from '../src/client/Menu';
import { Rules } from '../src/client/Rules';
import { placeTrap, choosePosition, resolveRound, submitSelection, toPublicState } from '../src/shared/engine';
import type { LobbySlotView, MatchState, PersonalState } from '../src/shared/types';
import { newState } from './helpers';

const noopSend = () => true;

function personalFor(state: MatchState, you: number, overrides: Partial<PersonalState> = {}): PersonalState {
  const team = you < 2 ? 0 : 1;
  const pub = toPublicState(state, team);
  return {
    ...pub,
    code: 'TEST',
    you,
    hostIndex: 0,
    hand: (state.hands[you] ?? []).slice(),
    myPick: (state.picks[you] ?? []).slice(),
    deadline: Date.now() + 30_000,
    serverNow: Date.now(),
    phaseDurationMs: 30_000,
    lobby: null,
    extraCards: [],
    ...overrides,
  };
}

function lobbyState(you = 0): PersonalState {
  const slots: LobbySlotView[] = [0, 1, 2, 3].map((i) => ({
    index: i,
    name: i === 0 ? 'Алекс' : i === 1 ? 'Борис' : `Бот ${i + 1}`,
    occupied: i < 2 || i >= 2,
    isBot: i >= 2,
    connected: i < 2 ? i === you || i === 0 : true,
    ready: i === 2 || i === 3,
    team: i < 2 ? 0 : 1,
    isHost: i === 0,
    isYou: i === you,
  }));
  return {
    code: 'ABCD',
    you,
    hostIndex: 0,
    phase: 'lobby',
    round: 0,
    maxRounds: 0,
    energyPerRound: 0,
    players: [],
    traps: [],
    activeTrap: null,
    picks: null,
    submitted: {},
    positionChosen: {},
    winnerTeam: null,
    hand: [],
    myPick: [],
    deadline: null,
    serverNow: Date.now(),
    phaseDurationMs: 0,
    lobby: slots,
    extraCards: [],
  };
}

describe('UI: экраны рендерятся без ошибок', () => {
  it('меню, правила, кастомизация, редактор карт', () => {
    const menu = renderToStaticMarkup(
      <Menu
        nick="Алекс"
        onNick={() => undefined}
        status="online"
        initialCode=""
        onCodeChange={() => undefined}
        onCreate={() => undefined}
        onSolo={() => undefined}
        onJoin={() => undefined}
        onEditor={() => undefined}
        onCustomize={() => undefined}
        onRules={() => undefined}
      />,
    );
    expect(menu).toContain('ЛОБ В ЛОБ');
    expect(menu).toContain('Играть с ботами');
    expect(menu).toContain('Создать комнату');
    // Вход по коду: отдельная форма с полем и кнопкой, без старой двухколоночной обёртки
    expect(menu).toContain('class="join-form"');
    expect(menu).toContain('placeholder="Код комнаты"');
    expect(menu).toContain('join-btn');
    expect(menu).toContain('Войти');
    expect(menu).not.toContain('menu-row');

    expect(renderToStaticMarkup(<Rules onBack={() => undefined} />)).toContain('Реакции стихий');
    expect(renderToStaticMarkup(<Customize onBack={() => undefined} />)).toContain('Кастомизация камня');
    const editor = renderToStaticMarkup(<CardEditor onBack={() => undefined} onNotice={() => undefined} />);
    expect(editor).toContain('Редактор карт');
    expect(editor).toContain('Сохранить карту');
  });

  it('лобби: хост видит управление ботами, гость — нет', () => {
    const hostHtml = renderToStaticMarkup(<Lobby state={lobbyState(0)} send={noopSend} onLeave={() => undefined} />);
    expect(hostHtml).toContain('ABCD');
    expect(hostHtml).toContain('Начать бой');
    expect(hostHtml).toContain('Убрать'); // кнопка у ботов
    const guestHtml = renderToStaticMarkup(<Lobby state={lobbyState(1)} send={noopSend} onLeave={() => undefined} />);
    expect(guestHtml).not.toContain('Начать бой');
    expect(guestHtml).toContain('Ждём, когда хост начнёт бой');
  });

  it('бой: фазы выбора, ловушек, позиций, разыгровки и итогов', () => {
    const state = newState();
    const selectHtml = renderToStaticMarkup(
      <Battle personal={personalFor(state, 0)} resolution={null} clockOffset={0} send={noopSend} onLeave={() => undefined} />,
    );
    expect(selectHtml).toContain('Сыграть');
    expect(selectHtml).toContain('Пропустить ход');
    expect(selectHtml).toContain('Раунд');
    expect(selectHtml).toContain('Энергия');

    // Отправил выбор — ждём остальных
    submitSelection(state, 0, [state.hands[0][0]]);
    const waitingHtml = renderToStaticMarkup(
      <Battle personal={personalFor(state, 0)} resolution={null} clockOffset={0} send={noopSend} onLeave={() => undefined} />,
    );
    expect(waitingHtml).toContain('Выбор сделан');
    for (const i of [1, 2, 3]) submitSelection(state, i, []);

    // Ловушки: подменим фазу на trap_place для проверки рендера
    const trapState = newState();
    trapState.hands[0] = ['trap_mine', 'fire_strike', 'heal', 'rage', 'steel_chain'];
    submitSelection(trapState, 0, ['trap_mine']);
    for (const i of [1, 2, 3]) submitSelection(trapState, i, []);
    expect(trapState.phase).toBe('trap_place');
    const trapHtml = renderToStaticMarkup(
      <Battle personal={personalFor(trapState, 0)} resolution={null} clockOffset={0} send={noopSend} onLeave={() => undefined} />,
    );
    expect(trapHtml).toContain('Поставьте ловушку');
    expect(trapHtml).toContain('Пропустить ловушку');
    expect(trapHtml).toContain('grid-cell valid');
    // Другой игрок видит ожидание
    const otherHtml = renderToStaticMarkup(
      <Battle personal={personalFor(trapState, 1)} resolution={null} clockOffset={0} send={noopSend} onLeave={() => undefined} />,
    );
    expect(otherHtml).toContain('Алекс ставит ловушку');

    // ставим ловушку и переходим к позициям
    expect(placeTrap(trapState, 0, { x: 4, y: 2 }).ok).toBe(true);
    expect(trapState.phase).toBe('position');
    const posHtml = renderToStaticMarkup(
      <Battle personal={personalFor(trapState, 0)} resolution={null} clockOffset={0} send={noopSend} onLeave={() => undefined} />,
    );
    expect(posHtml).toContain('Выберите позицию камня');
    expect(posHtml).toContain('Ближе');
    expect(posHtml).toContain('Дальше');
    expect(posHtml).toContain('Сбоку');
    expect(posHtml).toContain('Центр');

    // позиции выбраны, разыгровка смоделирована
    for (const p of trapState.players) choosePosition(trapState, p.index, 'mid');
    const steps = resolveRound(trapState);
    expect(steps.length).toBeGreaterThan(0);
    const resolvingHtml = renderToStaticMarkup(
      <Battle
        personal={personalFor(trapState, 0, { phase: 'resolving', hand: [], deadline: Date.now() + 5000, phaseDurationMs: 6000 })}
        resolution={{ steps, remainingMs: 5000, totalMs: 6000 }}
        clockOffset={0}
        send={noopSend}
        onLeave={() => undefined}
      />,
    );
    expect(resolvingHtml).toContain('Разыгровка');
    expect(resolvingHtml).toContain('Журнал боя');

    // итоги матча
    const overState = newState();
    overState.phase = 'match_over';
    overState.winnerTeam = 0;
    const overHtml = renderToStaticMarkup(
      <Battle personal={personalFor(overState, 0)} resolution={null} clockOffset={0} send={noopSend} onLeave={() => undefined} />,
    );
    expect(overHtml).toContain('Победа!');
    expect(overHtml).toContain('Реванш');
    expect(overHtml).toContain('Вернуться в лобби');
    const loseHtml = renderToStaticMarkup(
      <Battle personal={personalFor(overState, 2)} resolution={null} clockOffset={0} send={noopSend} onLeave={() => undefined} />,
    );
    expect(loseHtml).toContain('Поражение');
    expect(loseHtml).toContain('Ждём решения хоста');
  });

  it('бой: выбывший игрок видит экран наблюдателя', () => {
    const state = newState();
    state.players[0].alive = false;
    state.players[0].chain.intact = false;
    state.players[0].chain.durability = 0;
    const html = renderToStaticMarkup(
      <Battle personal={personalFor(state, 0, { hand: [] })} resolution={null} clockOffset={0} send={noopSend} onLeave={() => undefined} />,
    );
    expect(html).toContain('наблюдаете');
  });
});
