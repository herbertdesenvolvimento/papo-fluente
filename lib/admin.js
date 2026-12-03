// API do Painel do Administrador. Só contas cadastradas em "admins" (ou em ADMIN_EMAILS).
// LGPD: o painel vê dados de cadastro e números de uso; nunca conversas, fotos ou metas pessoais.

import { getConfig } from './config.js';
import { clearAdminCache, db, dbReady, isAdmin, loadSite, rest, saveSite } from './db.js';
import { COUPON_RE, effectivePlan, normalizeCode, saoPauloDay } from './plans.js';
import { PLAN_IDS } from './site.js';
import { summarizeFunnel } from './funnel.js';
import { requireUser } from './handlers.js';

const json = (status, body) => ({ status, body, headers: { 'Cache-Control': 'no-store' } });
const fail = (status, code, message) => json(status, { error: { code, message } });

// Custo estimado por mensagem de IA (texto), em reais. Só para o painel ter uma noção.
export const EST_COST_PER_MESSAGE = 0.003;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LEAD_STATUS = ['novo', 'em contato', 'fechado', 'descartado'];

function dayOffset(days, now = new Date()) {
  return saoPauloDay(new Date(now.getTime() - days * 86400000));
}

/** Todas as contas (paginando a API de administração do Supabase). */
async function listAuthUsers(config) {
  const all = [];
  for (let page = 1; page <= 50; page++) {
    const data = await db(config, `/auth/v1/admin/users?page=${page}&per_page=200`, { timeout: 15000 });
    const users = Array.isArray(data?.users) ? data.users : [];
    all.push(...users);
    if (users.length < 200) break;
  }
  return all.map((u) => {
    const providers = Array.isArray(u.app_metadata?.providers) ? u.app_metadata.providers : [u.app_metadata?.provider].filter(Boolean);
    return {
      id: u.id,
      email: u.email || '',
      providers,
      createdAt: u.created_at || null,
      lastSignInAt: u.last_sign_in_at || null,
      metaName: u.user_metadata?.full_name || u.user_metadata?.name || '',
    };
  });
}

async function overview(config) {
  const today = saoPauloDay();
  const since30 = dayOffset(29);
  const [users, subs, usage] = await Promise.all([
    listAuthUsers(config),
    rest(config, 'subscriptions?select=user_id,plan,expires_at'),
    rest(config, `usage_daily?day=gte.${since30}&select=user_id,day,messages,ai_ms,errors&limit=100000`),
  ]);
  const now = Date.now();
  const planOf = new Map(subs.map((s) => [s.user_id, effectivePlan(s)]));
  const planCounts = { basic: 0, premium: 0, enterprise: 0 };
  const providerCounts = {};
  let new7 = 0;
  let new30 = 0;
  for (const u of users) {
    planCounts[planOf.get(u.id) || 'basic'] += 1;
    for (const p of u.providers.length ? u.providers : ['email']) providerCounts[p] = (providerCounts[p] || 0) + 1;
    const age = now - new Date(u.createdAt || 0).getTime();
    if (age <= 7 * 86400000) new7 += 1;
    if (age <= 30 * 86400000) new30 += 1;
  }
  const byDay = new Map();
  for (let i = 29; i >= 0; i--) byDay.set(dayOffset(i), { day: dayOffset(i), messages: 0, users: 0, aiMs: 0, errors: 0 });
  const active7 = new Set();
  const since7 = dayOffset(6);
  for (const r of usage) {
    const d = byDay.get(r.day);
    if (!d) continue;
    d.messages += r.messages;
    d.aiMs += Number(r.ai_ms) || 0;
    d.errors += r.errors;
    if (r.messages > 0) d.users += 1;
    if (r.day >= since7 && r.messages > 0) active7.add(r.user_id);
  }
  const series = [...byDay.values()].map((d) => ({
    day: d.day,
    messages: d.messages,
    activeUsers: d.users,
    errors: d.errors,
    avgSeconds: d.messages + d.errors ? Math.round(d.aiMs / (d.messages + d.errors) / 100) / 10 : null,
  }));
  const sum = (list, k) => list.reduce((a, b) => a + (b[k] || 0), 0);
  const last7 = series.slice(-7);
  const todayRow = series.find((d) => d.day === today) || { messages: 0, activeUsers: 0 };
  const messages30 = sum(series, 'messages');
  const calls30 = messages30 + sum(series, 'errors');
  return {
    totals: {
      users: users.length,
      new7,
      new30,
      activeToday: todayRow.activeUsers,
      active7: active7.size,
      messagesToday: todayRow.messages,
      messages7: sum(last7, 'messages'),
      messages30,
      errorRate30: calls30 ? Math.round((sum(series, 'errors') / calls30) * 1000) / 10 : 0,
      estCost30: Math.round(messages30 * EST_COST_PER_MESSAGE * 100) / 100,
    },
    planCounts,
    providerCounts,
    series,
  };
}

