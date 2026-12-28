// Детерминированный ГПСЧ (mulberry32) с состоянием в объекте — одинаково работает на сервере и в тестах.

export interface RngHolder {
  rngState: number;
}

export function nextRandom(holder: RngHolder): number {
  holder.rngState = (holder.rngState + 0x6d2b79f5) | 0;
  let t = holder.rngState;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function randInt(holder: RngHolder, maxExclusive: number): number {
  return Math.floor(nextRandom(holder) * maxExclusive);
}

export function shuffle<T>(holder: RngHolder, items: readonly T[]): T[] {
  const arr = items.slice();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(nextRandom(holder) * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/** Случайная выборка без повторов. */
export function sample<T>(holder: RngHolder, items: readonly T[], count: number): T[] {
  return shuffle(holder, items).slice(0, Math.min(count, items.length));
}
