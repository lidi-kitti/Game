// Общие типы данных игры «Лоб в лоб». Используются и сервером, и клиентом.

export type ElementType = 'none' | 'fire' | 'water' | 'ice' | 'stone' | 'poison';
export type Emotion =
  | 'neutral'
  | 'angry'
  | 'happy'
  | 'confident'
  | 'scared'
  | 'burning'
  | 'frozen'
  | 'stone'
  | 'poison';
export type CardType = 'attack' | 'defense' | 'team_effect' | 'trap' | 'cleanse';
export type Collection = 'stone' | 'chain' | 'special';
export type Rarity = 'common' | 'uncommon' | 'rare' | 'epic';
export type PositionTier = 'close' | 'mid' | 'far' | 'side';
export type Phase = 'lobby' | 'select' | 'trap_place' | 'position' | 'resolving' | 'match_over';
export type TeamId = 0 | 1;

export interface TargetBlock {
  attack_boost?: number;
  attack_penalty?: number;
  size_boost?: number;
  dodge_boost?: number;
  speed_penalty?: number;
  speed_boost?: number;
  element?: ElementType;
  emotion?: Emotion;
  durability_boost?: number;
  defense_boost?: number;
  heal?: number;
  chain_penalty?: number;
  health_penalty?: number;
  poison?: number;
  damage?: number;
  [key: string]: unknown;
}

export interface TrapDef {
  effect_type?: string;
  value?: number;
  damage?: number;
  type?: string;
  on_attacked?: { attacker_attack_penalty?: number };
  [key: string]: unknown;
}

export interface CardEffects {
  self?: TargetBlock;
  ally?: TargetBlock;
  enemies?: TargetBlock;
  aoe?: { enemy_chain_damage?: number; self_chain_damage?: number };
  transfer_defense?: { amount: number };
  swap_positions?: boolean;
  cleanse?: { radius?: number; clear_statuses?: boolean };
  trap?: TrapDef;
  [key: string]: unknown;
}

export interface CardDef {
  id: string;
  name: string;
  type: CardType;
  collection: Collection;
  description: string;
  icon: string;
  effects: CardEffects;
  rarity: Rarity;
  cost: number;
}

// ---------------------------------------------------------------------------
// Геометрия поля
// ---------------------------------------------------------------------------

export const GRID_COLS = 10;
export const GRID_ROWS = 5;
export const CELL = 64;
export const FIELD_W = GRID_COLS * CELL; // 640
export const FIELD_H = GRID_ROWS * CELL; // 320
export const TRAP_RADIUS_CELLS = 1; // ловушка срабатывает в своей или соседней клетке

export interface Vec {
  x: number;
  y: number;
}

export interface Cell {
  x: number;
  y: number;
}

/** Домашние позиции камней (центры клеток). 0,1 — команда 0 (слева), 2,3 — команда 1 (справа). */
export const HOME_POS: readonly Vec[] = [
  { x: 160, y: 96 },
  { x: 160, y: 224 },
  { x: 480, y: 96 },
  { x: 480, y: 224 },
];

/** Смещение цепи относительно домашней позиции камня (цепь всегда позади камня). */
export const CHAIN_OFFSET: readonly Vec[] = [
  { x: -64, y: 0 },
  { x: -64, y: 0 },
  { x: 64, y: 0 },
  { x: 64, y: 0 },
];

export const ENERGY_PER_ROUND = 3;
export const ROUND_HAND_SIZE = 5;
/** Лимит раундов: если никто не потерял все цепи, побеждает команда с большей суммой прочности цепей. */
export const MAX_ROUNDS = 16;
export const BASE_ATTACK = 5;
export const BASE_SPEED = 1.0;
export const BASE_CHAIN_DURABILITY = 10;
/** Индексы зеркальных противников: 0↔2, 1↔3. */
export const MIRROR = [2, 3, 0, 1];
export const DEFAULT_NICK = 'Игрок';

export const TIER_INFO: Record<PositionTier, { name: string; desc: string; icon: string }> = {
  close: { name: 'Ближе', desc: 'Ваша атака +25%', icon: '⚔️' },
  mid: { name: 'Центр', desc: 'Без бонусов и штрафов', icon: '⚖️' },
  far: { name: 'Дальше', desc: 'Входящий урон по вашей цепи −25%', icon: '🛡️' },
  side: { name: 'Сбоку', desc: '+15% шанс уклонения', icon: '💨' },
};

export const ELEMENT_INFO: Record<ElementType, { name: string; icon: string }> = {
  none: { name: '—', icon: '' },
  fire: { name: 'Огонь', icon: '🔥' },
  water: { name: 'Вода', icon: '💧' },
  ice: { name: 'Лёд', icon: '❄️' },
  stone: { name: 'Камень', icon: '🪨' },
  poison: { name: 'Яд', icon: '☠️' },
};

export const EMOTION_COLORS: Record<Emotion, string> = {
  neutral: '#bfc7d9',
  angry: '#f25940',
  happy: '#f2d95a',
  confident: '#f2cf4a',
  scared: '#9aa7d6',
  burning: '#ff7a2f',
  frozen: '#73bfff',
  stone: '#9c9488',
  poison: '#7ad95c',
};

export const EMOTION_FACES: Record<Emotion, string> = {
  neutral: '•_•',
  angry: '>_<',
  happy: '^_^',
  confident: '^_^',
  scared: 'O_O',
  burning: '>_<',
  frozen: '-.-',
  stone: 'o_o',
  poison: 'x_x',
};