async function listUsers(config, { q = '', page = 1 }) {
  const since30 = dayOffset(29);
  const since7 = dayOffset(6);
  const [users, subs, names, usage] = await Promise.all([
    listAuthUsers(config),
    rest(config, 'subscriptions?select=*'),
    // Só o nome do perfil: nada de conversas, foto ou metas.
    rest(config, 'user_data?select=user_id,name:data->profile->>name&limit=100000'),
    rest(config, `usage_daily?day=gte.${since30}&select=user_id,day,messages&limit=100000`),
  ]);
  const subOf = new Map(subs.map((s) => [s.user_id, s]));
  const nameOf = new Map(names.map((n) => [n.user_id, n.name || '']));
  const use = new Map();
  for (const r of usage) {
    const u = use.get(r.user_id) || { m7: 0, m30: 0, last: null };
    u.m30 += r.messages;
    if (r.day >= since7) u.m7 += r.messages;
    if (r.messages > 0 && (!u.last || r.day > u.last)) u.last = r.day;
    use.set(r.user_id, u);
  }
  const term = String(q || '').trim().toLowerCase().slice(0, 100);
  let rows = users.map((u) => {
    const sub = subOf.get(u.id) || null;
    const uu = use.get(u.id) || { m7: 0, m30: 0, last: null };
    return {
      id: u.id,
      email: u.email,
      name: nameOf.get(u.id) || u.metaName || '',
      providers: u.providers,
      createdAt: u.createdAt,
      lastSignInAt: u.lastSignInAt,
      plan: effectivePlan(sub),
      planSaved: sub?.plan || 'basic',
      cycle: sub?.cycle || null,
      expiresAt: sub?.expires_at || null,
      dailyLimit: sub?.daily_limit ?? null,
      note: sub?.note || '',
      messages7: uu.m7,
      messages30: uu.m30,
      lastActiveDay: uu.last,
    };
  });
  if (term) rows = rows.filter((r) => r.email.toLowerCase().includes(term) || r.name.toLowerCase().includes(term));
  rows.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const size = 50;
  const p = Math.max(1, Number(page) || 1);
  return { total: rows.length, page: p, pageSize: size, users: rows.slice((p - 1) * size, p * size) };
}

async function setPlan(config, b) {
  if (!UUID_RE.test(String(b.userId || ''))) return fail(400, 'invalid', 'Conta inválida.');
  if (!PLAN_IDS.includes(b.plan)) return fail(400, 'invalid', 'Plano inválido.');
  if (b.plan === 'basic') {
    await rest(config, `subscriptions?user_id=eq.${b.userId}`, { method: 'DELETE', prefer: 'return=minimal' });
    return json(200, { ok: true });
  }
  let expires = null;
  if (b.expiresAt) {
    const d = new Date(b.expiresAt);
    if (Number.isNaN(d.getTime())) return fail(400, 'invalid', 'Data de validade inválida.');
    expires = d.toISOString();
  }
  const limit = b.dailyLimit === '' || b.dailyLimit === null || b.dailyLimit === undefined ? null : Number(b.dailyLimit);
  if (limit !== null && (!Number.isInteger(limit) || limit < 0 || limit > 100000)) return fail(400, 'invalid', 'Limite diário inválido.');
  await rest(config, 'subscriptions?on_conflict=user_id', {
    method: 'POST',
    prefer: 'resolution=merge-duplicates,return=minimal',
    body: {
      user_id: b.userId,
      plan: b.plan,
      cycle: ['month', 'year', 'custom'].includes(b.cycle) ? b.cycle : null,
      expires_at: expires,
      daily_limit: limit,
      note: typeof b.note === 'string' ? b.note.trim().slice(0, 300) || null : null,
      updated_at: new Date().toISOString(),
    },
  });
  return json(200, { ok: true });
}

function cleanCoupon(b) {
  const code = normalizeCode(b.code);
  if (!COUPON_RE.test(code)) return { error: 'Código: de 3 a 24 letras, números, - ou _.' };
  const kind = b.kind === 'fixed' ? 'fixed' : 'percent';
  const value = Number(String(b.value ?? '').replace(',', '.'));
  if (!Number.isFinite(value) || value <= 0) return { error: 'Informe o valor do desconto.' };
  if (kind === 'percent' && value > 100) return { error: 'O desconto em % vai até 100.' };
  const cycles = ['month', 'year'].filter((c) => Array.isArray(b.cycles) && b.cycles.includes(c));
  if (!cycles.length) return { error: 'Escolha pelo menos um ciclo (mensal ou anual).' };
  let expires = null;
  if (b.expiresAt) {
    const d = new Date(b.expiresAt);
    if (Number.isNaN(d.getTime())) return { error: 'Data de validade inválida.' };
    expires = d.toISOString();
  }
  const maxUses = b.maxUses === '' || b.maxUses === null || b.maxUses === undefined ? null : Number(b.maxUses);
  if (maxUses !== null && (!Number.isInteger(maxUses) || maxUses < 1)) return { error: 'Limite de usos inválido.' };
  return {
    row: {
      code,
      kind,
      value: Math.round(value * 100) / 100,
      plans: ['premium'],
      cycles,
      expires_at: expires,
      max_uses: maxUses,
      active: b.active !== false,
      note: typeof b.note === 'string' ? b.note.trim().slice(0, 200) || null : null,
    },
  };
}

