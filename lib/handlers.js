// Handlers independentes de framework: recebem dados simples e devolvem
// { status, body, headers }. São usados pelo server.js (Node puro) e pelas
// funções em /api (Vercel e similares).

import { timingSafeEqual } from 'node:crypto';
import { getConfig, publicConfig } from './config.js';
import { getProvider, ProviderError } from './providers/index.js';
import { buildSystemPrompt, normalizeTutorResponse, validateChatRequest, ValidationError } from './tutor.js';
import { checkRateLimit } from './rate-limit.js';

const json = (status, body, headers = {}) => ({ status, body, headers });
const fail = (status, code, message, headers) => json(status, { error: { code, message } }, headers);

function header(headers, name) {
  const v = headers?.[name];
  return Array.isArray(v) ? v[0] : v;
}

function originAllowed(headers, config) {
  const origin = header(headers, 'origin');
  if (!origin) return true; // navegadores sempre mandam Origin em POST cross-site
  const clean = origin.replace(/\/+$/, '');
  if (config.allowedOrigins.length) return config.allowedOrigins.includes(clean);
  const host = header(headers, 'x-forwarded-host') || header(headers, 'host');
  try {
    return new URL(clean).host === host;
  } catch {
    return false;
  }
}

function sameSecret(a, b) {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

export function handleConfig() {
  return json(200, publicConfig(), { 'Cache-Control': 'no-store' });
}

export async function handleChat({ body, headers, ip }) {
  const config = getConfig();

  if (!originAllowed(headers, config)) {
    return fail(403, 'forbidden_origin', 'Origem não permitida.');
  }
  if (!config.aiConfigured) {
    return fail(503, 'ai_not_configured', 'Nenhum provedor de IA configurado. Use o modo demonstração local.');
  }
  if (config.accessCode && !sameSecret(header(headers, 'x-access-code') || '', config.accessCode)) {
    return fail(401, 'access_code', 'Código de acesso ausente ou incorreto. Confira em Ajustes.');
  }

  const limit = checkRateLimit(ip || 'unknown', config.ratePerMinute);
  if (!limit.ok) {
    return fail(429, 'rate_limited', `Muitas mensagens seguidas. Aguarde ${limit.retryAfter}s e tente de novo.`, {
      'Retry-After': String(limit.retryAfter),
    });
  }

  let input;
  try {
    input = validateChatRequest(body);
  } catch (err) {
    if (err instanceof ValidationError) return fail(400, err.code, err.message);
    throw err;
  }

  const isOpening = input.messages.length === 0;
  const system = buildSystemPrompt({ ...input, isOpening });
  const messages = isOpening ? [{ role: 'user', content: 'Start the conversation.' }] : input.messages;

  try {
    const raw = await getProvider(config).complete({ system, messages });
    const result = normalizeTutorResponse(raw);
    if (!result) return fail(502, 'provider_invalid', 'A IA devolveu uma resposta inválida. Tente de novo.');
    return json(200, { ...result, source: 'ai', model: config.model }, { 'Cache-Control': 'no-store' });
  } catch (err) {
    if (err instanceof ProviderError) {
      // Registra só o código do erro: nunca a chave nem o conteúdo da conversa.
      console.warn(`[chat] falha no provedor: ${err.code}`);
      return fail(err.status, err.code, err.message);
    }
    console.error('[chat] erro inesperado:', err?.name || 'Error');
    return fail(500, 'internal', 'Erro interno no servidor.');
  }
}
