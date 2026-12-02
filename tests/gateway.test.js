import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handleChat } from '../lib/handlers.js';

test('na Vercel, o AI Gateway usa o token OIDC da requisição (sem chave)', async (t) => {
  const saved = { ...process.env };
  t.after(() => {
    process.env = saved;
    globalThis.fetch = realFetch;
  });
  for (const k of ['AI_API_KEY', 'GROQ_API_KEY', 'AI_GATEWAY_API_KEY', 'SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_URL', 'APP_ACCESS_CODE']) {
    delete process.env[k];
  }
  process.env.VERCEL = '1';
  process.env.AI_BASE_URL = 'https://api.groq.com/openai/v1'; // ignorada: AI_GATEWAY_MODEL tem prioridade
  process.env.AI_MODEL = 'outro';
  process.env.AI_GATEWAY_MODEL = 'openai/gpt-oss-120b';

  const realFetch = globalThis.fetch;
  let auth = '';
  let calledUrl = '';
  globalThis.fetch = async (url, opts) => {
    auth = opts.headers.Authorization;
    calledUrl = String(url);
    const reply = { reply: 'Hi there!', translation: 'Oi!', corrections: [], tip: '' };
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(reply) } }] }), { status: 200 });
  };

  const body = { messages: [], level: 'iniciante', persona: 'gentil', topic: 'free talk' };
  const r = await handleChat({ body, headers: { 'x-vercel-oidc-token': 'oidc-token-123' }, ip: '1.1.1.1' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(auth, 'Bearer oidc-token-123');
  assert.ok(calledUrl.startsWith('https://ai-gateway.vercel.sh/v1/'));

  const r2 = await handleChat({ body, headers: {}, ip: '1.1.1.2' });
  assert.equal(r2.status, 503);
});
