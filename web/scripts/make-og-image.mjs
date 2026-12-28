// Генерация OG-превью 1200×630 для ссылок в мессенджерах: SVG → PNG (public/og-image.png).
// Требует один раз установить рендерер: npm i --no-save @resvg/resvg-js && node scripts/make-og-image.mjs
// Шрифты берутся из системных (Windows: Arial Black + Segoe UI); на других ОС можно указать свои пути.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';

const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const publicDir = join(webRoot, 'public');
mkdirSync(publicDir, { recursive: true });

const W = 1200;
const H = 630;

function chainLinks(cx, y, color, count = 10) {
  const w = 11;
  const gap = 5;
  const total = count * w + (count - 1) * gap;
  const x0 = cx - total / 2;
  let out = '';
  for (let i = 0; i < count; i++) {
    out += `<rect x="${(x0 + i * (w + gap)).toFixed(1)}" y="${y}" width="${w}" height="20" rx="4.5" fill="${color}"/>`;
  }
  return out;
}

function stone(cx, cy, r, fill, face, faceSize = 58) {
  return `
    <ellipse cx="${cx - r * 0.32}" cy="${cy - r * 0.36}" rx="${r * 0.38}" ry="${r * 0.22}" fill="#ffffff" fill-opacity="0.3" transform="rotate(-28 ${cx - r * 0.32} ${cy - r * 0.36})"/>
    <circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#${fill})" stroke="#1a2437" stroke-width="7"/>
    <text x="${cx}" y="${cy + faceSize * 0.34}" text-anchor="middle" font-family="Arial Black" font-weight="900" font-size="${faceSize}" fill="#152030" fill-opacity="0.9">${face}</text>`;
}

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <radialGradient id="glowTeal" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="#3ec6d0" stop-opacity="0.4"/>
      <stop offset="1" stop-color="#3ec6d0" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="glowWarm" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="#ff9a5c" stop-opacity="0.36"/>
      <stop offset="1" stop-color="#ff9a5c" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="titleGrad" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#ffffff"/>
      <stop offset="0.55" stop-color="#b9e6ec"/>
      <stop offset="1" stop-color="#4fb3c3"/>
    </linearGradient>
    <radialGradient id="stoneA" cx="0.34" cy="0.28" r="0.82">
      <stop offset="0" stop-color="#e8edf9"/>
      <stop offset="0.55" stop-color="#9aa7d6"/>
      <stop offset="1" stop-color="#4b5575"/>
    </radialGradient>
    <radialGradient id="stoneB" cx="0.34" cy="0.28" r="0.82">
      <stop offset="0" stop-color="#ffc6ad"/>
      <stop offset="0.55" stop-color="#ff8a66"/>
      <stop offset="1" stop-color="#a83a28"/>
    </radialGradient>
    <linearGradient id="linkGrad" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#ffe6ae"/>
      <stop offset="1" stop-color="#d39a44"/>
    </linearGradient>
    <pattern id="grid" width="60" height="63" patternUnits="userSpaceOnUse">
      <path d="M 60 0 L 0 0 0 63" fill="none" stroke="#ffffff" stroke-opacity="0.045" stroke-width="1"/>
    </pattern>
    <filter id="soft" x="-50%" y="-50%" width="200%" height="200%">
      <feGaussianBlur stdDeviation="12"/>
    </filter>
    <filter id="soft6" x="-50%" y="-50%" width="200%" height="200%">
      <feGaussianBlur stdDeviation="5"/>
    </filter>
  </defs>

  <rect width="${W}" height="${H}" fill="#0b1018"/>
  <ellipse cx="120" cy="30" rx="640" ry="430" fill="url(#glowTeal)"/>
  <ellipse cx="1100" cy="80" rx="560" ry="440" fill="url(#glowWarm)"/>
  <rect width="${W}" height="${H}" fill="url(#grid)"/>

  <!-- Бейдж сверху -->
  <rect x="64" y="58" width="318" height="44" rx="22" fill="#3ec6d0" fill-opacity="0.14" stroke="#3ec6d0" stroke-opacity="0.6" stroke-width="1.5"/>
  <text x="223" y="87" text-anchor="middle" font-family="Segoe UI" font-weight="700" font-size="19" letter-spacing="2.5" fill="#93ebf2">ОНЛАЙН · 2×2 · БЕСПЛАТНО</text>

  <!-- Заголовок с мягким свечением -->
  <text x="60" y="232" font-family="Arial Black" font-weight="900" font-size="112" letter-spacing="1" fill="#3ec6d0" fill-opacity="0.45" filter="url(#soft)">ЛОБ В ЛОБ</text>
  <text x="60" y="232" font-family="Arial Black" font-weight="900" font-size="112" letter-spacing="1" fill="url(#titleGrad)">ЛОБ В ЛОБ</text>

  <text x="64" y="300" font-family="Segoe UI" font-weight="700" font-size="31" fill="#eef3fa">Камень — атака, цепь — защита.</text>
  <text x="64" y="344" font-family="Segoe UI" font-weight="400" font-size="26" fill="#a7b8cf">Разрушь цепи врагов. Сохрани свои.</text>

  <!-- Фишки возможностей -->
  <g font-family="Segoe UI" font-weight="700" font-size="20">
    <rect x="64" y="392" width="134" height="44" rx="22" fill="#ffc857" fill-opacity="0.14" stroke="#ffc857" stroke-opacity="0.55" stroke-width="1.5"/>
    <text x="131" y="421" text-anchor="middle" fill="#ffe0a0">3 энергии</text>
    <rect x="210" y="392" width="210" height="44" rx="22" fill="#c480ff" fill-opacity="0.14" stroke="#c480ff" stroke-opacity="0.55" stroke-width="1.5"/>
    <text x="315" y="421" text-anchor="middle" fill="#e6ccff">Реакции стихий</text>
    <rect x="432" y="392" width="126" height="44" rx="22" fill="#8fe05f" fill-opacity="0.13" stroke="#8fe05f" stroke-opacity="0.55" stroke-width="1.5"/>
    <text x="495" y="421" text-anchor="middle" fill="#c9f5b0">Ловушки</text>
    <rect x="570" y="392" width="88" height="44" rx="22" fill="#5fb0ff" fill-opacity="0.13" stroke="#5fb0ff" stroke-opacity="0.55" stroke-width="1.5"/>
    <text x="614" y="421" text-anchor="middle" fill="#c4e0ff">Боты</text>
  </g>

  <text x="64" y="560" font-family="Segoe UI" font-weight="400" font-size="23" fill="#8194ad">Онлайн-дуэль в браузере — просто откройте ссылку</text>

  <!-- Правая часть: два камня и цепь -->
  <ellipse cx="940" cy="540" rx="270" ry="26" fill="#000000" fill-opacity="0.4" filter="url(#soft)"/>
  <ellipse cx="940" cy="310" rx="330" ry="230" fill="url(#glowWarm)" fill-opacity="0.55"/>

  <!-- Цепь между камнями -->
  <g fill="none" stroke-width="9">
    <ellipse cx="896" cy="310" rx="20" ry="13" stroke="url(#linkGrad)" transform="rotate(-14 896 310)"/>
    <ellipse cx="940" cy="310" rx="20" ry="13" stroke="#f3cf8a" transform="rotate(14 940 310)"/>
    <ellipse cx="984" cy="310" rx="20" ry="13" stroke="url(#linkGrad)" transform="rotate(-14 984 310)"/>
  </g>
  <polygon points="940,232 947,254 969,261 947,268 940,290 933,268 911,261 933,254" fill="#ffd45a"/>
  <polygon points="940,232 947,254 969,261 947,268 940,290 933,268 911,261 933,254" fill="#ffd45a" filter="url(#soft6)" fill-opacity="0.6"/>

  ${stone(790, 310, 104, 'stoneA', '&gt;_&lt;', 54)}
  ${stone(1088, 310, 104, 'stoneB', '^_^', 58)}

  <!-- Полоски цепей и подписи команд -->
  ${chainLinks(790, 452, '#6fd08a')}
  ${chainLinks(1088, 452, '#ffb15c')}
  <text x="790" y="514" text-anchor="middle" font-family="Segoe UI" font-weight="700" font-size="25" fill="#6fbcff">Команда 1</text>
  <text x="1088" y="514" text-anchor="middle" font-family="Segoe UI" font-weight="700" font-size="25" fill="#ffab73">Команда 2</text>
</svg>
`;

const svgPath = join(publicDir, 'og-image.svg');
const pngPath = join(publicDir, 'og-image.png');
writeFileSync(svgPath, svg, 'utf8');

const fontDir = process.env.OG_FONT_DIR ?? 'C:\\Windows\\Fonts';
const fontFiles = ['ariblk.ttf', 'segoeuib.ttf', 'seguisb.ttf', 'segoeui.ttf']
  .map((f) => join(fontDir, f))
  .filter((f) => existsSync(f));
if (fontFiles.length === 0) {
  console.error('Не найдены шрифты (ariblk.ttf / segoeui*.ttf). Укажите каталог шрифтов в OG_FONT_DIR.');
  process.exit(1);
}

const resvg = new Resvg(svg, {
  fitTo: { mode: 'width', value: W },
  font: { fontFiles, loadSystemFonts: false, defaultFontFamily: 'Segoe UI' },
});
const png = resvg.render().asPng();
writeFileSync(pngPath, png);
// Проверка, что SVG не остался без текста из-за шрифтов (простая эвристика размера)
console.log(`[og] ${pngPath}: ${(png.length / 1024).toFixed(1)} КБ, шрифты: ${fontFiles.map((f) => f.split(/[\\/]/).pop()).join(', ')}`);
