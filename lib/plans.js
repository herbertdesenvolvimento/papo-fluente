// Regras dos planos e dos cupons. Funções puras (fáceis de testar).

import { PERSONA_IDS, PLAN_IDS } from './site.js';

/** Dia de hoje no horário de Brasília, no formato AAAA-MM-DD. */
export function saoPauloDay(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** Plano que vale agora: plano vencido volta para o Basic. */
export function effectivePlan(sub, now = new Date()) {
  if (!sub || !PLAN_IDS.includes(sub.plan)) return 'basic';
  if (sub.plan !== 'basic' && sub.expires_at && new Date(sub.expires_at) <= now) return 'basic';
  return sub.plan;
}

/** Limites do plano, com o limite diário personalizado da conta (Enterprise) quando houver. */
export function planLimits(site, sub, now = new Date()) {
  const id = effectivePlan(sub, now);
  const p = site.plans[id];
  const custom = id !== 'basic' && Number.isInteger(sub?.daily_limit) ? sub.daily_limit : null;
  return {
    plan: id,
    planName: p.name,
    dailyMessages: custom ?? p.dailyMessages,
    personas: p.personas,
    aiVoice: p.aiVoice,
    fullReport: p.fullReport,
    expiresAt: id === 'basic' ? null : sub?.expires_at || null,
  };
}

/**
 * Administrador: acesso total a tudo, independentemente do plano cadastrado.
 * Melhor plano (Enterprise), todas as tutoras, voz de IA, relatório completo e sem limite diário.
 */
export function adminLimits(site) {
  const best = site.plans.enterprise || site.plans.premium;
  return {
    plan: 'enterprise',
    planName: `${best?.name || 'Enterprise'} · Administrador`,
    dailyMessages: 0, // 0 = sem limite
    personas: [...PERSONA_IDS],
    aiVoice: true,
    fullReport: true,
    expiresAt: null,
    admin: true,
  };
}

export const COUPON_RE = /^[A-Z0-9_-]{3,24}$/;

export function normalizeCode(code) {
  return typeof code === 'string' ? code.trim().toUpperCase() : '';
}

const round2 = (n) => Math.round(n * 100) / 100;

/** Confere se o cupom vale para o plano e o ciclo. Devolve { ok, reason }. */
export function checkCoupon(coupon, planId, cycle, now = new Date()) {
  if (!coupon || !coupon.active) return { ok: false, reason: 'Cupom inválido ou desativado.' };
  if (coupon.expires_at && new Date(coupon.expires_at) <= now) return { ok: false, reason: 'Este cupom já venceu.' };
  if (coupon.max_uses && coupon.uses >= coupon.max_uses) return { ok: false, reason: 'Este cupom já foi usado o máximo de vezes.' };
  if (Array.isArray(coupon.plans) && !coupon.plans.includes(planId)) return { ok: false, reason: 'Este cupom não vale para este plano.' };
  if (Array.isArray(coupon.cycles) && !coupon.cycles.includes(cycle)) {
    return { ok: false, reason: cycle === 'year' ? 'Este cupom não vale para o plano anual.' : 'Este cupom não vale para o plano mensal.' };
  }
  return { ok: true };
}

/** Preço do plano no ciclo, com o desconto do cupom (se houver e valer). */
export function quote(site, planId, cycle, coupon = null, now = new Date()) {
  const p = site.plans[planId];
  if (!p || !['month', 'year'].includes(cycle)) return null;
  const base = cycle === 'year' ? p.priceYear : p.priceMonth;
  let discount = 0;
  let couponResult = null;
  if (coupon) {
    couponResult = checkCoupon(coupon, planId, cycle, now);
    if (couponResult.ok) {
      const value = Number(coupon.value);
      discount = coupon.kind === 'percent' ? (base * Math.min(100, value)) / 100 : Math.min(base, value);
    }
  }
  discount = round2(discount);
  return { plan: planId, cycle, base: round2(base), discount, total: round2(Math.max(0, base - discount)), coupon: couponResult };
}
