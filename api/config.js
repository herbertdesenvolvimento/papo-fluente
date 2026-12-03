// Função serverless (Vercel e compatíveis) que expõe a configuração pública e as do site.
import { handleConfig } from '../lib/handlers.js';
import { fail, reply } from './_util.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') return fail(res, 405, 'method', 'Use GET.');
  reply(res, await handleConfig());
}
