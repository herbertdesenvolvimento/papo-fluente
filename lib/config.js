// Lê a configuração do ambiente. Nada aqui é enviado ao navegador,
// exceto os campos expostos explicitamente por publicConfig().

function intFromEnv(name, fallback, min, max) {
  const raw = Number.parseInt(process.env[name] ?? '', 10);
  if (!Number.isFinite(raw)) return fallback;
  return Math.min(Math.max(raw, min), max);
}

export function getConfig() {
  const baseUrl = (process.env.AI_BASE_URL || '').trim().replace(/\/+$/, '');
  const apiKey = (process.env.AI_API_KEY || '').trim();
  const model = (process.env.AI_MODEL || '').trim();
  return {
    provider: (process.env.AI_PROVIDER || 'openai-compatible').trim(),
    baseUrl,
    apiKey,
    model,
    // Um servidor local (ex.: Ollama) pode dispensar a chave.
    aiConfigured: Boolean(baseUrl && model && (apiKey || isLocalUrl(baseUrl))),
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
  };
}
