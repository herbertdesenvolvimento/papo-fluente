// Função serverless: ações públicas do site (preço com cupom e contato Enterprise).
import { handleSite } from '../lib/handlers.js';
import { clientIp, fail, jsonBody, reply } from './_util.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return fail(res, 405, 'method', 'Use POST.');
  const { body, error } = jsonBody(req);
  if (error) return fail(res, ...error);
  reply(res, await handleSite({ body, headers: req.headers, ip: clientIp(req) }));
}
