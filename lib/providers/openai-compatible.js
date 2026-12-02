// Provedor para qualquer API compatível com POST {base}/chat/completions.

export class ProviderError extends Error {
  constructor(message, { status = 502, code = 'provider_error' } = {}) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function createOpenAICompatibleProvider(config) {
  async function call(body, signal) {
    const headers = { 'Content-Type': 'application/json' };
    if (config.apiKey) headers.Authorization = `Bearer ${config.apiKey}`;
    return fetch(`${config.baseUrl}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal,
    });
  }

  return {
    name: 'openai-compatible',

    async complete({ system, messages }) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), config.timeoutMs);
      const body = {
        model: config.model,
        messages: [{ role: 'system', content: system }, ...messages],
        temperature: 0.7,
        max_tokens: config.maxTokens,
      };
      // Parâmetros opcionais que nem todo provedor aceita.
      const extras = {};
      if (config.jsonMode) extras.response_format = { type: 'json_object' };
      if (config.reasoningEffort) extras.reasoning_effort = config.reasoningEffort;
      try {
        let res = await call({ ...body, ...extras }, controller.signal);
        // Se o provedor recusar algum parâmetro opcional, tenta só com o básico.
        if ((res.status === 400 || res.status === 422) && Object.keys(extras).length) {
          res = await call(body, controller.signal);
        }

        if (!res.ok) {
          if (res.status === 401 || res.status === 403) {
            throw new ProviderError('O provedor recusou a chave de API.', { status: 502, code: 'provider_auth' });
          }
          if (res.status === 429) {
            throw new ProviderError('O provedor de IA atingiu o limite de uso.', { status: 503, code: 'provider_rate_limit' });
          }
          throw new ProviderError(`O provedor respondeu com status ${res.status}.`, { code: 'provider_http' });
        }

        let data;
        try {
          data = await res.json();
        } catch {
          throw new ProviderError('O provedor devolveu uma resposta que não é JSON.', { code: 'provider_invalid' });
        }
        const content = data?.choices?.[0]?.message?.content;
        if (typeof content !== 'string' || !content.trim()) {
          throw new ProviderError('O provedor devolveu uma resposta vazia.', { code: 'provider_invalid' });
        }
        return content;
      } catch (err) {
        if (err instanceof ProviderError) throw err;
        if (err?.name === 'AbortError') {
          throw new ProviderError('A IA demorou demais para responder.', { status: 504, code: 'provider_timeout' });
        }
        throw new ProviderError('Não foi possível conectar ao provedor de IA.', { code: 'provider_network' });
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
