// Funil de vendas: etapas contadas por dia e por origem (sem cookies de terceiros e sem dados pessoais).

/** Etapas, na ordem do funil. */
export const FUNNEL_STEPS = [
  { id: 'visit', label: 'Visitas', events: ['lp_view', 'home_view'] },
  { id: 'cta', label: 'Clicaram em "Começar"', events: ['lp_cta', 'home_cta'] },
  { id: 'signup', label: 'Criaram conta', events: ['signup'] },
  { id: 'activated', label: 'Fizeram a primeira conversa', events: ['activated'] },
  { id: 'limit', label: 'Bateram o limite grátis', events: ['limit_hit'] },
  { id: 'plans', label: 'Viram os planos', events: ['plan_view'] },
  { id: 'premium', label: 'Quiseram o Premium', events: ['premium_interest'] },
];

/** Eventos aceitos pela API (o resto é ignorado). */
export const FUNNEL_EVENTS = [...new Set(FUNNEL_STEPS.flatMap((s) => s.events).concat(['lead']))];

const SOURCE_RE = /[^a-z0-9_-]/g;

/** Origem em minúsculas, só letras, números, - e _ (até 32). Vazio vira "direto". */
export function cleanSource(v) {
  const s = String(v || '').toLowerCase().trim().replace(/\s+/g, '-').replace(SOURCE_RE, '').slice(0, 32);
  return s || 'direto';
}

/** Campanha no mesmo formato (até 48). Pode ficar vazia. */
export function cleanCampaign(v) {
  return String(v || '').toLowerCase().trim().replace(/\s+/g, '-').replace(SOURCE_RE, '').slice(0, 48);
}

/**
 * Resume as linhas do banco ({ day, event, source, campaign, count }) em:
 * steps: [{ id, label, count, rate (em relação à etapa anterior), overall (em relação às visitas) }]
 * sources: [{ source, visits, cta, signup, activated, premium, conversion }]
 */
export function summarizeFunnel(rows) {
  const byEvent = new Map();
  const bySource = new Map();
  for (const r of rows || []) {
    const n = Number(r.count) || 0;
    byEvent.set(r.event, (byEvent.get(r.event) || 0) + n);
    const src = r.source || 'direto';
    if (!bySource.has(src)) bySource.set(src, new Map());
    const m = bySource.get(src);
    m.set(r.event, (m.get(r.event) || 0) + n);
  }
  const sum = (m, events) => events.reduce((t, e) => t + (m.get(e) || 0), 0);
  const pct = (a, b) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);

  const steps = [];
  let prev = null;
  for (const s of FUNNEL_STEPS) {
    const count = sum(byEvent, s.events);
    steps.push({ id: s.id, label: s.label, count, rate: prev === null ? null : pct(count, prev), overall: null });
    prev = count;
  }
  const visits = steps[0].count;
  for (const s of steps) s.overall = pct(s.count, visits);

  const step = (id) => FUNNEL_STEPS.find((s) => s.id === id).events;
  const sources = [...bySource.entries()]
    .map(([source, m]) => {
      const row = {
        source,
        visits: sum(m, step('visit')),
        cta: sum(m, step('cta')),
        signup: sum(m, step('signup')),
        activated: sum(m, step('activated')),
        premium: sum(m, step('premium')),
      };
      row.conversion = pct(row.signup, row.visits);
      return row;
    })
    .sort((a, b) => b.signup - a.signup || b.visits - a.visits);

  return { steps, sources, leads: byEvent.get('lead') || 0 };
}
