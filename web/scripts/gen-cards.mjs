// Генератор встроенных карт: читает JSON из ../cards (общий контент с Godot-версией)
// и пишет src/shared/cards.generated.ts. Запуск: npm run gen:cards
import { readdirSync, readFileSync, writeFileSync, statSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const webRoot = resolve(here, '..');
const cardsRoot = resolve(webRoot, '..', 'cards');
const outFile = join(webRoot, 'src', 'shared', 'cards.generated.ts');

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else if (name.endsWith('.json')) out.push(full);
  }
  return out;
}

const collectionByType = { attack: 'stone', defense: 'chain' };

const files = existsSync(cardsRoot) ? walk(cardsRoot).sort() : [];
const cards = [];
const seen = new Set();

for (const file of files) {
  const rel = relative(webRoot, file).replaceAll('\\', '/');
  let raw;
  try {
    raw = JSON.parse(readFileSync(file, 'utf8'));
  } catch (err) {
    console.warn(`[gen-cards] пропущен битый JSON: ${rel}: ${err.message}`);
    continue;
  }
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !raw.id) {
    console.warn(`[gen-cards] пропущен файл без id: ${rel}`);
    continue;
  }
  if (seen.has(raw.id)) {
    console.warn(`[gen-cards] дубликат id "${raw.id}" в ${rel} — пропущен`);
    continue;
  }
  seen.add(raw.id);
  const type = String(raw.type ?? 'attack').toLowerCase();
  cards.push({
    id: raw.id,
    name: raw.name ?? 'Без имени',
    type,
    collection: String(raw.collection ?? collectionByType[type] ?? 'special').toLowerCase(),
    description: raw.description ?? '',
    icon: raw.icon ?? '',
    effects: raw.effects ?? {},
    rarity: raw.rarity ?? 'common',
    cost: Number.isFinite(raw.cost) ? raw.cost : 0,
    _source: rel,
  });
}

const header = `// СГЕНЕРИРОВАНО scripts/gen-cards.mjs из ../cards/**.json — не редактировать вручную.\n// Обновите карты в Godot-папке cards/ и выполните: npm run gen:cards\n/* eslint-disable */\nexport const RAW_BUILTIN_CARDS: unknown[] = ${JSON.stringify(cards, null, 2)};\n`;
mkdirSync(dirname(outFile), { recursive: true });
writeFileSync(outFile, header, 'utf8');
console.log(`[gen-cards] карт: ${cards.length} → ${relative(webRoot, outFile)}`);
