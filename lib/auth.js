// Confere no Supabase se o token de login é válido e de quem ele é.
// O resultado fica em memória por alguns minutos para não consultar a cada mensagem.

import { createHash } from 'node:crypto';

const CACHE_MS = 5 * 60 * 1000;
const cache = new Map(); // hash do token -> { user, until }

function tokenHash(token) {
  return createHash('sha256').update(token).digest('hex');
}

export function bearerToken(headers) {
  const raw = headers?.authorization;
  const value = Array.isArray(raw) ? raw[0] : raw;
  const m = typeof value === 'string' ? value.match(/^Bearer\s+([A-Za-z0-9._~+/=-]{20,4096})$/) : null;
  return m ? m[1] : '';
}

/** Devolve { id, email } ou null se o token não vale. Lança erro se o Supabase estiver fora do ar. */
export async function verifyUser(token, config, fetchImpl = fetch) {
  if (!token) return null;
  const key = tokenHash(token);
  const hit = cache.get(key);
  if (hit && hit.until > Date.now()) return hit.user;

  const res = await fetchImpl(`${config.supabaseUrl}/auth/v1/user`, {
    headers: { apikey: config.supabaseAnonKey, Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(8000),
  });
  if (res.status === 401 || res.status === 403) {
    cache.delete(key);
    return null;
  }
  if (!res.ok) throw new Error(`auth_upstream_${res.status}`);
  const data = await res.json();
  if (!data?.id) return null;
  const user = { id: String(data.id), email: typeof data.email === 'string' ? data.email : '' };
  if (cache.size > 5000) cache.clear();
  cache.set(key, { user, until: Date.now() + CACHE_MS });
  return user;
}

/** Apaga a conta (e, pela regra do banco, os dados dela). Exige a chave service_role no servidor. */
export async function deleteUser(userId, config, fetchImpl = fetch) {
  const res = await fetchImpl(`${config.supabaseUrl}/auth/v1/admin/users/${encodeURIComponent(userId)}`, {
    method: 'DELETE',
    // Chaves novas (sb_secret_…) vão só no cabeçalho apikey; as antigas (JWT service_role) também no Authorization.
    headers: {
      apikey: config.supabaseServiceKey,
      ...(config.supabaseServiceKey.startsWith('eyJ') ? { Authorization: `Bearer ${config.supabaseServiceKey}` } : {}),
    },
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok && res.status !== 404) throw new Error(`delete_upstream_${res.status}`);
  for (const [k, v] of cache) if (v.user.id === userId) cache.delete(k);
}
