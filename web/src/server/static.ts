// Раздача статики (собранный клиент из dist/) одним Node-процессом вместе с WebSocket.
// Для index.html подставляет реальный origin в OG-теги (og:url / og:image), чтобы ссылка красиво
// выглядела в Telegram/VK и других мессенджерах на любом домене.
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
};

/** Внешний адрес, по которому клиент обратился к серверу (за прокси Render/Railway и напрямую). */
function requestOrigin(req: IncomingMessage): string {
  const forwardedProto = String(req.headers['x-forwarded-proto'] ?? '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  const socketEncrypted = (req.socket as { encrypted?: boolean }).encrypted === true;
  const proto = forwardedProto === 'https' || forwardedProto === 'http' ? forwardedProto : socketEncrypted ? 'https' : 'http';
  const rawHost = String(req.headers['x-forwarded-host'] ?? req.headers.host ?? 'localhost')
    .split(',')[0]
    .trim();
  // В hostname допустимы только буквы, цифры, точка, дефис, двоеточие (порт) и скобки IPv6.
  const host = rawHost.replace(/[^a-zA-Z0-9.\-:[\]]/g, '');
  return `${proto}://${host || 'localhost'}`;
}

export function createStaticHandler(distDir: string) {
  const root = resolve(distDir);
  const indexFile = join(root, 'index.html');

  return (req: IncomingMessage, res: ServerResponse): void => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Method Not Allowed');
      return;
    }
    let pathname: string;
    try {
      pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname);
    } catch {
      res.writeHead(400);
      res.end('Bad Request');
      return;
    }

    let filePath = normalize(join(root, pathname));
    if (filePath !== root && !filePath.startsWith(root + sep)) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }

    let notFound = false;
    if (!existsSync(filePath) || statSync(filePath).isDirectory()) {
      if (extname(pathname) === '') {
        filePath = indexFile; // SPA fallback
      } else {
        notFound = true;
      }
    }
    if (notFound || !existsSync(filePath)) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }

    // index.html отдаём с подставленным origin для OG-тегов
    if (resolve(filePath) === resolve(indexFile)) {
      let html: string;
      try {
        html = readFileSync(indexFile, 'utf8').replaceAll('__OG_ORIGIN__', requestOrigin(req));
      } catch {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Internal Server Error');
        return;
      }
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-cache',
        'Content-Length': Buffer.byteLength(html),
      });
      if (req.method === 'HEAD') res.end();
      else res.end(html);
      return;
    }

    const ext = extname(filePath).toLowerCase();
    const isHashed = /[\\/]assets[\\/]/.test(filePath);
    const headers: Record<string, string> = {
      'Content-Type': MIME[ext] ?? 'application/octet-stream',
      'Cache-Control': isHashed ? 'public, max-age=31536000, immutable' : 'no-cache',
    };
    res.writeHead(200, headers);
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    createReadStream(filePath).pipe(res);
  };
}
