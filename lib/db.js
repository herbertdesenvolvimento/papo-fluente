// Acesso do servidor ao banco (Supabase) com a chave service_role.
// Nunca é usado no navegador. Sem a chave, as funções devolvem valores padrão.

import { defaultSite, sanitizeSite } from './site.js';

export class DbError extends Error {
  constructor(status, detail = '') {
    super(`db_${status}`);
    this.status = status;
    this.detail = detail;
  }
}

function serviceHeaders(config, extra = {}) {
  const key = config.supabaseServiceKey;
  return {
    apikey: key,
    // Chaves novas (sb_secret_…) vão só no apikey; as antigas (JWT) também no Authorization.
    ...(key.startsWith('eyJ') ? { Authorization: `Bearer ${key}` } : {}),
    ...extra,
  };
}

export const dbReady = (config) => Boolean(config.authEnabled && config.supabaseServiceKey);

/** Chamada genérica: path começa depois do domínio (ex.: "/rest/v1/coupons?select=*"). */
export async function db(config, path, { method = 'GET', body, prefer, fetchImpl = fetch, timeout = 8000 } = {}) {
  const res = await fetchImpl(`${config.supabaseUrl}${path}`, {
    method,
    headers: serviceHeaders(config, {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(prefer ? { Prefer: prefer } : {}),
    }),
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(timeout),
  });
  if (!res.ok) {
    let detail = '';
    try {
      const j = await res.json();
      detail = String(j?.message || j?.msg || j?.code || '').slice(0, 200);
    } catch {
      /* sem corpo */
    }
    throw new DbError(res.status, detail);
  }
  if (res.status === 204) return null;
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

export const rest = (config, path, opts) => db(config, `/rest/v1/${path}`, opts);

/* ---------- configurações do site (com cache curto) ---------- */

const SITE_TTL = 30_000;
let siteCache = { value: null, until: 0 };

export function clearSiteCache() {
  siteCache = { value: null, until: 0 };
}

/** Lê as configurações do site. Usa a chave pública (a tabela é de leitura pública). */
export async function loadSite(config, fetchImpl = fetch) {
  if (siteCache.value && siteCache.until > Date.now()) return siteCache.value;
  let value = defaultSite();
  if (config.authEnabled) {
    try {
      const res = await fetchImpl(`${config.supabaseUrl}/rest/v1/app_settings?key=eq.site&select=value`, {
        headers: { apikey: config.supabaseAnonKey },
        signal: AbortSignal.timeout(5000),
      });
      if (res.ok) {
        const rows = await res.json();
        if (Array.isArray(rows) && rows[0]?.value) value = sanitizeSite(rows[0].value);
      }
    } catch {
      // Banco fora do ar ou tabela ainda não criada: usa os padrões.
      if (siteCache.value) return siteCache.value;
    }
  }
  siteCache = { value, until: Date.now() + SITE_TTL };
  return value;
}

export async function saveSite(config, site, fetchImpl = fetch) {
  const value = sanitizeSite(site);
  await rest(config, 'app_settings?on_conflict=key', {
    method: 'POST',
    body: { key: 'site', value, updated_at: new Date().toISOString() },
    prefer: 'resolution=merge-duplicates,return=minimal',
    fetchImpl,
  });
  siteCache = { value, until: Date.now() + SITE_TTL };
  return value;
}

/* ---------- plano e uso de cada conta ---------- */

export async function getSubscription(config, userId, fetchImpl = fetch) {
  const rows = await rest(config, `subscriptions?user_id=eq.${encodeURIComponent(userId)}&select=*`, { fetchImpl });
  return rows?.[0] || null;
}

export async function getUsage(config, userId, day, fetchImpl = fetch) {
  const rows = await rest(config, `usage_daily?user_id=eq.${encodeURIComponent(userId)}&day=eq.${day}&select=messages`, { fetchImpl });
  return rows?.[0]?.messages || 0;
}

export async function recordUsage(config, userId, day, ms, ok, fetchImpl = fetch) {
  return rest(config, 'rpc/increment_usage', {
    method: 'POST',
    body: { p_user: userId, p_day: day, p_ms: Math.round(ms), p_ok: ok },
    fetchImpl,
  });
}

/* ---------- funil ---------- */

/** Soma 1 na etapa do funil (dia, evento, origem, campanha). */
export async function recordFunnel(config, day, event, source, campaign, fetchImpl = fetch) {
  return rest(config, 'rpc/funnel_hit', {
    method: 'POST',
    body: { p_day: day, p_event: event, p_source: source, p_campaign: campaign },
    fetchImpl,
    timeout: 4000,
  });
}

/* ---------- administradores ---------- */

const ADMIN_TTL = 60_000;
const adminCache = new Map(); // email -> { ok, until }

export async function isAdmin(config, email, fetchImpl = fetch) {
  const e = String(email || '').trim().toLowerCase();
  if (!e) return false;
  const fromEnv = String(process.env.ADMIN_EMAILS || '')
    .split(',')
    .map((x) => x.trim().toLowerCase())
    .filter(Boolean);
  if (fromEnv.includes(e)) return true;
  if (!dbReady(config)) return false;
  const hit = adminCache.get(e);
  if (hit && hit.until > Date.now()) return hit.ok;
  const rows = await rest(config, `admins?email=eq.${encodeURIComponent(e)}&select=email`, { fetchImpl });
  const ok = Array.isArray(rows) && rows.some((r) => String(r.email).toLowerCase() === e);
  adminCache.set(e, { ok, until: Date.now() + ADMIN_TTL });
  return ok;
}

export function clearAdminCache() {
  adminCache.clear();
}
