// Handlers independentes de framework: recebem dados simples e devolvem
// { status, body, headers }. São usados pelo server.js (Node puro) e pelas
// funções em /api (Vercel e similares).

import { timingSafeEqual } from 'node:crypto';
import { getConfig, publicConfig } from './config.js';
import { getProvider, ProviderError } from './providers/index.js';
import { buildSystemPrompt, normalizeTutorResponse, validateChatRequest, ValidationError } from './tutor.js';
import { checkRateLimit } from './rate-limit.js';
import { bearerToken, deleteUser, verifyUser } from './auth.js';
import { dbReady, getSubscription, getUsage, isAdmin, loadSite, recordFunnel, recordUsage, rest } from './db.js';
import { cleanCampaign, cleanSource, FUNNEL_EVENTS } from './funnel.js';
import { adminLimits, COUPON_RE, normalizeCode, planLimits, quote, saoPauloDay } from './plans.js';
import { PERSONAS } from './tutor.js';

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

export async function handleConfig() {
  const config = getConfig();
  const site = await loadSite(config);
  return json(200, { ...publicConfig(config), site }, { 'Cache-Control': 'no-store' });
}

export async function requireUser(headers, config) {
  try {
    const user = await verifyUser(bearerToken(headers), config);
    if (!user) return { error: fail(401, 'auth_required', 'Sua sessão expirou. Entre de novo na sua conta.') };
    return { user };
  } catch {
    console.warn('[auth] falha ao verificar a sessão');
    return { error: fail(503, 'auth_unavailable', 'Não consegui verificar seu login agora. Tente de novo em instantes.') };
  }
}

/** Apaga a conta logada (o banco apaga os dados dela junto). */
export async function handleDeleteAccount({ headers }) {
  const config = getConfig();
  if (!originAllowed(headers, config)) return fail(403, 'forbidden_origin', 'Origem não permitida.');
  if (!config.authEnabled || !config.supabaseServiceKey) {
    return fail(501, 'not_available', 'A exclusão de conta não está ativada neste servidor.');
  }
  const auth = await requireUser(headers, config);
  if (auth.error) return auth.error;
  try {
    await deleteUser(auth.user.id, config);
    return json(200, { ok: true }, { 'Cache-Control': 'no-store' });
  } catch {
    console.warn('[auth] falha ao apagar conta');
    return fail(502, 'delete_failed', 'Não consegui apagar a conta agora. Tente de novo.');
  }
}

