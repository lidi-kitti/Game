// Сборка продакшен-сервера в dist-server/index.js (Node ESM, без TypeScript в рантайме).
// Внешние пакеты (ws) остаются в node_modules и подключаются во время работы.
import { build } from 'esbuild';
import { statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outFile = join(webRoot, 'dist-server', 'index.js');

await build({
  entryPoints: [join(webRoot, 'src', 'server', 'index.ts')],
  outfile: outFile,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  packages: 'external',
  legalComments: 'none',
  logLevel: 'warning',
});

const size = statSync(outFile).size;
console.log(`[build-server] dist-server/index.js — ${(size / 1024).toFixed(1)} КБ`);
