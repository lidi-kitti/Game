// Авторитетный игровой сервер: комнаты, лобби, матчи, таймеры, боты, WebSocket.
import { randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer, type WebSocket } from 'ws';
import { aiChooseCards, aiChoosePosition, aiChooseTrapCell } from '../shared/ai';
import { homePos } from '../shared/board';
import { BUILTIN_CARDS, MAX_CUSTOM_CARDS, normalizeCard } from '../shared/cards';
import {
  alivePlayers,
  allPositionsChosen,
  choosePosition,
  createMatch,
  firstValidTrapCell,
  placeTrap,
  resolveRound,
  skipTrap,
  submitSelection,
  toPublicState,
  personalizeSteps,
} from '../shared/engine';
import {
  parseClientMessage,
  type ClientMessage,
  type ServerMessage,
} from '../shared/protocol';
import { totalDuration } from '../shared/timing';
import {
  BASE_ATTACK,
  BASE_CHAIN_DURABILITY,
  BASE_SPEED,
  type CardDef,
  type Cell,
  type LobbySlotView,
  type MatchState,
  type PersonalState,
  type PositionTier,
  type PublicPlayer,
  type PublicState,
  type PublicTrap,
  type StepRecord,
  type TeamId,
} from '../shared/types';
import { createStaticHandler } from './static';

export const MAX_PLAYERS = 4;
const WS_OPEN = 1;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 4;

export interface Timings {
  select: number;
  trap: number;
  position: number;
  botDelay: number;
  hold: number;
  emptyRoomTtl: number;
  cleanupInterval: number;
  maxRooms: number;
  /** Множитель длительности разыгровки (1 — боевой темп; в тестах можно ускорить). */
  resolutionScale: number;
  /** Период проверки живости WebSocket-соединений (ping/pong), мс. */
  heartbeatInterval: number;
}

export const DEFAULT_TIMINGS: Timings = {
  select: 30_000,
  trap: 15_000,
  position: 10_000,
  botDelay: 800,
  hold: 600,
  emptyRoomTtl: 120_000,
  cleanupInterval: 30_000,
  maxRooms: 500,
  resolutionScale: 1,
  heartbeatInterval: 25_000,
};

type LiveSocket = WebSocket & { isAlive?: boolean };

interface Slot {
  name: string;
  isBot: boolean;
  token: string | null;
  connected: boolean;
  ready: boolean;
}

interface ResolvingState {
  steps: StepRecord[];
  endsAt: number;
  totalMs: number;
  timer: NodeJS.Timeout;
}

interface Room {
  code: string;
  slots: Slot[];
  match: MatchState | null;
  customCards: CardDef[];
  phaseTimer: NodeJS.Timeout | null;
  botTimers: NodeJS.Timeout[];
  deadline: number | null;
  phaseDurationMs: number;
  resolving: ResolvingState | null;
  emptySince: number | null;
}

interface Session {
  ws: WebSocket;
  token: string;
  roomCode: string;
  slot: number;
}

export interface GameServerOptions {
  staticDir?: string;
  timings?: Partial<Timings>;
  logger?: Pick<Console, 'log' | 'warn' | 'error'>;
}

export interface GameServerHandle {
  httpServer: Server;
  wss: WebSocketServer;
  timings: Timings;
  rooms: Map<string, Room>;
  listen(port?: number, host?: string): Promise<number>;
  close(): Promise<void>;
}

function emptySlot(index: number): Slot {
  return { name: `Слот ${index + 1}`, isBot: false, token: null, connected: false, ready: false };
}

function teamOfSlot(index: number): TeamId {
  return index < 2 ? 0 : 1;
}

function sanitizeName(raw: unknown): string {
  const cleaned = String(raw ?? '')
    .replace(/[\u0000-\u001f\u007f<>]/g, '')
    .trim()
    .slice(0, 16);
  return cleaned || 'Игрок';
}

function sanitizeCustomCards(raw: unknown, log: Pick<Console, 'warn'>): CardDef[] {
  if (!Array.isArray(raw)) return [];
  const out: CardDef[] = [];
  const seen = new Set<string>();
  for (const item of raw.slice(0, MAX_CUSTOM_CARDS * 2)) {
    const { card, errors } = normalizeCard(item);
    if (!card) {
      log.warn('[cards] пользовательская карта отклонена:', errors.join('; '));
      continue;
    }
    if (seen.has(card.id)) continue;
    seen.add(card.id);
    out.push(card);
    if (out.length >= MAX_CUSTOM_CARDS) break;
  }
  return out;
}

