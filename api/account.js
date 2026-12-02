// Função serverless (Vercel e compatíveis): apagar a própria conta.
import { handleDeleteAccount } from '../lib/handlers.js';

export default async function handler(req, res) {
  if (req.method !== 'DELETE') {
    res.status(405).json({ error: { code: 'method', message: 'Use DELETE.' } });
    return;
  }
  const r = await handleDeleteAccount({ headers: req.headers });
  for (const [k, v] of Object.entries(r.headers)) res.setHeader(k, v);
  res.status(r.status).json(r.body);
}
