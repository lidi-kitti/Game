import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import type { ClientMessage, ServerMessage } from '../src/shared/protocol';
import { createGameServer, type GameServerHandle, type Timings } from '../src/server/server';
import { cellCenter } from '../src/shared/board';
import { CELL, GRID_COLS, GRID_ROWS, type Cell, type PersonalState } from '../src/shared/types';

type Msg<T extends ServerMessage['t']> = Extract<ServerMessage, { t: T }>;

const FAST: Partial<Timings> = {
  select: 2000,
  trap: 2000,
  position: 2000,
  botDelay: 15,
  hold: 30,
  emptyRoomTtl: 200,
  cleanupInterval: 100,
  resolutionScale: 0.01,
};

// Стоимость встроенных карт (из ../cards) — для автоигрока в тестах.
const COSTS: Record<string, number> = {
  ally_shield: 1,
  ally_shield_50: 2,
  cleanse: 2,
  dodge_stance: 1,
  fire_and_water: 2,
  fire_strike: 2,
  heal: 1,
  poison_bite: 2,
  rage: 2,
  regeneration: 2,
  rockfall: 3,
  shockwave: 3,
  steel_chain: 2,
  steel_links: 2,
  stone_skin: 1,
  swap_positions: 3,
  team_spirit: 2,
  trap_mine: 2,
  trap_tar: 1,
  tripwire: 1,
};

interface Waiter {
  t: ServerMessage['t'];
  pred?: (m: ServerMessage) => boolean;
  resolve: (m: never) => void;
  reject: (e: Error) => void;
  timer: NodeJS.Timeout;
}

class TestClient {
  private ws: WebSocket;
  private queue: ServerMessage[] = [];
  private waiters: Waiter[] = [];
  private closed = false;
  readonly all: ServerMessage[] = [];
  lastState: PersonalState | null = null;

  constructor(ws: WebSocket) {
    this.ws = ws;
    ws.on('message', (data) => {
      const msg = JSON.parse(String(data)) as ServerMessage;
      this.all.push(msg);
      if (msg.t === 'error') this.onError?.(msg.message);
      const idx = this.waiters.findIndex((w) => w.t === msg.t && (!w.pred || w.pred(msg)));
      if (idx >= 0) {
        const w = this.waiters.splice(idx, 1)[0];
        clearTimeout(w.timer);
        (w.resolve as (m: ServerMessage) => void)(msg);
      } else {
        this.queue.push(msg);
      }
      if (msg.t === 'state') {
        this.lastState = msg.state;
        this.onState?.(msg.state);
      }
    });
    ws.on('close', () => {
      this.closed = true;
    });
  }

  onState: ((state: PersonalState) => void) | null = null;
  onError: ((message: string) => void) | null = null;

  static connect(port: number): Promise<TestClient> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
      ws.once('open', () => resolve(new TestClient(ws)));
      ws.once('error', reject);
    });
  }

  send(msg: ClientMessage): void {
    this.ws.send(JSON.stringify(msg));
  }

  waitFor<T extends ServerMessage['t']>(
    t: T,
    pred?: (m: Msg<T>) => boolean,
    timeoutMs = 8000,
  ): Promise<Msg<T>> {
    const p = pred as ((m: ServerMessage) => boolean) | undefined;
    const qi = this.queue.findIndex((m) => m.t === t && (!p || p(m)));
    if (qi >= 0) return Promise.resolve(this.queue.splice(qi, 1)[0] as Msg<T>);
    return new Promise<Msg<T>>((resolve, reject) => {
      const w: Waiter = {
        t,
        pred: p,
        resolve: resolve as (m: never) => void,
        reject,
        timer: setTimeout(() => {
          this.waiters = this.waiters.filter((x) => x !== w);
          reject(new Error(`Таймаут ожидания «${t}». В очереди: [${this.queue.map((m) => m.t).join(', ')}]`));
        }, timeoutMs),
      };
      this.waiters.push(w);
    });
  }

  terminate(): void {
    if (!this.closed) this.ws.terminate();
  }
}

