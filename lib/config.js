// Lê a configuração do ambiente. Nada aqui é enviado ao navegador,
// exceto os campos expostos explicitamente por publicConfig().

// Primeiro valor preenchido entre vários nomes possíveis (as integrações da
// Vercel com Supabase e Groq criam as variáveis com nomes próprios).
function firstEnv(...names) {
  for (const n of names) {
    const v = (process.env[n] || '').trim();
    if (v) return v;
  }
  return '';
}

function intFromEnv(name, fallback, min, max) {
  const raw = Number.parseInt(process.env[name] ?? '', 10);
  if (!Number.isFinite(raw)) return fallback;
  return Math.min(Math.max(raw, min), max);
}

export function getConfig() {
  // AI_GATEWAY_MODEL (ex.: openai/gpt-oss-120b) liga o AI Gateway da Vercel e tem
  // prioridade sobre AI_BASE_URL/AI_MODEL.
  const gatewayModel = firstEnv('AI_GATEWAY_MODEL');
  const baseUrl = gatewayModel
    ? 'https://ai-gateway.vercel.sh/v1'
    : (process.env.AI_BASE_URL || '').trim().replace(/\/+$/, '');
  const apiKey = gatewayModel ? firstEnv('AI_GATEWAY_API_KEY') : firstEnv('AI_API_KEY', 'GROQ_API_KEY', 'AI_GATEWAY_API_KEY');
  const model = gatewayModel || (process.env.AI_MODEL || '').trim();
  // Na Vercel, o AI Gateway aceita o token OIDC que a própria Vercel entrega a cada
  // requisição: assim não é preciso criar nem copiar chave nenhuma.
  const gatewayOidc = !apiKey && Boolean(process.env.VERCEL) && /^https:\/\/ai-gateway\.vercel\.sh\//.test(`${baseUrl}/`);
  return {
    provider: (process.env.AI_PROVIDER || 'openai-compatible').trim(),
    baseUrl,
    apiKey,
    model,
    gatewayOidc,
    // Um servidor local (ex.: Ollama) pode dispensar a chave.
    aiConfigured: Boolean(baseUrl && model && (apiKey || gatewayOidc || isLocalUrl(baseUrl))),
    jsonMode: (process.env.AI_JSON_MODE || 'true').toLowerCase() !== 'false',
    timeoutMs: intFromEnv('AI_TIMEOUT_MS', 30000, 5000, 120000),
    maxTokens: intFromEnv('AI_MAX_TOKENS', 1500, 200, 8000),
    // Para modelos que "pensam" antes de responder (ex.: gpt-oss): low, medium ou high.
    reasoningEffort: ['low', 'medium', 'high'].includes((process.env.AI_REASONING_EFFORT || '').trim().toLowerCase())
      ? process.env.AI_REASONING_EFFORT.trim().toLowerCase()
      : '',
    accessCode: (process.env.APP_ACCESS_CODE || '').trim(),
    allowedOrigins: (process.env.ALLOWED_ORIGINS || '')
      .split(',')
      .map((o) => o.trim().replace(/\/+$/, ''))
      .filter(Boolean),
    ratePerMinute: intFromEnv('RATE_LIMIT_PER_MINUTE', 12, 1, 600),
    ...authConfig(),
  };
}

// Login e dados por conta (Supabase). Sem SUPABASE_URL e SUPABASE_ANON_KEY,
// o app funciona sem login, com os dados só no navegador.
const KNOWN_PROVIDERS = ['google', 'facebook', 'azure', 'email'];
function authConfig() {
  const url = firstEnv('SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_URL').replace(/\/+$/, '');
  const anonKey = firstEnv(
    'SUPABASE_ANON_KEY',
    'SUPABASE_PUBLISHABLE_KEY',
    'NEXT_PUBLIC_SUPABASE_ANON_KEY',
    'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
  );
  const serviceKey = firstEnv('SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEY');
  let validUrl = false;
  try {
    validUrl = new URL(url).protocol === 'https:' || isLocalUrl(url);
  } catch {
    validUrl = false;
  }
  const providers = (process.env.AUTH_PROVIDERS || 'google,azure,email')
    .split(',')
    .map((p) => p.trim().toLowerCase())
    .filter((p) => KNOWN_PROVIDERS.includes(p));
  return {
    authEnabled: Boolean(validUrl && anonKey),
    supabaseUrl: url,
    supabaseAnonKey: anonKey,
    supabaseServiceKey: serviceKey,
    authProviders: providers.length ? providers : ['email'],
  };
}

function isLocalUrl(url) {
  try {
    const { hostname } = new URL(url);
    return ['localhost', '127.0.0.1', '[::1]', '::1'].includes(hostname);
  } catch {
    return false;
  }
}

export function publicConfig(config = getConfig()) {
  let providerHost = null;
  if (config.aiConfigured) {
    try {
      providerHost = new URL(config.baseUrl).hostname;
    } catch {
      providerHost = null;
    }
  }
  return {
    mode: config.aiConfigured ? 'ai' : 'demo',
    providerHost,
    model: config.aiConfigured ? config.model : null,
    accessCodeRequired: Boolean(config.accessCode),
    // A chave anon do Supabase é pública por natureza (as regras de acesso ficam no banco).
    auth: config.authEnabled
      ? {
          url: config.supabaseUrl,
          anonKey: config.supabaseAnonKey,
          providers: config.authProviders,
          canDeleteAccount: Boolean(config.supabaseServiceKey),
        }
      : null,
  };
}