export const TYPE_INFO: Record<CardType, { name: string; color: string; icon: string }> = {
  attack: { name: 'Атака', color: '#f27a4a', icon: '⚔️' },
  defense: { name: 'Защита', color: '#66b8ff', icon: '🛡️' },
  team_effect: { name: 'Команда', color: '#c480ff', icon: '🤝' },
  trap: { name: 'Ловушка', color: '#8fe05f', icon: '🪤' },
  cleanse: { name: 'Очищение', color: '#7ff2dc', icon: '✨' },
};

export const COLLECTION_INFO: Record<Collection, string> = {
  stone: 'Камень',
  chain: 'Цепь',
  special: 'Спец.',
};

export const RARITY_INFO: Record<Rarity, { name: string; color: string }> = {
  common: { name: 'Обычная', color: '#9aa7b8' },
  uncommon: { name: 'Необычная', color: '#6fd66f' },
  rare: { name: 'Редкая', color: '#5fa8ff' },
  epic: { name: 'Эпическая', color: '#d98cff' },
};

// ---------------------------------------------------------------------------
// Состояние боя
// ---------------------------------------------------------------------------

export interface StoneState {
  attackPower: number;
  attackSpeed: number;
  element: ElementType;
  emotion: Emotion;
  dodgeChance: number;
  pos: Vec;
}

export interface ChainState {
  durability: number;
  maxDurability: number;
  defense: number;
  intact: boolean;
}

export interface StatusState {
  poison: number;
  stun: number;
}

export interface PlayerState {
  index: number;
  team: TeamId;
  name: string;
  isBot: boolean;
  alive: boolean;
  stone: StoneState;
  chain: ChainState;
  statuses: StatusState;
  positionTier: PositionTier;
}

export type TrapEffectType =
  | 'chain_damage'
  | 'damage'
  | 'attack_reduce'
  | 'slow'
  | 'poison'
  | 'stun'
  | 'tripwire';

export interface TrapState {
  id: string;
  ownerIndex: number;
  ownerTeam: TeamId;
  effectType: TrapEffectType;
  value: number;
  cell: Cell;
  cardId: string;
}

export interface TrapQueueItem {
  playerIndex: number;
  cardId: string;
}

export interface MatchState {
  seed: number;
  rngState: number;
  round: number;
  maxRounds: number;
  phase: Phase;
  energy: number;
  players: PlayerState[];
  hands: Record<number, string[]>;
  picks: Record<number, string[]>;
  submitted: Record<number, boolean>;
  traps: TrapState[];
  nextTrapId: number;
  trapQueue: TrapQueueItem[];
  positions: Record<number, PositionTier>;
  positionChosen: Record<number, boolean>;
  winnerTeam: TeamId | null;
  pool: CardDef[];
  cardsById: Record<string, CardDef>;
}

// ---------------------------------------------------------------------------
// Публичное (клиентское) представление
// ---------------------------------------------------------------------------

export interface PublicPlayer {
  index: number;
  team: TeamId;
  name: string;
  isBot: boolean;
  alive: boolean;
  connected: boolean;
  stone: StoneState;
  chain: ChainState;
  statuses: StatusState;
  positionTier: PositionTier;
}

export interface PublicTrap {
  id: string;
  ownerIndex: number;
  ownerTeam: TeamId;
  effectType: TrapEffectType;
  value: number;
  cell: Cell;
}

export interface TrapPlacementInfo {
  playerIndex: number;
  cardId: string;
  remaining: number;
}

export interface PublicState {
  round: number;
  maxRounds: number;
  phase: Phase;
  energyPerRound: number;
  players: PublicPlayer[];
  traps: PublicTrap[];
  activeTrap: TrapPlacementInfo | null;
  picks: Record<number, string[]> | null;
  submitted: Record<number, boolean>;
  positionChosen: Record<number, boolean>;
  winnerTeam: TeamId | null;
}

export type Step =
  | { kind: 'cards_revealed'; text: string }
  | { kind: 'card'; player: number; cardId: string; cardName: string; details: string[]; text: string }
  | {
      kind: 'reaction';
      team: TeamId;
      reaction: 'steam' | 'lava' | 'ice';
      targets: number[];
      details: string[];
      text: string;
    }
  | {
      kind: 'trap_triggered';
      trapId: string;
      ownerIndex: number;
      player: number;
      cell: Cell;
      effectType: TrapEffectType;
      details: string[];
      text: string;
    }
  | {
      kind: 'attack';
      attacker: number;
      target: number;
      dodged: boolean;
      raw: number;
      blocked: number;
      damage: number;
      text: string;
    }
  | { kind: 'stunned'; player: number; text: string }
  | { kind: 'status_tick'; player: number; status: 'poison'; damage: number; text: string }
  | { kind: 'chain_destroyed'; player: number; text: string }
  | { kind: 'next_round'; round: number; text: string }
  | { kind: 'match_over'; winnerTeam: TeamId | null; text: string };

export interface StepRecord {
  step: Step;
  snapshot: PublicState;
}

export interface LobbySlotView {
  index: number;
  name: string;
  occupied: boolean;
  isBot: boolean;
  connected: boolean;
  ready: boolean;
  team: TeamId;
  isHost: boolean;
  isYou: boolean;
}

/** Персональное состояние, которое сервер отправляет конкретному игроку. */
export interface PersonalState extends PublicState {
  code: string;
  you: number;
  hostIndex: number | null;
  hand: string[];
  myPick: string[];
  deadline: number | null;
  /** Серверное время (мс) на момент формирования состояния — для синхронизации таймера. */
  serverNow: number;
  phaseDurationMs: number;
  lobby: LobbySlotView[] | null;
  extraCards: CardDef[];
}

export interface ResolutionMessage {
  steps: StepRecord[];
  remainingMs: number;
  totalMs: number;
}