/** Все клетки, которые клиент считает потенциально допустимыми (вражеские ловушки скрыты — пробуем по очереди). */
function candidateTrapCells(st: PersonalState): Cell[] {
  const out: Cell[] = [];
  for (let y = 0; y < GRID_ROWS; y++) {
    for (let x = 0; x < GRID_COLS; x++) {
      const center = cellCenter({ x, y });
      if (st.traps.some((t) => t.cell.x === x && t.cell.y === y)) continue;
      const nearStone = st.players.some(
        (p) => p.alive && Math.hypot(p.stone.pos.x - center.x, p.stone.pos.y - center.y) < CELL * 0.55,
      );
      if (nearStone) continue;
      out.push({ x, y });
    }
  }
  // Сначала клетки рядом с врагами — чтобы ловушки чаще срабатывали
  const enemyTeam = st.you < 2 ? 1 : 0;
  const enemyPos = st.players.filter((p) => p.team === enemyTeam && p.alive).map((p) => p.stone.pos);
  out.sort((a, b) => {
    const da = Math.min(...enemyPos.map((p) => Math.hypot(p.x - cellCenter(a).x, p.y - cellCenter(a).y)));
    const db = Math.min(...enemyPos.map((p) => Math.hypot(p.x - cellCenter(b).x, p.y - cellCenter(b).y)));
    return da - db;
  });
  return out;
}

/** Автоигрок для интеграционных тестов: работает только с персональным состоянием, как настоящий клиент. */
class AutoPlayer {
  readonly problems: string[] = [];
  enabled = true;
  private lastKey = '';
  private trapKey = '';
  private trapCandidates: Cell[] = [];
  private awaitingTrap = false;

  constructor(
    private client: TestClient,
    private name: string,
  ) {
    client.onState = (st) => this.onState(st);
    client.onError = () => {
      if (this.awaitingTrap) {
        this.awaitingTrap = false;
        this.nextTrap();
      }
    };
    // Реагируем и на уже полученное состояние (как клиент, отрисовавший текущий экран)
    if (client.lastState) queueMicrotask(() => this.onState(client.lastState as PersonalState));
  }

  disable(): void {
    this.enabled = false;
  }

  private costOf(st: PersonalState, id: string): number {
    const custom = st.extraCards.find((c) => c.id === id);
    return custom ? custom.cost : (COSTS[id] ?? 1);
  }

  private nextTrap(): void {
    const cell = this.trapCandidates.shift();
    if (cell) {
      this.awaitingTrap = true;
      this.client.send({ t: 'placeTrap', cell });
    } else {
      this.awaitingTrap = false;
      this.client.send({ t: 'skipTrap' });
    }
  }

  private onState(st: PersonalState): void {
    if (!this.enabled) return;
    if (st.traps.some((t) => t.ownerTeam !== (st.you < 2 ? 0 : 1))) {
      this.problems.push(`игроку ${this.name} пришли чужие ловушки`);
    }
    if (st.phase === 'lobby') {
      const me = st.lobby?.find((s) => s.index === st.you);
      const key = `lobby:${JSON.stringify(st.lobby)}`;
      if (key === this.lastKey || !st.lobby) return;
      if (me?.occupied && !me.isBot && !me.ready) {
        this.lastKey = key;
        this.client.send({ t: 'ready', value: true });
        return;
      }
      const allOccupied = st.lobby.every((s) => s.occupied);
      const allReady = st.lobby.every((s) => !s.occupied || s.isBot || s.ready);
      if (st.you === st.hostIndex && allOccupied && allReady) {
        this.lastKey = key;
        this.client.send({ t: 'start' });
      }
      return;
    }
    this.awaitingTrap = false;
    if (st.phase === 'select') {
      if (st.picks !== null) this.problems.push('выбор карт раскрыт до разыгровки');
      const key = `select:${st.round}:${st.submitted[st.you]}`;
      if (key === this.lastKey || !st.hand.length || st.submitted[st.you]) return;
      this.lastKey = key;
      const cards = st.hand.map((id) => ({ id, cost: this.costOf(st, id) })).sort((a, b) => a.cost - b.cost);
      const chosen: string[] = [];
      let total = 0;
      for (const c of cards) {
        if (total + c.cost <= st.energyPerRound) {
          chosen.push(c.id);
          total += c.cost;
        }
      }
      if (chosen.length === 0 && cards.length > 0) chosen.push(cards[0].id);
      this.client.send({ t: 'select', cardIds: chosen });
      return;
    }
    if (st.phase === 'trap_place') {
      if (!st.activeTrap || st.activeTrap.playerIndex !== st.you) return;
      const key = `trap:${st.round}:${st.activeTrap.cardId}:${st.activeTrap.remaining}:${st.traps.length}`;
      if (this.trapKey === key) return;
      this.trapKey = key;
      this.trapCandidates = candidateTrapCells(st);
      this.nextTrap();
      return;
    }
    if (st.phase === 'position') {
      const me = st.players[st.you];
      if (!me?.alive || st.positionChosen[st.you]) return;
      const key = `position:${st.round}:${st.positionChosen[st.you]}`;
      if (key === this.lastKey) return;
      this.lastKey = key;
      const tiers = ['close', 'mid', 'far', 'side'] as const;
      this.client.send({ t: 'position', tier: tiers[(st.round + st.you) % tiers.length] });
    }
  }
}

