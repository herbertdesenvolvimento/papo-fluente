// Servidor Node sem dependências: entrega os arquivos de /public e a API.
// Uso: node server.js  (lê variáveis de ambiente e, se existir, o arquivo .env)

import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('.', import.meta.url));
const PUBLIC_DIR = resolve(ROOT, 'public');
const MAX_BODY = 64 * 1024;

loadDotEnv(join(ROOT, '.env'));
const { handleChat, handleConfig, handleDeleteAccount, handleMe, handleSite } = await import('./lib/handlers.js');
const { handleAdmin } = await import('./lib/admin.js');
const { publicConfig } = await import('./lib/config.js');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

// Libera a conexão com o Supabase configurado (login e dados da conta), além de *.supabase.co.
function supabaseOrigin() {
  try {
    return new URL(process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || '').origin;
  } catch {
    return '';
  }
}
const CONNECT_SRC = ["'self'", 'https://*.supabase.co', supabaseOrigin()].filter((v, i, a) => v && a.indexOf(v) === i).join(' ');

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'microphone=(self), camera=(), geolocation=()',
  'Content-Security-Policy':
    `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src ${CONNECT_SRC}; manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`,
};

function loadDotEnv(path) {
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
    if (!m || line.trim().startsWith('#')) continue;
    const value = m[2].replace(/^(['"])(.*)\1$/, '$2');
    if (process.env[m[1]] === undefined) process.env[m[1]] = value;
  }
}

function send(res, status, body, headers = {}) {
  const isJson = typeof body !== 'string' && !Buffer.isBuffer(body);
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    ...(isJson ? { 'Content-Type': MIME['.json'] } : {}),
    ...headers,
  });
  res.end(isJson ? JSON.stringify(body) : body);
}

function readBody(req) {
  return new Promise((resolveBody, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(Object.assign(new Error('too_large'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolveBody(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function clientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd) return fwd.split(',')[0].trim();
  return req.socket.remoteAddress || 'unknown';
}

async function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel.endsWith('/')) rel += 'index.html';
  const filePath = normalize(join(PUBLIC_DIR, rel));
  if (!filePath.startsWith(PUBLIC_DIR + sep) && filePath !== PUBLIC_DIR) {
    return send(res, 403, 'Proibido', { 'Content-Type': MIME['.txt'] });
  }
  try {
    const info = await stat(filePath);
    if (!info.isFile()) throw new Error('not file');
    const data = await readFile(filePath);
    const ext = extname(filePath);
    // Código e estilos sempre revalidados (evita misturar versões após atualizar);
    // só imagens ficam em cache por mais tempo.
    const cache = ['.png', '.svg', '.ico'].includes(ext) ? 'public, max-age=86400' : 'no-cache';
    send(res, 200, req.method === 'HEAD' ? '' : data, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': cache,
    });
  } catch {
    send(res, 404, 'Não encontrado', { 'Content-Type': MIME['.txt'] });
  }
}

const server = createServer(async (req, res) => {
  const started = Date.now();
  const url = new URL(req.url, 'http://localhost');
  // Log mínimo: sem corpo, sem cabeçalhos, sem chaves.
  res.on('finish', () => console.log(`${req.method} ${url.pathname} ${res.statusCode} ${Date.now() - started}ms`));
  try {
    if (url.pathname === '/api/config') {
      if (req.method !== 'GET') return send(res, 405, { error: { code: 'method', message: 'Use GET.' } });
      const r = await handleConfig();
      return send(res, r.status, r.body, r.headers);
    }
    if (url.pathname === '/api/chat') {
      if (req.method !== 'POST') return send(res, 405, { error: { code: 'method', message: 'Use POST.' } });
      if (!String(req.headers['content-type'] || '').includes('application/json')) {
        return send(res, 415, { error: { code: 'content_type', message: 'Envie JSON.' } });
      }
      let body;
      try {
        body = JSON.parse(await readBody(req));
      } catch (err) {
        if (err.status === 413) return send(res, 413, { error: { code: 'too_large', message: 'Mensagem grande demais.' } });
        return send(res, 400, { error: { code: 'invalid_json', message: 'JSON inválido.' } });
      }
      const r = await handleChat({ body, headers: req.headers, ip: clientIp(req) });
      return send(res, r.status, r.body, r.headers);
    }
    if (url.pathname === '/api/account') {
      if (req.method === 'GET') {
        const r = await handleMe({ headers: req.headers });
        return send(res, r.status, r.body, r.headers);
      }
      if (req.method !== 'DELETE') return send(res, 405, { error: { code: 'method', message: 'Use GET ou DELETE.' } });
      const r = await handleDeleteAccount({ headers: req.headers });
      return send(res, r.status, r.body, r.headers);
    }
    if (url.pathname === '/api/site' || (url.pathname === '/api/admin' && req.method === 'POST')) {
      if (req.method !== 'POST') return send(res, 405, { error: { code: 'method', message: 'Use POST.' } });
      if (!String(req.headers['content-type'] || '').includes('application/json')) {
        return send(res, 415, { error: { code: 'content_type', message: 'Envie JSON.' } });
      }
      let body;
      try {
        body = JSON.parse(await readBody(req));
      } catch (err) {
        if (err.status === 413) return send(res, 413, { error: { code: 'too_large', message: 'Conteúdo grande demais.' } });
        return send(res, 400, { error: { code: 'invalid_json', message: 'JSON inválido.' } });
      }
      const r =
        url.pathname === '/api/site'
          ? await handleSite({ body, headers: req.headers, ip: clientIp(req) })
          : await handleAdmin({ method: 'POST', body, headers: req.headers });
      return send(res, r.status, r.body, r.headers);
    }
    if (url.pathname === '/api/admin') {
      if (req.method !== 'GET') return send(res, 405, { error: { code: 'method', message: 'Use GET ou POST.' } });
      const r = await handleAdmin({ method: 'GET', query: Object.fromEntries(url.searchParams), headers: req.headers });
      return send(res, r.status, r.body, r.headers);
    }
    if (url.pathname.startsWith('/api/')) {
      return send(res, 404, { error: { code: 'not_found', message: 'Rota não encontrada.' } });
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Método não permitido');
    return await serveStatic(req, res, url.pathname);
  } catch {
    if (!res.headersSent) send(res, 500, { error: { code: 'internal', message: 'Erro interno no servidor.' } });
  }
});

const port = Number(process.env.PORT) || 3000;
server.listen(port, () => {
  const cfg = publicConfig();
  console.log(`Papo Fluente rodando em http://localhost:${port}`);
  console.log(cfg.mode === 'ai' ? `Modo IA: ${cfg.providerHost} / ${cfg.model}` : 'Modo demonstração local (nenhum provedor de IA configurado).');
});