export async function handleChat({ body, headers, ip }) {
  const config = getConfig();

  if (!originAllowed(headers, config)) {
    return fail(403, 'forbidden_origin', 'Origem não permitida.');
  }
  if (!config.aiConfigured) {
    return fail(503, 'ai_not_configured', 'Nenhum provedor de IA configurado. Use o modo demonstração local.');
  }
  let user = null;
  if (config.authEnabled) {
    const auth = await requireUser(headers, config);
    if (auth.error) return auth.error;
    user = auth.user;
  }
  if (config.accessCode && !sameSecret(header(headers, 'x-access-code') || '', config.accessCode)) {
    return fail(401, 'access_code', 'Código de acesso ausente ou incorreto. Confira em Ajustes.');
  }

  // Com login, o limite vale por conta; sem login, por endereço IP.
  const limit = checkRateLimit(user ? `u:${user.id}` : ip || 'unknown', config.ratePerMinute);
  if (!limit.ok) {
    return fail(429, 'rate_limited', `Muitas mensagens seguidas. Aguarde ${limit.retryAfter}s e tente de novo.`, {
      'Retry-After': String(limit.retryAfter),
    });
  }

  // Plano da conta: tutora liberada e limite de mensagens por dia (horário de Brasília).
  // Se o banco falhar, a conversa segue (melhor não travar o aluno por um problema nosso).
  let usage = null;
  const isOpening0 = Array.isArray(body?.messages) && body.messages.length === 0;
  if (user && dbReady(config)) {
    try {
      const site = await loadSite(config);
      // Administrador tem acesso total (todas as tutoras, sem limite diário).
      const admin = await isAdmin(config, user.email).catch(() => false);
      const limits = admin ? adminLimits(site) : planLimits(site, await getSubscription(config, user.id));
      if (Object.hasOwn(PERSONAS, body?.persona) && !limits.personas.includes(body.persona)) {
        return fail(403, 'plan_persona', `Esta tutora faz parte de outro plano. Seu plano atual é o ${limits.planName}: veja os planos em Perfil → Seu plano.`);
      }
      const day = saoPauloDay();
      const used = await getUsage(config, user.id, day);
      if (!isOpening0 && limits.dailyMessages > 0 && used >= limits.dailyMessages) {
        return fail(
          429,
          'plan_limit',
          `Você já usou as ${limits.dailyMessages} mensagens de hoje do plano ${limits.planName}. Amanhã tem mais — ou conheça o Premium em Perfil → Seu plano.`,
        );
      }
      usage = { day, used, limit: limits.dailyMessages };
    } catch (err) {
      console.warn(`[planos] não consegui conferir o plano: ${err?.message || 'erro'}`);
    }
  }

  let input;
  try {
    input = validateChatRequest(body);
  } catch (err) {
    if (err instanceof ValidationError) return fail(400, err.code, err.message);
    throw err;
  }

  if (config.gatewayOidc) {
    config.apiKey = header(headers, 'x-vercel-oidc-token') || (process.env.VERCEL_OIDC_TOKEN || '').trim();
    if (!config.apiKey) {
      console.warn('[chat] token OIDC da Vercel ausente');
      return fail(503, 'ai_not_configured', 'A IA não está disponível agora. Use o modo demonstração.');
    }
  }

  const isOpening = input.messages.length === 0;
  const system = buildSystemPrompt({ ...input, isOpening });
  const messages = isOpening ? [{ role: 'user', content: 'Start the conversation.' }] : input.messages;

  const started = Date.now();
  // Registra o uso (só números, nunca o conteúdo). A abertura da conversa não conta no limite.
  const track = async (ok) => {
    if (!usage || isOpening) return null;
    try {
      return await recordUsage(config, user.id, usage.day, Date.now() - started, ok);
    } catch {
      console.warn('[planos] não consegui registrar o uso');
      return null;
    }
  };
  try {
    const raw = await getProvider(config).complete({ system, messages });
    const result = normalizeTutorResponse(raw);
    if (!result) {
      await track(false);
      return fail(502, 'provider_invalid', 'A IA devolveu uma resposta inválida. Tente de novo.');
    }
    const count = await track(true);
    const usageOut = usage ? { used: typeof count === 'number' ? count : usage.used + (isOpening ? 0 : 1), limit: usage.limit } : undefined;
    return json(200, { ...result, source: 'ai', model: config.model, usage: usageOut }, { 'Cache-Control': 'no-store' });
  } catch (err) {
    await track(false);
    if (err instanceof ProviderError) {
      // Registra só o código do erro: nunca a chave nem o conteúdo da conversa.
      console.warn(`[chat] falha no provedor: ${err.code}`);
      return fail(err.status, err.code, err.message);
    }
    console.error('[chat] erro inesperado:', err?.name || 'Error');
    return fail(500, 'internal', 'Erro interno no servidor.');
  }
}

/** Plano, limites e uso de hoje da conta logada (e se ela é administradora). */
export async function handleMe({ headers }) {
  const config = getConfig();
  if (!config.authEnabled) return fail(501, 'not_available', 'Este servidor não usa contas.');
  const auth = await requireUser(headers, config);
  if (auth.error) return auth.error;
  const site = await loadSite(config);
  let sub = null;
  let used = 0;
  let admin = false;
  if (dbReady(config)) {
    try {
      [sub, used, admin] = await Promise.all([
        getSubscription(config, auth.user.id),
        getUsage(config, auth.user.id, saoPauloDay()),
        isAdmin(config, auth.user.email),
      ]);
    } catch {
      console.warn('[me] falha ao ler plano/uso');
    }
  } else {
    admin = await isAdmin(config, auth.user.email).catch(() => false);
  }
  const limits = admin ? adminLimits(site) : planLimits(site, sub);
  return json(200, { ...limits, usedToday: used, isAdmin: admin }, { 'Cache-Control': 'no-store' });
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const clip = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) : '');