const servers: GameServerHandle[] = [];
const clients: TestClient[] = [];

async function boot(timings: Partial<Timings> = FAST): Promise<{ game: GameServerHandle; port: number }> {
  const game = createGameServer({
    timings,
    logger: { log: () => undefined, warn: () => undefined, error: () => undefined },
  });
  servers.push(game);
  const port = await game.listen(0, '127.0.0.1');
  return { game, port };
}

async function connect(port: number): Promise<TestClient> {
  const c = await TestClient.connect(port);
  clients.push(c);
  return c;
}

afterEach(async () => {
  for (const c of clients.splice(0)) c.terminate();
  for (const s of servers.splice(0)) await s.close();
});

describe('сервер: лобби и матч', () => {
  it('4 живых клиента играют полный матч до конца, скрытая информация не утекает', async () => {
    const { game, port } = await boot({ ...FAST, select: 4000, trap: 4000, position: 4000 });

    const c1 = await connect(port);
    c1.send({ t: 'create', name: 'Алекс' });
    const w1 = await c1.waitFor('welcome');
    expect(w1.you).toBe(0);
    expect(w1.code).toMatch(/^[A-Z2-9]{4}$/);

    const humans: TestClient[] = [c1];
    const names = ['Алекс', 'Борис', 'Вика', 'Глеб'];
    for (const [i, name] of ['Борис', 'Вика', 'Глеб'].entries()) {
      const c = await connect(port);
      c.send({ t: 'join', code: w1.code, name });
      const w = await c.waitFor('welcome');
      expect(w.you).toBe(i + 1);
      humans.push(c);
    }
    const players = humans.map((c, i) => new AutoPlayer(c, names[i]));

    const finals = await Promise.all(humans.map((c) => c.waitFor('state', (m) => m.state.phase === 'match_over', 25000)));

    for (const f of finals) {
      expect(f.state.phase).toBe('match_over');
      expect(f.state.picks).not.toBeNull();
    }
    const winners = new Set(finals.map((f) => f.state.winnerTeam));
    expect(winners.size).toBe(1);
    expect([0, 1, null]).toContain([...winners][0]);

    const room = game.rooms.get(w1.code)!;
    expect(room.match?.phase).toBe('match_over');
    expect(room.match?.winnerTeam).toBe([...winners][0]);
    expect(room.match!.round).toBeLessThanOrEqual(room.match!.maxRounds);
    for (const p of players) expect(p.problems).toEqual([]);

    // В разыгровках не должно быть чужих ловушек
    let resolutions = 0;
    for (const [i, c] of humans.entries()) {
      const myTeam = i < 2 ? 0 : 1;
      for (const m of c.all) {
        if (m.t !== 'resolution') continue;
        resolutions += 1;
        for (const rec of m.steps) {
          expect(rec.snapshot.traps.every((t) => t.ownerTeam === myTeam)).toBe(true);
        }
      }
    }
    expect(resolutions).toBeGreaterThan(0);
  });

  it('лобби: права хоста, боты, реванш и возврат в лобби', async () => {
    const { game, port } = await boot({ ...FAST, select: 250, trap: 250, position: 250 });
    const host = await connect(port);
    host.send({ t: 'create', name: 'Хозяин' });
    const w = await host.waitFor('welcome');
    const guest = await connect(port);
    guest.send({ t: 'join', code: w.code, name: 'Гость' });
    const wg = await guest.waitFor('welcome');
    expect(wg.you).toBe(1);

    // Гость не может начинать матч и управлять слотами
    guest.send({ t: 'start' });
    expect((await guest.waitFor('error')).message).toContain('Только хост');
    guest.send({ t: 'setBot', slot: 2, isBot: true });
    expect((await guest.waitFor('error')).message).toContain('Только хост');

    // Хост не может занять ботом слот живого игрока
    host.send({ t: 'setBot', slot: 1, isBot: true });
    expect((await host.waitFor('error')).message).toContain('занят');
    host.send({ t: 'setBot', slot: 2, isBot: true });
    await host.waitFor('state', (m) => m.state.lobby?.[2].isBot === true);
    host.send({ t: 'setBot', slot: 3, isBot: true });
    await host.waitFor('state', (m) => m.state.lobby?.[3].isBot === true);

    // Пока не все готовы — старт невозможен
    host.send({ t: 'start' });
    expect((await host.waitFor('error')).message).toContain('Не все игроки готовы');

    const hostPlayer = new AutoPlayer(host, 'Хозяин');
    const guestPlayer = new AutoPlayer(guest, 'Гость');

    // Старт произойдёт автоматически, когда оба нажмут «Готов»
    const started = await host.waitFor('state', (m) => m.state.phase === 'select');
    expect(started.state.round).toBe(1);
    expect(started.state.players.map((p) => p.isBot)).toEqual([false, false, true, true]);
    expect(started.state.players.map((p) => p.name)).toEqual(['Хозяин', 'Гость', 'Бот 3', 'Бот 4']);
    expect(started.state.hand).toHaveLength(5);
    expect(started.state.picks).toBeNull();

    const over = await host.waitFor('state', (m) => m.state.phase === 'match_over', 25000);
    expect([0, 1, null]).toContain(over.state.winnerTeam);
    await guest.waitFor('state', (m) => m.state.phase === 'match_over', 25000);
    for (const p of [hostPlayer, guestPlayer]) expect(p.problems).toEqual([]);

    // Реванш может начать только хост
    guest.send({ t: 'rematch' });
    expect((await guest.waitFor('error')).message).toContain('Только хост');
    host.send({ t: 'rematch' });
    const rematch = await host.waitFor('state', (m) => m.state.phase === 'select');
    expect(rematch.state.round).toBe(1);
    expect(rematch.state.players.every((p) => p.alive && p.chain.durability === 10)).toBe(true);

    const over2 = await host.waitFor('state', (m) => m.state.phase === 'match_over', 25000);
    expect(over2.state.phase).toBe('match_over');

    // Возврат в лобби — автоигроков выключаем, чтобы они не начали новый матч
    hostPlayer.disable();
    guestPlayer.disable();
    host.send({ t: 'toLobby' });
    // ждём именно новое лобби (со старыми ботами в слотах 3–4), а не старые сообщения лобби из очереди
    const lobby = await host.waitFor(
      'state',
      (m) => m.state.phase === 'lobby' && m.state.lobby?.[3].isBot === true && m.state.lobby?.[0].ready === false,
    );
    expect(lobby.state.lobby?.map((s) => s.occupied)).toEqual([true, true, true, true]);
    expect(lobby.state.lobby?.map((s) => s.isBot)).toEqual([false, false, true, true]);
    expect(lobby.state.lobby?.[0].ready).toBe(false);
    expect(lobby.state.lobby?.[0].isHost).toBe(true);
    expect(game.rooms.get(w.code)?.match).toBeNull();

    // После возврата в лобби снова можно управлять слотами
    host.send({ t: 'setBot', slot: 1, isBot: false });
    expect((await host.waitFor('error')).message).toContain('нет бота');
    host.send({ t: 'setBot', slot: 2, isBot: false });
    const lobby2 = await host.waitFor('state', (m) => m.state.lobby?.[2].occupied === false);
    expect(lobby2.state.lobby?.[2].isBot).toBe(false);
  });

  it('реконнект по токену и подключение к идущему матчу вместо бота', async () => {
    // Никто не ходит (таймеры и боты с большими задержками) — матч стоит в фазе выбора 1-го раунда
    const { game, port } = await boot({ select: 60000, trap: 60000, position: 60000, botDelay: 60000 });
    const host = await connect(port);
    host.send({ t: 'create', name: 'Хозяин' });
    const w = await host.waitFor('welcome');
    for (const slot of [1, 2, 3]) {
      host.send({ t: 'setBot', slot, isBot: true });
      await host.waitFor('state', (m) => m.state.lobby?.[slot].isBot === true);
    }
    host.send({ t: 'ready', value: true });
    host.send({ t: 'start' });
    const first = await host.waitFor('state', (m) => m.state.phase === 'select');
    expect(first.state.round).toBe(1);
    const room = game.rooms.get(w.code)!;

    // Обрыв соединения — слот сохраняется за игроком
    host.terminate();
    await new Promise((r) => setTimeout(r, 30));
    expect(room.slots[0].token).toBe(w.token);
    expect(room.slots[0].connected).toBe(false);
    expect(room.match).not.toBeNull();

    // Реконнект с токеном возвращает руку и управление
    const back = await connect(port);
    back.send({ t: 'join', code: w.code, name: 'Хозяин', token: w.token });
    const w2 = await back.waitFor('welcome');
    expect(w2.you).toBe(0);
    expect(w2.token).toBe(w.token);
    const st = await back.waitFor('state');
    expect(st.state.you).toBe(0);
    expect(st.state.phase).toBe('select');
    expect(st.state.hand).toHaveLength(5);
    expect(room.slots[0].connected).toBe(true);

    // Новые игроки занимают слоты ботов в идущем матче
    const newcomers: TestClient[] = [];
    for (const [i, name] of ['Новичок', 'Второй', 'Третий'].entries()) {
      const c = await connect(port);
      c.send({ t: 'join', code: w.code, name });
      const wc = await c.waitFor('welcome');
      expect(wc.you).toBe(i + 1);
      const sc = await c.waitFor('state');
      expect(sc.state.players[wc.you].isBot).toBe(false);
      expect(sc.state.players[wc.you].name).toBe(name);
      expect(sc.state.hand).toHaveLength(5);
      newcomers.push(c);
    }

    // Мест больше нет
    const extra = await connect(port);
    extra.send({ t: 'join', code: w.code, name: 'Лишний' });
    expect((await extra.waitFor('error')).message).toContain('свободных мест нет');

    // Явный выход из матча превращает слот в бота, и его может занять новый игрок
    newcomers[0].send({ t: 'leave' });
    await newcomers[0].waitFor('left');
    expect(room.slots[1].isBot).toBe(true);
    expect(room.match!.players[1].isBot).toBe(true);

    const replacement = await connect(port);
    replacement.send({ t: 'join', code: w.code, name: 'Замена' });
    const wr = await replacement.waitFor('welcome');
    expect(wr.you).toBe(1);
    const sr = await replacement.waitFor('state');
    expect(sr.state.players[1].isBot).toBe(false);
    expect(sr.state.players[1].name).toBe('Замена');
  });

  it('таймауты: бездействие игрока приводит к автовыбору и завершению матча', async () => {
    const { port } = await boot({ select: 60, trap: 60, position: 60, botDelay: 5, hold: 10, resolutionScale: 0.005 });
    // Только хост-человек, остальные — боты; человек ничего не нажимает
    const host = await connect(port);
    host.send({ t: 'create', name: 'Соня' });
    expect((await host.waitFor('welcome')).you).toBe(0);
    for (const slot of [1, 2, 3]) host.send({ t: 'setBot', slot, isBot: true });
    host.send({ t: 'ready', value: true });
    host.send({ t: 'start' });
    const over = await host.waitFor('state', (m) => m.state.phase === 'match_over', 15000);
    expect(over.state.phase).toBe('match_over');
    // Хост ни разу не отправлял выбор — за него играли таймауты (автовыбор)
    expect(host.all.some((m) => m.t === 'resolution')).toBe(true);
    // В лобби/бою игрок не получал ошибок
    expect(host.all.some((m) => m.t === 'error')).toBe(false);
  });

  it('heartbeat: сервер шлёт ping и не рвёт живое соединение', async () => {
    const { port } = await boot({ ...FAST, heartbeatInterval: 25 });
    const c = await connect(port);
    // Переживаем несколько циклов heartbeat (клиент ws автоматически отвечает pong на ping-кадры)
    await new Promise((r) => setTimeout(r, 140));
    c.send({ t: 'ping' });
    expect((await c.waitFor('pong')).t).toBe('pong');
    // Соединение по-прежнему работоспособно: можно создать комнату
    c.send({ t: 'create', name: 'Хартбит' });
    expect((await c.waitFor('welcome')).you).toBe(0);
  });

  it('пользовательские карты хоста попадают в пул матча и рассылаются игрокам', async () => {
    const { port } = await boot({ select: 60000, trap: 60000, position: 60000, botDelay: 60000 });
    const host = await connect(port);
    host.send({
      t: 'create',
      name: 'Мододел',
      customCards: [
        { id: 'super_bolt', name: 'Супер-молния', type: 'attack', cost: 1, effects: { self: { attack_boost: 5 } } },
        { id: 'broken', name: '', effects: {} },
        { id: 'Bad Id', name: 'x', effects: {} },
      ],
    });
    expect((await host.waitFor('welcome')).you).toBe(0);
    for (const slot of [1, 2, 3]) host.send({ t: 'setBot', slot, isBot: true });
    host.send({ t: 'ready', value: true });
    host.send({ t: 'start' });
    const st = await host.waitFor('state', (m) => m.state.phase === 'select');
    expect(st.state.extraCards.map((c) => c.id)).toEqual(['super_bolt']);
    expect(st.state.extraCards[0].effects.self).toEqual({ attack_boost: 5 });
    // Комната использует пул с пользовательской картой
    const rules = [...st.state.players];
    expect(rules).toHaveLength(4);
  });
});




