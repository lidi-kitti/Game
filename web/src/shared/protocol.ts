// Протокол WebSocket: сообщения клиент → сервер и сервер → клиент.
import type { Cell, PersonalState, PositionTier, ResolutionMessage } from './types';

export interface ClientCreate {
  t: 'create';
  name: string;
  customCards?: unknown[];
}
export interface ClientJoin {
  t: 'join';
  code: string;
  name: string;
  token?: string;
}

export type ClientMessage =
  | ClientCreate
  | ClientJoin
  | { t: 'leave' }
  | { t: 'setBot'; slot: number; isBot: boolean }
  | { t: 'ready'; value: boolean }
  | { t: 'start' }
  | { t: 'select'; cardIds: string[] }
  | { t: 'placeTrap'; cell: Cell }
  | { t: 'skipTrap' }
  | { t: 'position'; tier: PositionTier }
  | { t: 'rematch' }
  | { t: 'toLobby' }
  | { t: 'ping' };

export type ServerMessage =
  | { t: 'welcome'; code: string; you: number; token: string }
  | { t: 'state'; state: PersonalState }
  | ({ t: 'resolution' } & ResolutionMessage)
  | { t: 'toast'; message: string }
  | { t: 'error'; message: string }
  | { t: 'left' }
  | { t: 'pong' };

export function parseClientMessage(raw: string): ClientMessage | null {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof data !== 'object' || data === null) return null;
  const t = (data as { t?: unknown }).t;
  if (typeof t !== 'string') return null;
  return data as ClientMessage;
}
