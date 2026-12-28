// Запуск dev-режима: Vite (клиент, порт 5173) + tsx watch (сервер, порт 8787).
// Клиент проксирует /ws на сервер (см. vite.config.ts).
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const viteBin = join(webRoot, 'node_modules', 'vite', 'bin', 'vite.js');
const tsxCli = join(webRoot, 'node_modules', 'tsx', 'dist', 'cli.mjs');

if (!existsSync(viteBin) || !existsSync(tsxCli)) {
  console.error('Не найдены зависимости. Выполните: npm install');
  process.exit(1);
}

const env = { ...process.env, PORT: process.env.PORT ?? '8787' };
const children = [];

function run(label, args) {
  const child = spawn(process.execPath, args, { cwd: webRoot, env, stdio: 'inherit' });
  child.on('exit', (code) => {
    if (code !== 0 && code !== null) console.error(`[dev] ${label} завершился с кодом ${code}`);
    shutdown();
  });
  children.push(child);
  return child;
}

let stopping = false;
function shutdown() {
  if (stopping) return;
  stopping = true;
  for (const c of children) {
    try {
      if (process.platform === 'win32') spawn('taskkill', ['/pid', String(c.pid), '/T', '/F'], { stdio: 'ignore' });
      else c.kill('SIGTERM');
    } catch {
      /* ignore */
    }
  }
  setTimeout(() => process.exit(0), 300);
}

run('server', [tsxCli, 'watch', 'src/server/index.ts']);
run('client', [viteBin]);
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
