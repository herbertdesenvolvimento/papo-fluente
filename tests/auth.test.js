import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bearerToken, verifyUser } from '../lib/auth.js';

const config = { supabaseUrl: 'https://exemplo.supabase.co', supabaseAnonKey: 'anon' };
const TOKEN = 'eyJhbGciOiJIUzI1NiJ9.payload.assinatura';

test('lê só tokens Bearer bem formados', () => {
  assert.equal(bearerToken({ authorization: `Bearer ${TOKEN}` }), TOKEN);
  assert.equal(bearerToken({ authorization: 'Basic abc' }), '');
  assert.equal(bearerToken({ authorization: 'Bearer curto' }), '');
  assert.equal(bearerToken({}), '');
});

test('valida o token no Supabase e guarda o resultado por alguns minutos', async () => {
  let calls = 0;
  const fakeFetch = async (url, opts) => {
    calls += 1;
    assert.equal(url, 'https://exemplo.supabase.co/auth/v1/user');
    assert.equal(opts.headers.Authorization, `Bearer ${TOKEN}`);
    return new Response(JSON.stringify({ id: 'u1', email: 'a@b.com' }), { status: 200 });
  };
  const user = await verifyUser(TOKEN, config, fakeFetch);
  assert.deepEqual(user, { id: 'u1', email: 'a@b.com' });
  await verifyUser(TOKEN, config, fakeFetch);
  assert.equal(calls, 1);
});

test('token inválido vira null; Supabase fora do ar vira erro', async () => {
  const other = `${TOKEN}x`;
  assert.equal(await verifyUser(other, config, async () => new Response('{}', { status: 401 })), null);
  await assert.rejects(verifyUser(`${TOKEN}y`, config, async () => new Response('{}', { status: 500 })));
  assert.equal(await verifyUser('', config), null);
});
