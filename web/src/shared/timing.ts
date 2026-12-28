// Длительности шагов разыгровки. Общие для сервера (расчёт паузы до следующего раунда)
// и клиента (последовательное воспроизведение анимаций).
import type { Step, StepRecord } from './types';

const DURATIONS: Record<Step['kind'], number> = {
  cards_revealed: 1000,
  card: 750,
  reaction: 1000,
  trap_triggered: 800,
  attack: 950,
  stunned: 600,
  status_tick: 750,
  chain_destroyed: 1100,
  next_round: 1000,
  match_over: 800,
};

export function stepDuration(step: Step): number {
  return DURATIONS[step.kind] ?? 500;
}

export function totalDuration(steps: readonly StepRecord[]): number {
  let total = 0;
  for (const rec of steps) total += stepDuration(rec.step);
  return total;
}

/** Пауза после последнего шага, прежде чем сервер пришлёт состояние следующей фазы. */
export const RESOLUTION_HOLD_MS = 600;
