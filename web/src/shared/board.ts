// Геометрия арены: домашние позиции, тактические позиции, клетки сетки ловушек.
import {
  CELL,
  CHAIN_OFFSET,
  FIELD_H,
  FIELD_W,
  GRID_COLS,
  GRID_ROWS,
  HOME_POS,
  type Cell,
  type PositionTier,
  type Vec,
} from './types';

export function cloneVec(v: Vec): Vec {
  return { x: v.x, y: v.y };
}

export function homePos(index: number): Vec {
  const h = HOME_POS[index % 4];
  return { x: h.x, y: h.y };
}

export function chainPos(index: number): Vec {
  const i = index % 4;
  return { x: HOME_POS[i].x + CHAIN_OFFSET[i].x, y: HOME_POS[i].y + CHAIN_OFFSET[i].y };
}

export function enemyHomePos(index: number): Vec {
  return homePos((index + 2) % 4);
}

/** Смещение камня относительно домашней позиции для выбранного тактического положения. */
export function tierOffset(index: number, tier: PositionTier): Vec {
  const dirX = index < 2 ? 1 : -1;
  const row = index % 2; // 0 — верхний ряд, 1 — нижний
  switch (tier) {
    case 'close':
      return { x: 36 * dirX, y: 0 };
    case 'far':
      return { x: -36 * dirX, y: 0 };
    case 'side':
      return { x: 0, y: row === 0 ? 42 : -42 };
    default:
      return { x: 0, y: 0 };
  }
}

export function tierPosition(index: number, tier: PositionTier): Vec {
  const home = homePos(index);
  const off = tierOffset(index, tier);
  return {
    x: Math.min(FIELD_W - 24, Math.max(24, home.x + off.x)),
    y: Math.min(FIELD_H - 24, Math.max(24, home.y + off.y)),
  };
}

export function cellOfPos(pos: Vec): Cell {
  return {
    x: Math.min(GRID_COLS - 1, Math.max(0, Math.floor(pos.x / CELL))),
    y: Math.min(GRID_ROWS - 1, Math.max(0, Math.floor(pos.y / CELL))),
  };
}

export function cellCenter(cell: Cell): Vec {
  return { x: (cell.x + 0.5) * CELL, y: (cell.y + 0.5) * CELL };
}

export function inGrid(cell: Cell): boolean {
  return cell.x >= 0 && cell.y >= 0 && cell.x < GRID_COLS && cell.y < GRID_ROWS;
}

export function chebyshev(a: Cell, b: Cell): number {
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
}

export function dist(a: Vec, b: Vec): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function sameCell(a: Cell, b: Cell): boolean {
  return a.x === b.x && a.y === b.y;
}
