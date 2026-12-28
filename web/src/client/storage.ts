// Клиентское хранилище: ник, сессия, кастомизация камня, звук, пользовательские карты.
import { MAX_CUSTOM_CARDS, normalizeCard } from '../shared/cards';
import type { CardDef } from '../shared/types';

const SESSION_KEY = 'lvb_session_v1';
const NICK_KEY = 'lvb_nick_v1';
const CARDS_KEY = 'lvb_custom_cards_v1';
const LOOK_KEY = 'lvb_stone_look_v1';
const SOUND_KEY = 'lvb_sound_on_v1';

export interface StoredSession {
  code: string;
  token: string;
}

function readJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* приватный режим / переполнение — не критично */
  }
}

export function loadSession(): StoredSession | null {
  const data = readJson<StoredSession>(SESSION_KEY);
  if (data && typeof data.code === 'string' && typeof data.token === 'string') return data;
  return null;
}
export function saveSession(session: StoredSession | null): void {
  writeJson(SESSION_KEY, session);
}

export function loadNick(): string {
  try {
    return (localStorage.getItem(NICK_KEY) ?? '').slice(0, 16);
  } catch {
    return '';
  }
}
export function saveNick(nick: string): void {
  try {
    localStorage.setItem(NICK_KEY, nick.slice(0, 16));
  } catch {
    /* ignore */
  }
}

export function loadSoundOn(): boolean {
  try {
    return localStorage.getItem(SOUND_KEY) !== '0';
  } catch {
    return true;
  }
}
export function saveSoundOn(on: boolean): void {
  try {
    localStorage.setItem(SOUND_KEY, on ? '1' : '0');
  } catch {
    /* ignore */
  }
}

export interface StoneLook {
  customColor: boolean;
  color: string;
  glow: boolean;
  glowColor: string;
  size: number;
}

export const DEFAULT_LOOK: StoneLook = {
  customColor: false,
  color: '#9aa7d6',
  glow: false,
  glowColor: '#ffd45a',
  size: 1,
};

export function loadLook(): StoneLook {
  const data = readJson<Partial<StoneLook>>(LOOK_KEY);
  if (!data) return { ...DEFAULT_LOOK };
  return {
    customColor: !!data.customColor,
    color: typeof data.color === 'string' ? data.color : DEFAULT_LOOK.color,
    glow: !!data.glow,
    glowColor: typeof data.glowColor === 'string' ? data.glowColor : DEFAULT_LOOK.glowColor,
    size: typeof data.size === 'number' && data.size >= 0.6 && data.size <= 1.4 ? data.size : 1,
  };
}
export function saveLook(look: StoneLook): void {
  writeJson(LOOK_KEY, look);
}

/** Валидные пользовательские карты из localStorage. */
export function loadCustomCards(): CardDef[] {
  const raw = readJson<unknown[]>(CARDS_KEY);
  if (!Array.isArray(raw)) return [];
  const out: CardDef[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const { card } = normalizeCard(item);
    if (!card || seen.has(card.id)) continue;
    seen.add(card.id);
    out.push(card);
    if (out.length >= MAX_CUSTOM_CARDS) break;
  }
  return out;
}

export function saveCustomCards(cards: CardDef[]): void {
  writeJson(CARDS_KEY, cards.slice(0, MAX_CUSTOM_CARDS));
}
