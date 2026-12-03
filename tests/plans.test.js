import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultSite, sanitizeSite } from '../lib/site.js';
import { adminLimits, checkCoupon, effectivePlan, planLimits, quote, saoPauloDay } from '../lib/plans.js';

const now = new Date('2026-12-03T15:00:00Z');

test('padrões: Basic grátis com 15 mensagens; Premium R$29,90 / R$97', () => {
  const s = defaultSite();
  assert.equal(s.plans.basic.priceMonth, 0);
  assert.equal(s.plans.basic.dailyMessages, 15);
  assert.deepEqual(s.plans.basic.personas, ['gentil']);
  assert.equal(s.plans.premium.priceMonth, 29.9);
  assert.equal(s.plans.premium.priceYear, 97);
});

test('sanitizeSite limpa endereços, WhatsApp e valores fora do limite', () => {
  const s = sanitizeSite({
    social: { instagram: 'http://inseguro.com', facebook: 'https://facebook.com/x', whatsapp: '+55 (11) 9999-0000' },
    branding: { defaultAccent: 'verde', supportEmail: 'nao-e-email', announcement: 'x'.repeat(500) },
    plans: { premium: { priceMonth: '19,90', personas: ['desbocada', 'hacker'], dailyMessages: -5 } },
    voice: { rate: 9, gender: 'robot' },
  });
  assert.equal(s.social.instagram, '');
  assert.equal(s.social.facebook, 'https://facebook.com/x');
  assert.equal(s.social.whatsapp, '551199990000');
  assert.equal(s.branding.defaultAccent, 'azul');
  assert.equal(s.branding.supportEmail, '');
  assert.equal(s.branding.announcement.length, 200);
  assert.equal(s.plans.premium.priceMonth, 19.9);
  assert.deepEqual(s.plans.premium.personas, ['desbocada']);
  assert.equal(s.plans.premium.dailyMessages, 0);
  assert.equal(s.voice.rate, 1.3);
  assert.equal(s.voice.gender, 'female');
  assert.equal(s.payments.enabled, false);
});

test('plano vencido volta para o Basic', () => {
  assert.equal(effectivePlan(null), 'basic');
  assert.equal(effectivePlan({ plan: 'premium', expires_at: '2026-12-01T00:00:00Z' }, now), 'basic');
  assert.equal(effectivePlan({ plan: 'premium', expires_at: '2027-01-01T00:00:00Z' }, now), 'premium');
  assert.equal(effectivePlan({ plan: 'premium', expires_at: null }, now), 'premium');
});

test('limites: Enterprise usa o limite diário personalizado; Basic ignora', () => {
  const s = defaultSite();
  assert.equal(planLimits(s, { plan: 'enterprise', daily_limit: 50 }, now).dailyMessages, 50);
  assert.equal(planLimits(s, { plan: 'basic', daily_limit: 999 }, now).dailyMessages, 15);
  const basic = planLimits(s, null, now);
  assert.equal(basic.fullReport, false);
  assert.equal(basic.expiresAt, null);
});

test('cupons: porcentagem, valor fixo, vencido, esgotado e ciclo errado', () => {
  const s = defaultSite();
  const pct = { code: 'DEZ', kind: 'percent', value: 10, plans: ['premium'], cycles: ['month', 'year'], active: true, uses: 0 };
  assert.deepEqual(quote(s, 'premium', 'month', pct, now), { plan: 'premium', cycle: 'month', base: 29.9, discount: 2.99, total: 26.91, coupon: { ok: true } });
  const fixed = { ...pct, kind: 'fixed', value: 200 };
  assert.equal(quote(s, 'premium', 'year', fixed, now).total, 0);
  assert.equal(checkCoupon({ ...pct, expires_at: '2026-12-01T00:00:00Z' }, 'premium', 'month', now).ok, false);
  assert.equal(checkCoupon({ ...pct, max_uses: 3, uses: 3 }, 'premium', 'month', now).ok, false);
  assert.equal(checkCoupon({ ...pct, cycles: ['month'] }, 'premium', 'year', now).ok, false);
  assert.equal(checkCoupon({ ...pct, active: false }, 'premium', 'month', now).ok, false);
  assert.equal(quote(s, 'premium', 'month', { ...pct, active: false }, now).total, 29.9);
});

test('dia de Brasília vira à meia-noite de lá, não à de Londres', () => {
  assert.equal(saoPauloDay(new Date('2026-12-04T02:30:00Z')), '2026-12-03');
  assert.equal(saoPauloDay(new Date('2026-12-04T03:30:00Z')), '2026-12-04');
});

test('administrador tem acesso total: melhor plano, todas as tutoras, sem limite diário', () => {
  const site = defaultSite();
  const a = adminLimits(site);
  assert.equal(a.plan, 'enterprise');
  assert.equal(a.dailyMessages, 0);
  assert.deepEqual(a.personas, ['gentil', 'desbocada']);
  assert.equal(a.aiVoice, true);
  assert.equal(a.fullReport, true);
  assert.equal(a.admin, true);
  assert.equal(a.expiresAt, null);
});

import { cleanSource, summarizeFunnel } from '../lib/funnel.js';

test('funil: limpa a origem e calcula as taxas entre etapas', () => {
  assert.equal(cleanSource(''), 'direto');
  assert.equal(cleanSource('Instagram Ads!'), 'instagram-ads');
  const r = summarizeFunnel([
    { day: '2026-12-01', event: 'lp_view', source: 'instagram', campaign: '', count: 80 },
    { day: '2026-12-01', event: 'home_view', source: 'direto', campaign: '', count: 20 },
    { day: '2026-12-01', event: 'lp_cta', source: 'instagram', campaign: '', count: 30 },
    { day: '2026-12-01', event: 'signup', source: 'instagram', campaign: '', count: 10 },
    { day: '2026-12-02', event: 'activated', source: 'instagram', campaign: '', count: 8 },
  ]);
  assert.equal(r.steps[0].count, 100);
  assert.equal(r.steps[1].rate, 30);
  assert.equal(r.steps[2].overall, 10);
  assert.equal(r.steps[3].rate, 80);
  assert.equal(r.sources[0].source, 'instagram');
  assert.equal(r.sources[0].conversion, 12.5);
});
