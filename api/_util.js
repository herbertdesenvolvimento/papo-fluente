// Utilidades das funções serverless (Vercel). Arquivos com "_" não viram rota.
export const MAX_BODY = 64 * 1024;

export function clientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  return (typeof fwd === 'string' && fwd.split(',')[0].trim()) || req.socket?.remoteAddress || 'unknown';
}

/** Lê o corpo JSON (a Vercel às vezes entrega string). Devolve { body } ou { error: [status, code, msg] }. */
export function jsonBody(req) {
  if (!String(req.headers['content-type'] || '').includes('application/json')) return { error: [415, 'content_type', 'Envie JSON.'] };
  if (Number(req.headers['content-length'] || 0) > MAX_BODY) return { error: [413, 'too_large', 'Conteúdo grande demais.'] };
  let body = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      return { error: [400, 'invalid_json', 'JSON inválido.'] };
    }
  }
  return { body: body && typeof body === 'object' ? body : {} };
}

export function reply(res, r) {
  for (const [k, v] of Object.entries(r.headers || {})) res.setHeader(k, v);
  res.status(r.status).json(r.body);
}

export const fail = (res, status, code, message) => res.status(status).json({ error: { code, message } });
