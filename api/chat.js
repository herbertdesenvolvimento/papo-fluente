// Função serverless (Vercel e compatíveis) para a conversa com a tutora.
import { handleChat } from '../lib/handlers.js';

const MAX_BODY = 64 * 1024;

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: { code: 'method', message: 'Use POST.' } });
    return;
  }
  if (!String(req.headers['content-type'] || '').includes('application/json')) {
    res.status(415).json({ error: { code: 'content_type', message: 'Envie JSON.' } });
    return;
  }
  const length = Number(req.headers['content-length'] || 0);
  if (length > MAX_BODY) {
    res.status(413).json({ error: { code: 'too_large', message: 'Mensagem grande demais.' } });
    return;
  }
  let body = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      res.status(400).json({ error: { code: 'invalid_json', message: 'JSON inválido.' } });
      return;
    }
  }
  const fwd = req.headers['x-forwarded-for'];
  const ip = (typeof fwd === 'string' && fwd.split(',')[0].trim()) || req.socket?.remoteAddress || 'unknown';
  const r = await handleChat({ body, headers: req.headers, ip });
  for (const [k, v] of Object.entries(r.headers)) res.setHeader(k, v);
  res.status(r.status).json(r.body);
}
