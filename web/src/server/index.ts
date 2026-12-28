// Точка входа продакшен-сервера: раздаёт собранный клиент (dist/) и WebSocket на одном порту.
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createGameServer, DEFAULT_TIMINGS, type Timings } from './server';

const here = dirname(fileURLToPath(import.meta.url));
// Сервер запускается либо из src/server/index.ts (dev), либо из dist-server/index.js (prod-бандл).
const distCandidates = [resolve(here, '../dist'), resolve(here, '../../dist')];
const distDir = distCandidates.find((dir) => existsSync(resolve(dir, 'index.html'))) ?? distCandidates[0];
const hasClient = existsSync(resolve(distDir, 'index.html'));

function envNumber(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : fallback;
}

const timings: Partial<Timings> = {
  select: envNumber('SELECT_MS', DEFAULT_TIMINGS.select),
  trap: envNumber('TRAP_MS', DEFAULT_TIMINGS.trap),
  position: envNumber('POSITION_MS', DEFAULT_TIMINGS.position),
  botDelay: envNumber('BOT_DELAY_MS', DEFAULT_TIMINGS.botDelay),
  resolutionScale: Number(process.env.RESOLUTION_SCALE ?? DEFAULT_TIMINGS.resolutionScale) || 1,
};

const port = envNumber('PORT', 8787);
const host = process.env.HOST ?? '0.0.0.0';

const game = createGameServer({ staticDir: hasClient ? distDir : undefined, timings });

const actualPort = await game.listen(port, host);
console.log(`[server] «Лоб в лоб» запущен: http://localhost:${actualPort}  (WebSocket: ws://localhost:${actualPort}/ws)`);
if (!hasClient) {
  console.log('[server] Внимание: клиент не собран (нет dist/index.html). Выполните `npm run build` или используйте `npm run dev`.');
}

let closing = false;
async function shutdown(): Promise<void> {
  if (closing) return;
  closing = true;
  console.log('\n[server] остановка…');
  await game.close();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
