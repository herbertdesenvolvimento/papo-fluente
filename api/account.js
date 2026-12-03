// Função serverless: plano e uso da conta (GET) e apagar a própria conta (DELETE).
import { handleDeleteAccount, handleMe } from '../lib/handlers.js';
import { fail, reply } from './_util.js';

export default async function handler(req, res) {
  if (req.method === 'GET') return reply(res, await handleMe({ headers: req.headers }));
  if (req.method === 'DELETE') return reply(res, await handleDeleteAccount({ headers: req.headers }));
  fail(res, 405, 'method', 'Use GET ou DELETE.');
}