export async function handleAdmin({ method, body, query, headers }) {
  const config = getConfig();
  if (!config.authEnabled) return fail(501, 'not_available', 'Este servidor não usa contas.');
  const auth = await requireUser(headers, config);
  if (auth.error) return auth.error;
  let allowed = false;
  try {
    allowed = await isAdmin(config, auth.user.email);
  } catch {
    return fail(503, 'unavailable', 'Não consegui conferir seu acesso agora. Tente de novo.');
  }
  if (!allowed) return fail(403, 'not_admin', 'Esta conta não tem acesso ao Painel do Administrador.');
  if (!dbReady(config)) return fail(501, 'not_available', 'Falta a chave de servidor do Supabase (SUPABASE_SERVICE_ROLE_KEY).');

  const action = method === 'GET' ? query?.action : body?.action;
  const b = body || {};
  try {
    switch (method === 'GET' ? `get:${action}` : `post:${action}`) {
      case 'get:me':
        return json(200, { email: auth.user.email });
      case 'get:overview':
        return json(200, await overview(config));
      case 'get:users':
        return json(200, await listUsers(config, { q: query?.q, page: query?.page }));
      case 'post:set-plan':
        return await setPlan(config, b);
      case 'get:settings':
        return json(200, await loadSite(config));
      case 'post:settings':
        return json(200, await saveSite(config, b.site));
      case 'get:coupons':
        return json(200, { coupons: await rest(config, 'coupons?select=*&order=created_at.desc') });
      case 'post:coupon': {
        const c = cleanCoupon(b);
        if (c.error) return fail(400, 'invalid', c.error);
        await rest(config, 'coupons?on_conflict=code', {
          method: 'POST',
          prefer: 'resolution=merge-duplicates,return=minimal',
          body: c.row,
        });
        return json(200, { ok: true });
      }
      case 'post:delete-coupon': {
        const code = normalizeCode(b.code);
        if (!COUPON_RE.test(code)) return fail(400, 'invalid', 'Cupom inválido.');
        await rest(config, `coupons?code=eq.${encodeURIComponent(code)}`, { method: 'DELETE', prefer: 'return=minimal' });
        return json(200, { ok: true });
      }
      case 'get:funnel': {
        const days = [7, 30, 90].includes(Number(query?.days)) ? Number(query.days) : 30;
        const from = dayOffset(days - 1);
        try {
          const rows = await rest(config, `funnel_daily?select=day,event,source,campaign,count&day=gte.${from}&limit=20000`);
          const campaigns = {};
          for (const r of rows) if (r.campaign) campaigns[`${r.source} · ${r.campaign}`] = (campaigns[`${r.source} · ${r.campaign}`] || 0) + (r.event === 'signup' ? r.count : 0);
          return json(200, { ready: true, days, ...summarizeFunnel(rows), campaigns });
        } catch (err) {
          // Tabela ainda não criada: o painel mostra como criar.
          if (err?.status === 404 || /funnel_daily|PGRST205|42P01/.test(String(err?.detail || ''))) return json(200, { ready: false, days });
          throw err;
        }
      }
      case 'get:leads':
        return json(200, { leads: await rest(config, 'enterprise_leads?select=*&order=created_at.desc&limit=500') });
      case 'post:lead-status': {
        const id = Number(b.id);
        if (!Number.isInteger(id) || !LEAD_STATUS.includes(b.status)) return fail(400, 'invalid', 'Dados inválidos.');
        await rest(config, `enterprise_leads?id=eq.${id}`, { method: 'PATCH', body: { status: b.status }, prefer: 'return=minimal' });
        return json(200, { ok: true });
      }
      case 'get:admins':
        return json(200, { admins: await rest(config, 'admins?select=email,created_at&order=created_at.asc'), me: auth.user.email });
      case 'post:add-admin': {
        const email = String(b.email || '').trim().toLowerCase();
        if (!EMAIL_RE.test(email)) return fail(400, 'invalid', 'Digite um e-mail válido.');
        await rest(config, 'admins?on_conflict=email', { method: 'POST', body: { email }, prefer: 'resolution=ignore-duplicates,return=minimal' });
        clearAdminCache();
        return json(200, { ok: true });
      }
      case 'post:remove-admin': {
        const email = String(b.email || '').trim().toLowerCase();
        if (email === String(auth.user.email).toLowerCase()) return fail(400, 'invalid', 'Você não pode remover o seu próprio acesso.');
        await rest(config, `admins?email=eq.${encodeURIComponent(email)}`, { method: 'DELETE', prefer: 'return=minimal' });
        clearAdminCache();
        return json(200, { ok: true });
      }
      default:
        return fail(400, 'invalid', 'Ação desconhecida.');
    }
  } catch (err) {
    console.warn(`[admin] falha em ${action}: ${err?.message || 'erro'}${err?.detail ? ` (${err.detail})` : ''}`);
    return fail(502, 'db_error', 'Não consegui falar com o banco de dados agora. Se as tabelas novas ainda não foram criadas, rode o supabase/schema.sql.');
  }
}
