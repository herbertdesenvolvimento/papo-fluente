// Função serverless: Painel do Administrador.
import { handleAdmin } from '../lib/admin.js';
import { fail, jsonBody, reply } from './_util.js';

export default async function handler(req, res) {
  if (req.method === 'GET') return reply(res, await handleAdmin({ method: 'GET', query: req.query || {}, headers: req.headers }));
  if (req.method !== 'POST') return fail(res, 405, 'method', 'Use GET ou POST.');
  const { body, error } = jsonBody(req);
  if (error) return fail(res, ...error);
  reply(res, await handleAdmin({ method: 'POST', body, headers: req.headers }));
}
