// Login com Supabase (Google, Microsoft e e-mail + senha) e dados por conta,
// usando só a API HTTP do Supabase, sem bibliotecas externas.

const SESSION_KEY = 'papo-fluente:auth';

let cfg = null; // { url, anonKey, providers, canDeleteAccount }
let session = null; // { access_token, refresh_token, expires_at, user: { id, email, name } }

export class AuthError extends Error {
  constructor(message, code = 'auth') {
    super(message);
    this.code = code;
  }
}

export function configure(config) {
  cfg = config;
  session = readSession();
}

export function enabled() {
  return Boolean(cfg);
}

export function providers() {
  return cfg?.providers || [];
}

/**
 * Mostra só os botões dos provedores que estão ligados no Supabase. Assim, ao ativar
 * o Google (ou a Microsoft) no painel do Supabase, o botão aparece sozinho no app.
 * Se a consulta falhar, fica a lista que veio do servidor (AUTH_PROVIDERS).
 */
export async function refreshProviders() {
  if (!cfg) return;
  try {
    const res = await fetch(`${cfg.url}/auth/v1/settings`, {
      headers: { apikey: cfg.anonKey },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return;
    const ext = (await res.json())?.external || {};
    const list = ['google', 'facebook', 'azure', 'email'].filter((p) => ext[p] === true);
    if (list.length) cfg = { ...cfg, providers: list };
  } catch {
    /* sem conexão: mantém a lista do servidor */
  }
}

export function canDeleteAccount() {
  return Boolean(cfg?.canDeleteAccount);
}

export function currentUser() {
  return session?.user || null;
}

function readSession() {
  try {
    const s = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
    return s?.access_token && s?.refresh_token && s?.user?.id ? s : null;
  } catch {
    return null;
  }
}

function writeSession(s) {
  session = s;
  try {
    if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s));
    else localStorage.removeItem(SESSION_KEY);
  } catch {
    /* sem armazenamento: a sessão vale só enquanto a página estiver aberta */
  }
}

function appUrl() {
  return `${location.origin}/`;
}

/* ---------- mensagens de erro em português ---------- */

const MESSAGES = {
  invalid_credentials: 'E-mail ou senha incorretos.',
  invalid_grant: 'E-mail ou senha incorretos.',
  email_not_confirmed: 'Confirme seu e-mail primeiro: abra o link que enviamos para a sua caixa de entrada.',
  user_already_exists: 'Já existe uma conta com este e-mail. Use "Entrar" ou "Esqueci minha senha".',
  email_exists: 'Já existe uma conta com este e-mail. Use "Entrar" ou "Esqueci minha senha".',
  weak_password: 'Senha fraca. Use pelo menos 8 caracteres, misturando letras e números.',
  over_email_send_rate_limit: 'Muitos e-mails enviados em pouco tempo. Espere alguns minutos e tente de novo.',
  over_request_rate_limit: 'Muitas tentativas seguidas. Espere um pouco e tente de novo.',
  email_address_invalid: 'Este e-mail não parece válido.',
  validation_failed: 'Confira o e-mail e a senha.',
  signup_disabled: 'A criação de contas por e-mail está desligada neste app.',
  same_password: 'A nova senha precisa ser diferente da anterior.',
  session_expired: 'Sua sessão expirou. Entre de novo.',
  refresh_token_not_found: 'Sua sessão expirou. Entre de novo.',
};