/** Ações públicas do site: calcular preço com cupom e enviar contato do Enterprise. */
export async function handleSite({ body, headers, ip }) {
  const config = getConfig();
  if (!originAllowed(headers, config)) return fail(403, 'forbidden_origin', 'Origem não permitida.');
  const action = body?.action;

  // Etapa do funil (visita, clique, cadastro…). Só contagem por dia e origem: nada pessoal.
  if (action === 'event') {
    const limit = checkRateLimit(`ev:${ip || 'unknown'}`, 60);
    if (!limit.ok || !FUNNEL_EVENTS.includes(body.event)) return json(200, { ok: false }, { 'Cache-Control': 'no-store' });
    if (dbReady(config)) {
      try {
        await recordFunnel(config, saoPauloDay(), body.event, cleanSource(body.source), cleanCampaign(body.campaign));
      } catch (err) {
        console.warn(`[funil] não consegui registrar: ${err?.message || 'erro'}`);
      }
    }
    return json(200, { ok: true }, { 'Cache-Control': 'no-store' });
  }

  if (action === 'quote') {
    const limit = checkRateLimit(`quote:${ip || 'unknown'}`, 20);
    if (!limit.ok) return fail(429, 'rate_limited', `Muitas tentativas. Aguarde ${limit.retryAfter}s.`);
    const site = await loadSite(config);
    const plan = body.plan === 'premium' ? 'premium' : null;
    const cycle = ['month', 'year'].includes(body.cycle) ? body.cycle : null;
    if (!plan || !cycle) return fail(400, 'invalid', 'Plano ou ciclo inválido.');
    const code = normalizeCode(body.code);
    let coupon = null;
    if (code) {
      if (!COUPON_RE.test(code)) return json(200, { ...quote(site, plan, cycle), coupon: { ok: false, reason: 'Cupom inválido.' } });
      if (!dbReady(config)) return json(200, { ...quote(site, plan, cycle), coupon: { ok: false, reason: 'Cupons indisponíveis agora.' } });
      try {
        const rows = await rest(config, `coupons?code=eq.${encodeURIComponent(code)}&select=*`);
        coupon = rows?.[0] || { active: false };
      } catch {
        return fail(503, 'unavailable', 'Não consegui conferir o cupom agora. Tente de novo.');
      }
    }
    return json(200, { ...quote(site, plan, cycle, coupon), code: code || null }, { 'Cache-Control': 'no-store' });
  }

  if (action === 'lead') {
    const limit = checkRateLimit(`lead:${ip || 'unknown'}`, 3);
    if (!limit.ok) return fail(429, 'rate_limited', `Muitos envios seguidos. Aguarde ${limit.retryAfter}s.`);
    if (clip(body.website, 10)) return json(200, { ok: true }); // campo-armadilha para robôs
    const lead = {
      name: clip(body.name, 80),
      email: clip(body.email, 200).toLowerCase(),
      company: clip(body.company, 120) || null,
      phone: clip(body.phone, 30) || null,
      seats: Number.isInteger(Number(body.seats)) && Number(body.seats) > 0 ? Math.min(100000, Number(body.seats)) : null,
      message: clip(body.message, 1500) || null,
    };
    if (!lead.name) return fail(400, 'invalid', 'Digite seu nome.');
    if (!EMAIL_RE.test(lead.email)) return fail(400, 'invalid', 'Digite um e-mail válido.');
    if (body.consent !== true) return fail(400, 'invalid', 'Marque que concorda em ser contatado(a).');
    if (!dbReady(config)) return fail(501, 'not_available', 'O formulário de contato não está ativo neste servidor.');
    try {
      await rest(config, 'enterprise_leads', { method: 'POST', body: lead, prefer: 'return=minimal' });
    } catch {
      console.warn('[site] falha ao salvar contato');
      return fail(502, 'save_failed', 'Não consegui enviar agora. Tente de novo em instantes.');
    }
    return json(200, { ok: true }, { 'Cache-Control': 'no-store' });
  }

  return fail(400, 'invalid', 'Ação desconhecida.');
}