function buildPool(customCards: CardDef[]): CardDef[] {
  const map = new Map<string, CardDef>();
  for (const c of BUILTIN_CARDS) map.set(c.id, c);
  for (const c of customCards) map.set(c.id, c);
  return [...map.values()];
}

/** Допустимость карты-ловушки: тип trap допустим только с блоком trap (иначе нечего ставить). */
function cardPoolValid(c: CardDef): boolean {
  return !(c.type === 'trap' && !c.effects.trap);
}

export function createGameServer(options: GameServerOptions = {}): GameServerHandle {
  const T: Timings = { ...DEFAULT_TIMINGS, ...(options.timings ?? {}) };
  const log = options.logger ?? console;
  const rooms = new Map<string, Room>();
  const sessions = new Map<string, Session>();

  // -------------------------------------------------------------------------
  // Отправка сообщений
  // -------------------------------------------------------------------------

  function send(ws: WebSocket, msg: ServerMessage): void {
    if (ws.readyState !== WS_OPEN) return;
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      /* сокет уже закрывается */
    }
  }

  function sendError(ws: WebSocket, message: string): void {
    send(ws, { t: 'error', message });
  }

  function sendErrorToSlot(room: Room, slot: number, message: string): void {
    const token = room.slots[slot]?.token;
    if (!token) return;
    const session = sessions.get(token);
    if (session && sessions.get(token) === session) sendError(session.ws, message);
  }

  function sendToastToSlot(room: Room, slot: number, message: string): void {
    const token = room.slots[slot]?.token;
    if (!token) return;
    const session = sessions.get(token);
    if (session) send(session.ws, { t: 'toast', message });
  }

  function broadcastToast(room: Room, message: string): void {
    for (const slot of room.slots) {
      if (slot.token) sendToastToSlot(room, room.slots.indexOf(slot), message);
    }
  }

  /** Хост — первый подключённый человек; если таких нет, первый человек в комнате (для реконнекта). */
  function hostIndex(room: Room): number | null {
    const online = room.slots.findIndex((s) => s.token !== null && s.connected);
    if (online >= 0) return online;
    const any = room.slots.findIndex((s) => s.token !== null);
    return any >= 0 ? any : null;
  }

  function humanConnected(room: Room, index: number): boolean {
    const slot = room.slots[index];
    if (slot.isBot) return true;
    return slot.token !== null && slot.connected;
  }

  function connectedSession(room: Room, index: number): Session | null {
    const token = room.slots[index]?.token;
    if (!token) return null;
    const session = sessions.get(token);
    if (!session || session.roomCode !== room.code || session.slot !== index) return null;
    return session.ws.readyState === WS_OPEN ? session : null;
  }

  // -------------------------------------------------------------------------
  // Персональное состояние
  // -------------------------------------------------------------------------

  function filterTraps(traps: PublicTrap[], team: TeamId): PublicTrap[] {
    return traps.filter((t) => t.ownerTeam === team).map((t) => ({ ...t, cell: { x: t.cell.x, y: t.cell.y } }));
  }

  function lobbySnapshot(room: Room): PublicState {
    const players: PublicPlayer[] = room.slots.map((s, i) => ({
      index: i,
      team: teamOfSlot(i),
      name: s.name,
      isBot: s.isBot,
      alive: false,
      connected: s.isBot || s.connected,
      stone: {
        attackPower: BASE_ATTACK,
        attackSpeed: BASE_SPEED,
        element: 'none',
        emotion: 'neutral',
        dodgeChance: 0,
        pos: homePos(i),
      },
      chain: { durability: BASE_CHAIN_DURABILITY, maxDurability: BASE_CHAIN_DURABILITY, defense: 0, intact: true },
      statuses: { poison: 0, stun: 0 },
      positionTier: 'mid',
    }));
    return {
      round: 0,
      maxRounds: 0,
      phase: 'lobby',
      energyPerRound: 0,
      players,
      traps: [],
      activeTrap: null,
      picks: null,
      submitted: {},
      positionChosen: {},
      winnerTeam: null,
    };
  }

  function personalState(room: Room, slotIndex: number): PersonalState {
    const team = teamOfSlot(slotIndex);
    const host = hostIndex(room);
    const base = {
      code: room.code,
      you: slotIndex,
      hostIndex: host,
      deadline: room.deadline,
      serverNow: Date.now(),
      phaseDurationMs: room.phaseDurationMs,
      extraCards: room.customCards,
    };
    const match = room.match;

    if (!match) {
      const lobby: LobbySlotView[] = room.slots.map((s, i) => ({
        index: i,
        name: s.name,
        occupied: s.token !== null || s.isBot,
        isBot: s.isBot,
        connected: s.isBot || s.connected,
        ready: s.ready,
        team: teamOfSlot(i),
        isHost: host === i,
        isYou: i === slotIndex,
      }));
      return { ...lobbySnapshot(room), ...base, hand: [], myPick: [], lobby };
    }

    const connectedMap = room.slots.map((_, i) => humanConnected(room, i));

    if (room.resolving) {
      const last = room.resolving.steps[room.resolving.steps.length - 1];
      const snap: PublicState = last ? last.snapshot : toPublicState(match, team);
      return {
        ...snap,
        ...base,
        phase: 'resolving',
        players: snap.players.map((p, i) => ({ ...p, connected: connectedMap[i] ?? true })),
        traps: filterTraps(snap.traps, team),
        deadline: room.resolving.endsAt,
        phaseDurationMs: room.resolving.totalMs,
        hand: [],
        myPick: snap.picks?.[slotIndex] ?? [],
        lobby: null,
      };
    }

    const pub = toPublicState(match, team);
    const player = match.players[slotIndex];
    const alive = !!player && player.alive && player.chain.intact;
    return {
      ...pub,
      ...base,
      players: pub.players.map((p, i) => ({ ...p, connected: connectedMap[i] ?? true })),
      hand: match.phase === 'select' && alive ? (match.hands[slotIndex] ?? []).slice() : [],
      myPick: (match.picks[slotIndex] ?? []).slice(),
      lobby: null,
    };
  }

  function broadcastState(room: Room): void {
    if (room.resolving) return;
    for (let i = 0; i < room.slots.length; i++) {
      const session = connectedSession(room, i);
      if (!session) continue;
      send(session.ws, { t: 'state', state: personalState(room, i) });
    }
  }

  function currentResolutionMessage(room: Room, slotIndex: number): ServerMessage | null {
    if (!room.resolving) return null;
    const team = teamOfSlot(slotIndex);
    const remainingMs = Math.max(0, room.resolving.endsAt - Date.now());
    return {
      t: 'resolution',
      steps: personalizeSteps(room.resolving.steps, team),
      remainingMs,
      totalMs: room.resolving.totalMs,
    };
  }

  // -------------------------------------------------------------------------
  // Таймеры и переходы фаз
  // -------------------------------------------------------------------------

  function clearPhase(room: Room): void {
    if (room.phaseTimer) {
      clearTimeout(room.phaseTimer);
      room.phaseTimer = null;
    }
    for (const t of room.botTimers) clearTimeout(t);
    room.botTimers = [];
  }

  function addBotTimer(room: Room, fn: () => void, delay: number): void {
    const t = setTimeout(fn, delay);
    t.unref?.();
    room.botTimers.push(t);
  }

  /** Планирует действия ботов в текущей фазе (не трогая дедлайн для людей). */
  function scheduleBotActions(room: Room): void {
    const m = room.match;
    if (!m || room.resolving) return;
    if (m.phase === 'select') {
      for (const p of alivePlayers(m)) {
        if (m.submitted[p.index] || !room.slots[p.index].isBot) continue;
        addBotTimer(
          room,
          () => {
            if (room.match !== m || m.phase !== 'select' || m.submitted[p.index] || !room.slots[p.index].isBot) return;
            actSelect(room, p.index, aiChooseCards(m, p.index));
          },
          T.botDelay + Math.random() * 150,
        );
      }
    } else if (m.phase === 'trap_place') {
      const head = m.trapQueue[0];
      if (head && room.slots[head.playerIndex].isBot) {
        addBotTimer(
          room,
          () => {
            if (room.match !== m || m.phase !== 'trap_place') return;
            const h = m.trapQueue[0];
            if (!h || !room.slots[h.playerIndex].isBot) return;
            botPlaceTrap(room);
          },
          T.botDelay + Math.random() * 150,
        );
      }
    } else if (m.phase === 'position') {
      for (const p of alivePlayers(m)) {
        if (m.positionChosen[p.index] || !room.slots[p.index].isBot) continue;
        addBotTimer(
          room,
          () => {
            if (room.match !== m || m.phase !== 'position' || m.positionChosen[p.index] || !room.slots[p.index].isBot) return;
            actPosition(room, p.index, aiChoosePosition(m, p.index));
          },
          T.botDelay + Math.random() * 150,
        );
      }
    }
  }

  /** Запускает текущую фазу матча: дедлайны, таймеры, боты и рассылку состояния. */
  function schedule(room: Room): void {
    clearPhase(room);
    const m = room.match;
    if (!m) {
      room.deadline = null;
      room.phaseDurationMs = 0;
      broadcastState(room);
      return;
    }
    const now = Date.now();
    if (m.phase === 'select') {
      room.phaseDurationMs = T.select;
      room.deadline = now + T.select;
      room.phaseTimer = setTimeout(() => onSelectTimeout(room), T.select);
    } else if (m.phase === 'trap_place') {
      room.phaseDurationMs = T.trap;
      room.deadline = now + T.trap;
      room.phaseTimer = setTimeout(() => onTrapTimeout(room), T.trap);
    } else if (m.phase === 'position') {
      room.phaseDurationMs = T.position;
      room.deadline = now + T.position;
      room.phaseTimer = setTimeout(() => onPositionTimeout(room), T.position);
    } else if (m.phase === 'match_over') {
      room.phaseDurationMs = 0;
      room.deadline = null;
    }
    room.phaseTimer?.unref?.();
    scheduleBotActions(room);
    broadcastState(room);
  }

  function onSelectTimeout(room: Room): void {
    const m = room.match;
    if (!m || m.phase !== 'select' || room.resolving) return;
    for (const p of alivePlayers(m)) {
      if (m.submitted[p.index]) continue;
      submitSelection(m, p.index, aiChooseCards(m, p.index));
    }
    if (m.phase !== 'select') schedule(room);
    else broadcastState(room);
  }

  function onTrapTimeout(room: Room): void {
    const m = room.match;
    if (!m || m.phase !== 'trap_place' || room.resolving) return;
    const head = m.trapQueue[0];
    if (head) {
      const cell = firstValidTrapCell(m, head.playerIndex);
      const res = cell ? placeTrap(m, head.playerIndex, cell) : skipTrap(m, head.playerIndex);
      if (!res.ok) skipTrap(m, head.playerIndex);
    }
    if (m.phase === 'trap_place' || m.phase === 'position') schedule(room);
  }

  function onPositionTimeout(room: Room): void {
    const m = room.match;
    if (!m || m.phase !== 'position' || room.resolving) return;
    for (const p of alivePlayers(m)) {
      if (!m.positionChosen[p.index]) choosePosition(m, p.index, 'mid');
    }
    if (allPositionsChosen(m)) resolveNow(room);
    else broadcastState(room);
  }

  function botPlaceTrap(room: Room): void {
    const m = room.match;
    if (!m || m.phase !== 'trap_place') return;
    const head = m.trapQueue[0];
    if (!head) return;
    const cell = aiChooseTrapCell(m, head.playerIndex);
    const res = cell ? placeTrap(m, head.playerIndex, cell) : skipTrap(m, head.playerIndex);
    if (!res.ok) skipTrap(m, head.playerIndex);
    if (m.phase === 'trap_place' || m.phase === 'position') schedule(room);
  }

  function resolveNow(room: Room): void {
    const m = room.match;
    if (!m || room.resolving) return;
    clearPhase(room);
    const steps = resolveRound(m);
    const totalMs = totalDuration(steps);
    const delay = Math.max(30, Math.round((totalMs + T.hold) * T.resolutionScale));
    const endsAt = Date.now() + delay;
    room.deadline = endsAt;
    room.phaseDurationMs = delay;

    const timer = setTimeout(() => {
      if (room.resolving?.timer !== timer) return;
      room.resolving = null;
      room.deadline = null;
      if (rooms.get(room.code) === room) schedule(room);
    }, delay);
    timer.unref?.();
    room.resolving = { steps, endsAt, totalMs, timer };

    for (let i = 0; i < room.slots.length; i++) {
      const session = connectedSession(room, i);
      if (!session) continue;
      const msg = currentResolutionMessage(room, i);
      if (msg) send(session.ws, msg);
    }
  }

  // -------------------------------------------------------------------------
  // Действия игроков
  // -------------------------------------------------------------------------

  function actSelect(room: Room, slot: number, cardIds: string[]): boolean {
    const m = room.match;
    if (!m || m.phase !== 'select') {
      sendErrorToSlot(room, slot, 'Сейчас нельзя выбирать карты');
      return false;
    }
    const res = submitSelection(m, slot, cardIds);
    if (!res.ok) {
      sendErrorToSlot(room, slot, res.error);
      return false;
    }
    if (m.phase !== 'select') schedule(room);
    else broadcastState(room);
    return true;
  }

  function actPlaceTrap(room: Room, slot: number, cell: Cell): boolean {
    const m = room.match;
    if (!m || m.phase !== 'trap_place') {
      sendErrorToSlot(room, slot, 'Сейчас нельзя ставить ловушку');
      return false;
    }
    const res = placeTrap(m, slot, cell);
    if (!res.ok) {
      sendErrorToSlot(room, slot, res.error);
      return false;
    }
    if (m.phase === 'trap_place' || m.phase === 'position') schedule(room);
    return true;
  }

  function actSkipTrap(room: Room, slot: number): boolean {
    const m = room.match;
    if (!m || m.phase !== 'trap_place') {
      sendErrorToSlot(room, slot, 'Сейчас нельзя пропустить ловушку');
      return false;
    }
    const res = skipTrap(m, slot);
    if (!res.ok) {
      sendErrorToSlot(room, slot, res.error);
      return false;
    }
    if (m.phase === 'trap_place' || m.phase === 'position') schedule(room);
    return true;
  }

  function actPosition(room: Room, slot: number, tier: PositionTier): boolean {
    const m = room.match;
    if (!m || m.phase !== 'position') {
      sendErrorToSlot(room, slot, 'Сейчас нельзя выбирать позицию');
      return false;
    }
    const res = choosePosition(m, slot, tier);
    if (!res.ok) {
      sendErrorToSlot(room, slot, res.error);
      return false;
    }
    if (allPositionsChosen(m)) resolveNow(room);
    else broadcastState(room);
    return true;
  }

  function startMatch(room: Room): void {
    const pool = buildPool(room.customCards).filter(cardPoolValid);
    room.match = createMatch({
      players: room.slots.map((s) => ({ name: s.name, isBot: s.isBot })),
      cards: pool,
    });
    for (const t of room.botTimers) clearTimeout(t);
    room.botTimers = [];
    log.log(`[room ${room.code}] матч начат: ${room.slots.map((s) => s.name + (s.isBot ? ' (бот)' : '')).join(', ')}`);
    schedule(room);
  }

  function backToLobby(room: Room): void {
    if (room.resolving) {
      clearTimeout(room.resolving.timer);
      room.resolving = null;
    }
    clearPhase(room);
    room.match = null;
    room.deadline = null;
    room.phaseDurationMs = 0;
    room.emptySince = null;
    for (const s of room.slots) {
      if (s.token !== null) {
        s.ready = false;
        s.connected = sessions.get(s.token)?.ws.readyState === WS_OPEN;
      } else if (s.isBot) {
        s.ready = true;
      }
    }
    broadcastState(room);
  }

  function destroyRoom(room: Room): void {
    clearPhase(room);
    if (room.resolving) {
      clearTimeout(room.resolving.timer);
      room.resolving = null;
    }
    for (const s of room.slots) {
      if (s.token) {
        const session = sessions.get(s.token);
        if (session && session.roomCode === room.code) sessions.delete(s.token);
      }
    }
    rooms.delete(room.code);
    log.log(`[room ${room.code}] комната закрыта`);
  }

  function anyHumanConnected(room: Room): boolean {
    return room.slots.some((s) => s.token !== null && sessions.get(s.token)?.ws.readyState === WS_OPEN);
  }

  function newRoomCode(): string {
    for (let attempt = 0; attempt < 1000; attempt++) {
      let code = '';
      const bytes = randomBytes(CODE_LENGTH);
      for (let i = 0; i < CODE_LENGTH; i++) code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
      if (!rooms.has(code)) return code;
    }
    throw new Error('Не удалось сгенерировать код комнаты');
  }

  function newToken(): string {
    return randomBytes(18).toString('base64url');
  }

  // -------------------------------------------------------------------------
  // Обработка сообщений
  // -------------------------------------------------------------------------

  function attachSession(ws: WebSocket, room: Room, slotIndex: number, token: string): Session {
    const prev = sessions.get(token);
    const session: Session = { ws, token, roomCode: room.code, slot: slotIndex };
    sessions.set(token, session);
    if (prev && prev.ws !== ws && prev.ws.readyState === WS_OPEN) {
      // Старое соединение с тем же токеном закрываем, не помечая слот отключённым.
      try {
        prev.ws.close(4001, 'Сессия открыта в другой вкладке');
      } catch {
        /* ignore */
      }
    }
    return session;
  }

  function handleCreate(ws: WebSocket, msg: Extract<ClientMessage, { t: 'create' }>): Session | null {
    if (rooms.size >= T.maxRooms) {
      sendError(ws, 'Сервер перегружен, попробуйте позже');
      return null;
    }
    const code = newRoomCode();
    const token = newToken();
    const name = sanitizeName(msg.name);
    const customCards = sanitizeCustomCards(msg.customCards, log);
    const room: Room = {
      code,
      slots: [{ name, isBot: false, token, connected: true, ready: false }, emptySlot(1), emptySlot(2), emptySlot(3)],
      match: null,
      customCards,
      phaseTimer: null,
      botTimers: [],
      deadline: null,
      phaseDurationMs: 0,
      resolving: null,
      emptySince: null,
    };
    rooms.set(code, room);
    const session = attachSession(ws, room, 0, token);
    send(ws, { t: 'welcome', code, you: 0, token });
    broadcastState(room);
    log.log(`[room ${code}] создана игроком ${name}`);
    return session;
  }

  function handleJoin(ws: WebSocket, msg: Extract<ClientMessage, { t: 'join' }>): Session | null {
    const code = String(msg.code ?? '').trim().toUpperCase();
    const room = rooms.get(code);
    if (!room) {
      sendError(ws, 'Комната не найдена — проверьте код');
      return null;
    }
    const rawToken = typeof msg.token === 'string' && msg.token.length > 0 ? msg.token : null;

    // Возврат в свою комнату по токену
    if (rawToken) {
      const slotIdx = room.slots.findIndex((s) => s.token === rawToken);
      if (slotIdx >= 0) {
        const session = attachSession(ws, room, slotIdx, rawToken);
        const slot = room.slots[slotIdx];
        slot.connected = true;
        slot.isBot = false;
        if (room.match) {
          room.match.players[slotIdx].isBot = false;
          room.match.players[slotIdx].name = slot.name;
        }
        room.emptySince = null;
        send(ws, { t: 'welcome', code, you: slotIdx, token: rawToken });
        if (room.resolving) {
          const resMsg = currentResolutionMessage(room, slotIdx);
          if (resMsg) send(ws, resMsg);
          // персональное состояние пришлём после окончания разыгровки; для UI — текущее
          send(ws, { t: 'state', state: personalState(room, slotIdx) });
        } else {
          broadcastState(room);
        }
        return session;
      }
    }

    // Новый игрок: в лобби — в свободный слот, в идущем матче — на место бота
    let slotIdx = -1;
    if (!room.match) slotIdx = room.slots.findIndex((s) => s.token === null && !s.isBot);
    else slotIdx = room.slots.findIndex((s) => s.isBot);
    if (slotIdx < 0) {
      sendError(ws, room.match ? 'Матч уже идёт, свободных мест нет' : 'Комната заполнена');
      return null;
    }

    const token = newToken();
    const name = sanitizeName(msg.name);
    const wasBotSlot = room.slots[slotIdx].isBot;
    room.slots[slotIdx] = { name, isBot: false, token, connected: true, ready: room.match !== null };
    room.emptySince = null;
    if (room.match) {
      room.match.players[slotIdx].name = name;
      room.match.players[slotIdx].isBot = false;
    }
    const session = attachSession(ws, room, slotIdx, token);
    send(ws, { t: 'welcome', code, you: slotIdx, token });
    if (room.resolving) {
      const resMsg = currentResolutionMessage(room, slotIdx);
      if (resMsg) send(ws, resMsg);
      send(ws, { t: 'state', state: personalState(room, slotIdx) });
    } else {
      broadcastState(room);
    }
    if (wasBotSlot) broadcastToast(room, `${name} занял место бота (слот ${slotIdx + 1})`);
    log.log(`[room ${code}] ${name} вошёл в слот ${slotIdx + 1}${wasBotSlot ? ' (вместо бота)' : ''}`);
    return session;
  }

  function handleLeave(session: Session): void {
    const isCurrent = sessions.get(session.token) === session;
    if (isCurrent) sessions.delete(session.token);
    const room = rooms.get(session.roomCode);
    if (!room) return;
    const slot = room.slots[session.slot];
    if (!slot || slot.token !== session.token) return;

    if (!room.match) {
      room.slots[session.slot] = emptySlot(session.slot);
      if (room.slots.every((s) => s.token === null)) {
        destroyRoom(room);
        return;
      }
      broadcastState(room);
    } else {
      // В бою место ушедшего занимает бот
      slot.token = null;
      slot.isBot = true;
      slot.connected = true;
      slot.ready = true;
      const p = room.match.players[session.slot];
      p.isBot = true;
      p.name = slot.name;
      if (!anyHumanConnected(room)) {
        destroyRoom(room);
        return;
      }
      broadcastToast(room, `${slot.name} покинул бой — за него играет бот`);
      if (room.resolving) {
        broadcastState(room);
      } else {
        scheduleBotActions(room);
        broadcastState(room);
      }
    }
  }

  function handleDisconnect(session: Session): void {
    if (sessions.get(session.token) !== session) return; // сессия уже заменена новым подключением
    sessions.delete(session.token);
    const room = rooms.get(session.roomCode);
    if (!room) return;
    const slot = room.slots[session.slot];
    if (!slot || slot.token !== session.token) return;

    // Слот сохраняется за игроком (можно переподключиться по токену из sessionStorage).
    slot.connected = false;
    if (!room.match) slot.ready = false;
    if (!anyHumanConnected(room)) room.emptySince = Date.now();
    if (!room.resolving) broadcastState(room);
  }

  function handleMessage(ws: WebSocket, session: Session | null, msg: ClientMessage): Session | null {
    if (msg.t === 'ping') {
      send(ws, { t: 'pong' });
      return session;
    }
    if (msg.t === 'create') return handleCreate(ws, msg);
    if (msg.t === 'join') return handleJoin(ws, msg);

    if (!session) {
      sendError(ws, 'Сначала создайте комнату или войдите по коду');
      return null;
    }
    const room = rooms.get(session.roomCode);
    if (!room || room.slots[session.slot]?.token !== session.token) {
      sendError(ws, 'Сессия неактивна — войдите в комнату заново');
      return null;
    }
    const slot = session.slot;

    switch (msg.t) {
      case 'leave': {
        handleLeave(session);
        send(ws, { t: 'left' });
        return null;
      }
      case 'setBot': {
        if (room.match) {
          sendError(ws, 'Менять ботов можно только в лобби');
          break;
        }
        if (hostIndex(room) !== slot) {
          sendError(ws, 'Только хост может управлять слотами');
          break;
        }
        const idx = Number(msg.slot);
        if (!Number.isInteger(idx) || idx < 0 || idx >= MAX_PLAYERS) {
          sendError(ws, 'Неверный слот');
          break;
        }
        if (msg.isBot === true) {
          if (room.slots[idx].token !== null) {
            sendError(ws, 'Слот занят игроком');
            break;
          }
          room.slots[idx] = { name: `Бот ${idx + 1}`, isBot: true, token: null, connected: true, ready: true };
        } else {
          if (!room.slots[idx].isBot) {
            sendError(ws, `В слоте ${idx + 1} нет бота`);
            break;
          }
          room.slots[idx] = emptySlot(idx);
        }
        broadcastState(room);
        break;
      }
      case 'ready': {
        if (room.match) break;
        if (room.slots[slot].token === null) break;
        room.slots[slot].ready = msg.value === true;
        broadcastState(room);
        break;
      }
      case 'start': {
        if (room.match) {
          sendError(ws, 'Матч уже идёт');
          break;
        }
        if (hostIndex(room) !== slot) {
          sendError(ws, 'Только хост может начать матч');
          break;
        }
        if (room.slots.some((s) => s.token === null && !s.isBot)) {
          sendError(ws, 'Заполните все 4 слота игроками или ботами');
          break;
        }
        if (room.slots.some((s) => s.token !== null && !s.ready)) {
          sendError(ws, 'Не все игроки готовы');
          break;
        }
        startMatch(room);
        break;
      }
      case 'select': {
        const ids = Array.isArray(msg.cardIds) ? msg.cardIds.filter((x): x is string => typeof x === 'string') : [];
        actSelect(room, slot, ids);
        break;
      }
      case 'placeTrap': {
        const c = msg.cell as Partial<Cell> | null | undefined;
        if (!c || typeof c.x !== 'number' || typeof c.y !== 'number' || !Number.isFinite(c.x) || !Number.isFinite(c.y)) {
          sendError(ws, 'Некорректная клетка');
          break;
        }
        actPlaceTrap(room, slot, { x: Math.floor(c.x), y: Math.floor(c.y) });
        break;
      }
      case 'skipTrap': {
        actSkipTrap(room, slot);
        break;
      }
      case 'position': {
        const tier = msg.tier;
        if (tier !== 'close' && tier !== 'mid' && tier !== 'far' && tier !== 'side') {
          sendError(ws, 'Неизвестная позиция');
          break;
        }
        actPosition(room, slot, tier);
        break;
      }
      case 'rematch': {
        if (!room.match || room.match.phase !== 'match_over' || room.resolving) {
          sendError(ws, 'Реванш доступен только после окончания матча');
          break;
        }
        if (hostIndex(room) !== slot) {
          sendError(ws, 'Только хост может начать реванш');
          break;
        }
        startMatch(room);
        break;
      }
      case 'toLobby': {
        if (!room.match || room.match.phase !== 'match_over' || room.resolving) {
          sendError(ws, 'Вернуться в лобби можно только после окончания матча');
          break;
        }
        if (hostIndex(room) !== slot) {
          sendError(ws, 'Только хост может вернуть комнату в лобби');
          break;
        }
        backToLobby(room);
        break;
      }
      default:
        sendError(ws, 'Неизвестное действие');
    }
    return session;
  }

  // -------------------------------------------------------------------------
  // HTTP + WebSocket
  // -------------------------------------------------------------------------

  const staticHandler = options.staticDir ? createStaticHandler(options.staticDir) : null;

  const httpServer: Server = createServer((req: IncomingMessage, res: ServerResponse) => {
    if (req.url === '/health' || req.url?.startsWith('/health?')) {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: true, rooms: rooms.size, players: sessions.size }));
      return;
    }
    if (!staticHandler) {
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Лоб в лоб: сервер запущен. Клиент не собран (npm run build) — в dev-режиме откройте Vite-адрес.');
      return;
    }
    staticHandler(req, res);
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });

  httpServer.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    let pathname = '';
    try {
      pathname = new URL(req.url ?? '/', 'http://localhost').pathname;
    } catch {
      socket.destroy();
      return;
    }
    if (pathname !== '/ws') {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
  });

  // Keep-alive: периодический ping не даёт прокси хостинга закрыть простаивающее соединение
  // и позволяет отсечь «мёртвые» сокеты, которые не ответили pong.
  const heartbeat = setInterval(() => {
    for (const client of wss.clients) {
      const ws = client as LiveSocket;
      if (ws.isAlive === false) {
        try {
          ws.terminate();
        } catch {
          /* ignore */
        }
        continue;
      }
      ws.isAlive = false;
      try {
        ws.ping();
      } catch {
        /* ignore */
      }
    }
  }, T.heartbeatInterval);
  heartbeat.unref?.();

  wss.on('connection', (ws: WebSocket) => {
    let session: Session | null = null;
    const live = ws as LiveSocket;
    live.isAlive = true;
    ws.on('pong', () => {
      live.isAlive = true;
    });
    ws.on('message', (data) => {
      live.isAlive = true;
      const msg = parseClientMessage(String(data));
      if (!msg) {
        sendError(ws, 'Некорректное сообщение');
        return;
      }
      try {
        session = handleMessage(ws, session, msg);
      } catch (err) {
        log.error('[server] ошибка обработки сообщения:', err);
        sendError(ws, 'Внутренняя ошибка сервера');
      }
    });
    ws.on('close', () => {
      if (session) handleDisconnect(session);
    });
    ws.on('error', () => {
      /* ошибки сокета не роняют сервер */
    });
  });

  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const room of [...rooms.values()]) {
      if (!anyHumanConnected(room)) {
        if (room.emptySince === null) room.emptySince = now;
        if (now - room.emptySince > T.emptyRoomTtl) destroyRoom(room);
      } else {
        room.emptySince = null;
      }
    }
  }, T.cleanupInterval);
  cleanupTimer.unref?.();

  return {
    httpServer,
    wss,
    timings: T,
    rooms,
    listen(port = 8787, host = '0.0.0.0'): Promise<number> {
      return new Promise((resolvePromise, reject) => {
        httpServer.once('error', reject);
        httpServer.listen(port, host, () => {
          const addr = httpServer.address();
          const actual = typeof addr === 'object' && addr ? addr.port : port;
          resolvePromise(actual);
        });
      });
    },
    close(): Promise<void> {
      clearInterval(cleanupTimer);
      clearInterval(heartbeat);
      for (const room of [...rooms.values()]) destroyRoom(room);
      for (const ws of wss.clients) {
        try {
          ws.terminate();
        } catch {
          /* ignore */
        }
      }
      return new Promise((resolvePromise) => {
        wss.close(() => {
          httpServer.close(() => resolvePromise());
          // если сервер не слушал — close всё равно завершит callback
        });
      });
    },
  };
}

