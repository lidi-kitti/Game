// Дымовой тест продакшен-сборки: поднимает СОБРАННЫЙ сервер (dist-server/index.js + dist/) и прогоняет соло-матч с ботами.
// Запуск: npm run build && npm run smoke
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';

const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const serverEntry = join(webRoot, 'dist-server', 'index.js');
const port = Number(process.env.SMOKE_PORT ?? 8799);

if (!existsSync(serverEntry)) {
  console.error('SMOKE FAIL: нет dist-server/index.js — сначала выполните npm run build');
  process.exit(1);
}

const child = spawn(process.execPath, [serverEntry], {
  cwd: webRoot,
  env: {
    ...process.env,
    PORT: String(port),
    HOST: '127.0.0.1',
    SELECT_MS: '600',
    TRAP_MS: '600',
    POSITION_MS: '600',
    BOT_DELAY_MS: '25',
    RESOLUTION_SCALE: '0.03',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});

let serverLog = '';
child.stdout.on('data', (d) => (serverLog += String(d)));
child.stderr.on('data', (d) => (serverLog += String(d)));

function fail(message) {
  console.error('SMOKE FAIL:', message);
  if (serverLog) console.error('--- лог сервера ---\n' + serverLog);
  try {
    child.kill();
  } catch {
    /* ignore */
  }
  process.exit(1);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitHealth() {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/health`);
      if (res.ok) return await res.json();
    } catch {
      /* ещё не поднялся */
    }
    await sleep(150);
  }
  throw new Error('сервер не ответил на /health');
}

try {
  const health = await waitHealth();
  console.log('health:', JSON.stringify(health));

  const indexRes = await fetch(`http://127.0.0.1:${port}/`);
  const html = await indexRes.text();
  if (!indexRes.ok || !html.includes('<div id="root">')) throw new Error('index.html не отдаётся');
  const assetMatch = html.match(/src="(\/assets\/[^"]+\.js)"/);
  if (!assetMatch) throw new Error('в index.html нет ссылки на js-бандл');
  const jsRes = await fetch(`http://127.0.0.1:${port}${assetMatch[1]}`);
  const js = await jsRes.text();
  if (!jsRes.ok || js.length < 10000) throw new Error('js-бандл не отдаётся');
  console.log(`статика: index.html ${html.length} б, бандл ${js.length} б`);

  // OG-теги: сервер должен подставить реальный origin вместо __OG_ORIGIN__
  if (html.includes('__OG_ORIGIN__')) throw new Error('в index.html не подставлен origin для OG-тегов');
  const ogUrl = html.match(/property="og:url" content="([^"]+)"/)?.[1] ?? '';
  const ogImage = html.match(/property="og:image" content="([^"]+)"/)?.[1] ?? '';
  if (ogUrl !== `http://127.0.0.1:${port}/`) throw new Error(`неожиданный og:url: ${ogUrl}`);
  if (ogImage !== `http://127.0.0.1:${port}/og-image.png`) throw new Error(`неожиданный og:image: ${ogImage}`);
  try {
    const imgRes = await fetch(`http://127.0.0.1:${port}/og-image.png`);
    const imgType = imgRes.headers.get('content-type') ?? '';
    const img = await imgRes.arrayBuffer();
    if (!imgRes.ok || !imgType.startsWith('image/png') || img.byteLength < 5000) {
      throw new Error(`og-image.png не отдаётся как PNG (${imgRes.status}, ${imgType}, ${img.byteLength} б)`);
    }
    // Сигнатура PNG
    const sig = new Uint8Array(img.slice(0, 8));
    if (!(sig[0] === 0x89 && sig[1] === 0x50 && sig[2] === 0x4e && sig[3] === 0x47)) throw new Error('og-image.png повреждён');
    console.log(`og:image: ${img.byteLength} б, PNG, og:url=${ogUrl}`);
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('og-image.png')) throw err;
    throw new Error('og-image.png не найден: ' + (err instanceof Error ? err.message : String(err)));
  }

  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  await new Promise((res, rej) => {
    ws.once('open', res);
    ws.once('error', rej);
  });
  ws.send(JSON.stringify({ t: 'create', name: 'Смоук' }));

  let you = -1;
  let code = '';
  let phase = '';
  let rounds = 0;
  let resolutions = 0;
  let errors = 0;
  let done = false;
  const timeout = setTimeout(() => fail('матч не завершился за 25 секунд'), 25000);

  ws.on('message', (raw) => {
    const msg = JSON.parse(String(raw));
    if (msg.t === 'welcome') {
      you = msg.you;
      code = msg.code;
      ws.send(JSON.stringify({ t: 'setBot', slot: 1, isBot: true }));
      ws.send(JSON.stringify({ t: 'setBot', slot: 2, isBot: true }));
      ws.send(JSON.stringify({ t: 'setBot', slot: 3, isBot: true }));
      ws.send(JSON.stringify({ t: 'ready', value: true }));
      ws.send(JSON.stringify({ t: 'start' }));
    } else if (msg.t === 'error') {
      errors += 1;
      console.error('ошибка сервера:', msg.message);
    } else if (msg.t === 'resolution') {
      resolutions += 1;
    } else if (msg.t === 'state') {
      phase = msg.state.phase;
      if (process.env.SMOKE_DEBUG) console.log('state', phase, msg.state.round, 'submitted', JSON.stringify(msg.state.submitted), 'trap', JSON.stringify(msg.state.activeTrap));
      if (msg.state.round > rounds) rounds = msg.state.round;
      // Человек-«автоигрок»: выбирает самую дешёвую карту, позицию «центр», ловушки пропускает
      if (phase === 'select' && msg.state.hand.length > 0 && !msg.state.submitted[you]) {
        ws.send(JSON.stringify({ t: 'select', cardIds: [msg.state.hand[0]] }));
      } else if (phase === 'position' && msg.state.players[you]?.alive && !msg.state.positionChosen[you]) {
        ws.send(JSON.stringify({ t: 'position', tier: 'mid' }));
      } else if (phase === 'trap_place' && msg.state.activeTrap && msg.state.activeTrap.playerIndex === you) {
        ws.send(JSON.stringify({ t: 'skipTrap' }));
      } else if (phase === 'match_over' && !done) {
        done = true;
        clearTimeout(timeout);
        console.log(`матч завершён: комната ${code}, раундов ${rounds}, разыгровок ${resolutions}, победитель: команда ${msg.state.winnerTeam === null ? 'ничья' : msg.state.winnerTeam + 1}`);
        ws.close();
        child.kill();
        if (errors > 0) fail(`сервер вернул ошибок: ${errors}`);
        if (resolutions < 1) fail('не было ни одной разыгровки');
        console.log('SMOKE OK');
        process.exit(0);
      }
    }
  });
  ws.on('close', () => {
    if (!done) fail('соединение закрылось до конца матча');
  });
} catch (err) {
  fail(err instanceof Error ? err.message : String(err));
}