async function call(path, { method = 'GET', body, token, query = '' } = {}) {
  let res;
  try {
    res = await fetch(`${cfg.url}${path}${query}`, {
      method,
      headers: {
        apikey: cfg.anonKey,
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new AuthError('Sem conexão. Verifique sua internet e tente de novo.', 'network');
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* sem corpo */
  }
  if (!res.ok) {
    const code = data?.error_code || data?.code || data?.error || `http_${res.status}`;
    const message = MESSAGES[code] || (res.status === 429 ? MESSAGES.over_request_rate_limit : 'Não deu certo. Tente de novo.');
    throw new AuthError(message, String(code));
  }
  return data;
}

function toSession(data, fallbackUser) {
  const u = data.user || fallbackUser || {};
  const meta = u.user_metadata || {};
  return {
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    expires_at: Math.floor(Date.now() / 1000) + Number(data.expires_in || 3600),
    user: {
      id: u.id,
      email: u.email || '',
      name: String(meta.full_name || meta.name || '').slice(0, 40),
    },
  };
}

/* ---------- entrada pela volta do Google/Microsoft ou por link de e-mail ---------- */

/**
 * Lê o retorno do login que chega no endereço (#access_token=… ou #error=…).
 * Devolve { type, error } e limpa o endereço.
 */
export async function consumeRedirect() {
  const hash = location.hash.startsWith('#') ? location.hash.slice(1) : '';
  const query = new URLSearchParams(location.search);
  const params = new URLSearchParams(hash.includes('=') && !hash.startsWith('/') ? hash : '');
  const errorDesc = params.get('error_description') || query.get('error_description');
  const clean = () => history.replaceState(null, '', `${location.pathname}#/inicio`);

  if (errorDesc) {
    clean();
    const code = params.get('error_code') || query.get('error_code') || '';
    let provider = '';
    try {
      provider = sessionStorage.getItem('papo-fluente:last-provider') || '';
      sessionStorage.removeItem('papo-fluente:last-provider');
    } catch {
      /* ignora */
    }
    const names = { google: 'Google', facebook: 'Facebook', azure: 'Microsoft' };
    console.warn('[login] retorno com erro:', code, errorDesc);
    const msg =
      code === 'otp_expired'
        ? 'Este link expirou ou já foi usado. Peça um novo.'
        : names[provider]
          ? `Não foi possível entrar com ${names[provider]} agora. Tente de novo em alguns minutos ou entre de outra forma (e-mail ou outro botão).`
          : 'O login não foi concluído. Tente de novo.';
    return { type: 'error', error: msg };
  }
  if (!params.get('access_token')) return { type: null };

  const data = {
    access_token: params.get('access_token'),
    refresh_token: params.get('refresh_token'),
    expires_in: params.get('expires_in'),
  };
  const type = params.get('type') || 'login';
  clean();
  try {
    const user = await call('/auth/v1/user', { token: data.access_token });
    writeSession(toSession(data, user));
    return { type };
  } catch (err) {
    return { type: 'error', error: err.message };
  }
}

/** Sessão válida (renova o token se estiver vencendo) ou null. */
export async function getSession() {
  if (!session) return null;
  const now = Math.floor(Date.now() / 1000);
  if (session.expires_at - 90 > now) return session;
  try {
    const data = await call('/auth/v1/token', {
      method: 'POST',
      query: '?grant_type=refresh_token',
      body: { refresh_token: session.refresh_token },
    });
    writeSession(toSession(data, data.user));
    return session;
  } catch (err) {
    // Sem internet: mantém a sessão para usar o app offline; o servidor confere depois.
    if (err.code === 'network') return session;
    writeSession(null);
    return null;
  }
}

/** Token para chamar a API do app; renova se precisar. */
export async function accessToken({ forceRefresh = false } = {}) {
  if (forceRefresh && session) session.expires_at = 0;
  const s = await getSession();
  return s?.access_token || '';
}

export function signInWithProvider(provider) {
  const params = new URLSearchParams({ provider, redirect_to: appUrl() });
  try {
    sessionStorage.setItem('papo-fluente:last-provider', provider);
  } catch {
    /* ignora */
  }
  if (provider === 'azure') params.set('scopes', 'email');
  location.assign(`${cfg.url}/auth/v1/authorize?${params}`);
}

export async function signIn(email, password) {
  const data = await call('/auth/v1/token', { method: 'POST', query: '?grant_type=password', body: { email, password } });
  writeSession(toSession(data));
  return session;
}

/** Cria a conta. Devolve a sessão, ou null quando é preciso confirmar o e-mail. */
export async function signUp(email, password, name) {
  const data = await call('/auth/v1/signup', {
    method: 'POST',
    query: `?redirect_to=${encodeURIComponent(appUrl())}`,
    body: { email, password, data: name ? { full_name: name } : {} },
  });
  if (data?.access_token) {
    writeSession(toSession(data));
    return session;
  }
  // Supabase responde "sucesso" sem identidades quando o e-mail já existe (para não revelar contas).
  if (data && Array.isArray(data.identities) && data.identities.length === 0) {
    throw new AuthError(MESSAGES.user_already_exists, 'user_already_exists');
  }
  return null;
}

export async function sendPasswordReset(email) {
  await call('/auth/v1/recover', { method: 'POST', query: `?redirect_to=${encodeURIComponent(appUrl())}`, body: { email } });
}

export async function updatePassword(password) {
  const token = await accessToken();
  if (!token) throw new AuthError(MESSAGES.session_expired, 'session_expired');
  await call('/auth/v1/user', { method: 'PUT', token, body: { password } });
}

export async function signOut() {
  const token = session?.access_token;
  writeSession(null);
  if (token) {
    try {
      await call('/auth/v1/logout', { method: 'POST', token });
    } catch {
      /* já saiu deste aparelho de qualquer forma */
    }
  }
}

export function forgetSession() {
  writeSession(null);
}

/* ---------- dados da conta (tabela user_data, protegida por RLS) ---------- */

async function rest(method, query, body, extraHeaders = {}) {
  const token = await accessToken();
  if (!token) throw new AuthError(MESSAGES.session_expired, 'session_expired');
  let res;
  try {
    res = await fetch(`${cfg.url}/rest/v1/user_data${query}`, {
      method,
      headers: {
        apikey: cfg.anonKey,
        Authorization: `Bearer ${token}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...extraHeaders,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new AuthError('Sem conexão.', 'network');
  }
  if (!res.ok) throw new AuthError(`Não consegui sincronizar (erro ${res.status}).`, `http_${res.status}`);
  return res.status === 204 ? null : res.json().catch(() => null);
}

export async function loadRemoteData() {
  const id = session?.user?.id;
  const rows = await rest('GET', `?select=data,updated_at&user_id=eq.${encodeURIComponent(id)}`);
  return Array.isArray(rows) && rows[0] ? rows[0].data : null;
}

export async function saveRemoteData(data) {
  const id = session?.user?.id;
  await rest('POST', '?on_conflict=user_id', { user_id: id, data, updated_at: new Date().toISOString() }, {
    Prefer: 'resolution=merge-duplicates,return=minimal',
  });
}

export async function deleteAccount() {
  const token = await accessToken();
  let res;
  try {
    res = await fetch('/api/account', { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } });
  } catch {
    throw new AuthError('Sem conexão. Tente de novo.', 'network');
  }
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new AuthError(data?.error?.message || 'Não consegui apagar a conta.', 'delete_failed');
  }
  writeSession(null);
}
