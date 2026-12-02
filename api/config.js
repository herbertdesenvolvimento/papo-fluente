// Função serverless (Vercel e compatíveis) que expõe a configuração pública.
import { handleConfig } from '../lib/handlers.js';

export default function handler(req, res) {
  if (req.method !== 'GET') {
    res.status(405).json({ error: { code: 'method', message: 'Use GET.' } });
    return;
  }
  const r = handleConfig();
  for (const [k, v] of Object.entries(r.headers)) res.setHeader(k, v);
  res.status(r.status).json(r.body);
}
