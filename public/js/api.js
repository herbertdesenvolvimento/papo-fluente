// Comunicação com o servidor. Sem servidor (ex.: arquivos estáticos ou offline),
// o app cai para o modo demonstração local.

export class ApiError extends Error {
  constructor(message, { code = 'error', status = 0, retryable = true } = {}) {
    super(message);
    this.code = code;
    this.status = status;
    this.retryable = retryable;
  }
}

export async function fetchServerConfig() {
  try {
    const res = await fetch('/api/config', { headers: { Accept: 'application/json' }, cache: 'no-store' });
    if (!res.ok) throw new Error(String(res.status));
    const data = await res.json();
    return {
      mode: data.mode === 'ai' ? 'ai' : 'demo',
      providerHost: typeof data.providerHost === 'string' ? data.providerHost : null,
      model: typeof data.model === 'string' ? data.model : null,
      accessCodeRequired: Boolean(data.accessCodeRequired),
      auth:
        data.auth && typeof data.auth.url === 'string' && typeof data.auth.anonKey === 'string'
          ? {
              url: data.auth.url,
              anonKey: data.auth.anonKey,
              providers: Array.isArray(data.auth.providers) ? data.auth.providers : ['email'],
              canDeleteAccount: Boolean(data.auth.canDeleteAccount),
            }
          : null,
      reachable: true,
    };
  } catch {
    return { mode: 'demo', providerHost: null, model: null, accessCodeRequired: false, auth: null, reachable: false };
  }
}

export async function sendToTutor({ level, persona, adultConfirmed, topic, messages, learnerName, accessCode, authToken, signal }) {
  let res;
  try {
    res = await fetch('/api/chat', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(accessCode ? { 'X-Access-Code': accessCode } : {}),
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      },
      body: JSON.stringify({ level, persona, adultConfirmed, topic, messages, ...(learnerName ? { learnerName } : {}) }),
      signal,
    });
  } catch (err) {
    if (err?.name === 'AbortError') throw new ApiError('Envio cancelado.', { code: 'aborted', retryable: true });
    throw new ApiError('Sem conexão com o servidor. Verifique sua internet e tente de novo.', { code: 'network' });
  }

  let data = null;
  try {
    data = await res.json();
  } catch {
    /* corpo inválido */
  }

  if (!res.ok) {
    const message = data?.error?.message || `O servidor respondeu com erro ${res.status}.`;
    const code = data?.error?.code || 'http';
    throw new ApiError(message, { code, status: res.status, retryable: res.status !== 400 && res.status !== 403 });
  }
  if (!data || typeof data.reply !== 'string' || !data.reply.trim()) {
    throw new ApiError('A resposta da IA veio em formato inesperado. Tente de novo.', { code: 'invalid_response' });
  }
  return {
    reply: data.reply,
    corrections: Array.isArray(data.corrections) ? data.corrections : [],
    comment: typeof data.comment === 'string' ? data.comment : '',
    retryPrompt: typeof data.retryPrompt === 'string' ? data.retryPrompt : '',
    correctedSentence: typeof data.correctedSentence === 'string' ? data.correctedSentence : '',
    source: 'ai',
    model: typeof data.model === 'string' ? data.model : '',
  };
}
