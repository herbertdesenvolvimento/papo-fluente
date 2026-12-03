// Painel do Administrador. Usa a mesma conta do app; o servidor confere se o e-mail é de administrador.

import { fetchServerConfig } from './api.js';
import * as auth from './auth.js';
import * as voice from './voice.js';
import { formatBRL } from './plans-ui.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false || v === null || v === undefined) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return node;
}

let toastTimer;
function toast(message) {
  const t = $('#toast');
  t.textContent = message;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 3500);
}

const num = new Intl.NumberFormat('pt-BR');
const fmtDate = (iso) => (iso ? new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short' }).format(new Date(iso)) : '—');
const fmtDay = (day) => {
  const [y, m, d] = day.split('-').map(Number);
  return new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit' }).format(new Date(y, m - 1, d));
};
const PLAN_NAMES = { basic: 'Basic', premium: 'Premium', enterprise: 'Enterprise' };
const PROVIDER_NAMES = { email: 'E-mail e senha', google: 'Google', facebook: 'Facebook', azure: 'Microsoft' };
const CYCLE_NAMES = { month: 'mensal', year: 'anual', custom: 'personalizado' };

/* ---------- conversa com o servidor ---------- */

async function api(action, { method = 'GET', body, params = {} } = {}) {
  const token = await auth.accessToken();
  const qs = new URLSearchParams({ action, ...params }).toString();
  let res;
  try {
    res = await fetch(`/api/admin?${qs}`, {
      method,
      headers: { Accept: 'application/json', Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify({ action, ...body }) : undefined,
      cache: 'no-store',
    });
  } catch {
    throw new Error('Sem conexão com o servidor.');
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* sem corpo */
  }
  if (!res.ok) {
    const err = new Error(data?.error?.message || `Erro ${res.status}.`);
    err.code = data?.error?.code;
    err.status = res.status;
    throw err;
  }
  return data;
}

const post = (action, body) => api(action, { method: 'POST', body });

function confirmBox(text) {
  const d = $('#adm-confirm');
  $('#adm-confirm-text').textContent = text;
  return new Promise((resolve) => {
    d.addEventListener('close', () => resolve(d.returnValue === 'ok'), { once: true });
    d.returnValue = '';
    d.showModal();
  });
}

/* ---------- abas ---------- */

const loaded = new Set();
const loaders = {};

function showTab(id) {
  for (const b of $$('[data-tab]')) b.setAttribute('aria-selected', String(b.dataset.tab === id));
  for (const p of $$('.adm-panel')) p.hidden = p.id !== `tab-${id}`;
  history.replaceState(null, '', `#${id}`);
  if (!loaded.has(id) && loaders[id]) {
    loaded.add(id);
    loaders[id]().catch((err) => {
      loaded.delete(id);
      toast(err.message);
    });
  }
}

/* ---------- visão geral ---------- */

function kpi(label, value, hint) {
  return el('div', { class: 'stat' }, el('span', { class: 'stat-value', text: value }), el('span', { class: 'stat-label', text: label }), hint ? el('span', { class: 'hint', text: hint }) : null);
}

const SVG = 'http://www.w3.org/2000/svg';
function svg(tag, attrs = {}) {
  const n = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  return n;
}

/** Gráfico de barras de uma série (mensagens por dia), com dica ao passar o mouse ou tocar. */
function barChart(host, series) {
  const W = 720;
  const H = 220;
  const pad = { l: 36, r: 8, t: 12, b: 26 };
  const max = Math.max(1, ...series.map((d) => d.messages));
  const step = niceStep(max);
  const top = Math.ceil(max / step) * step;
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;
  const slot = iw / series.length;
  const bw = Math.max(4, slot - 2); // 2px de folga entre barras
  const root = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'bar-svg', role: 'img', 'aria-label': 'Mensagens por dia nos últimos 30 dias' });
  for (let v = 0; v <= top; v += step) {
    const y = pad.t + ih - (v / top) * ih;
    root.append(svg('line', { x1: pad.l, x2: W - pad.r, y1: y, y2: y, class: v === 0 ? 'axis' : 'grid' }));
    const t = svg('text', { x: pad.l - 6, y: y + 4, class: 'tick', 'text-anchor': 'end' });
    t.textContent = num.format(v);
    root.append(t);
  }
  const tip = el('div', { class: 'chart-tip', hidden: true });
  series.forEach((d, i) => {
    const x = pad.l + i * slot + (slot - bw) / 2;
    const h = (d.messages / top) * ih;
    const y = pad.t + ih - h;
    if (h > 0) {
      // Barra com as pontas de cima arredondadas (4px), apoiada na base.
      const r = Math.min(4, bw / 2, h);
      root.append(
        svg('path', {
          class: 'bar-mark',
          d: `M${x},${pad.t + ih} V${y + r} Q${x},${y} ${x + r},${y} H${x + bw - r} Q${x + bw},${y} ${x + bw},${y + r} V${pad.t + ih} Z`,
        }),
      );
    }
    if (i % 5 === 4 || i === series.length - 1) {
      const t = svg('text', { x: x + bw / 2, y: H - 8, class: 'tick', 'text-anchor': 'middle' });
      t.textContent = fmtDay(d.day);
      root.append(t);
    }
    // Área de toque maior que a barra.
    const hit = svg('rect', { x: pad.l + i * slot, y: pad.t, width: slot, height: ih, class: 'bar-hit', tabindex: '0' });
    const show = () => {
      tip.replaceChildren(
        ...[
        el('strong', { text: fmtDay(d.day) }),
        el('span', { text: `${num.format(d.messages)} mensage${d.messages === 1 ? 'm' : 'ns'}` }),
        el('span', { text: `${num.format(d.activeUsers)} aluno${d.activeUsers === 1 ? '' : 's'} ativo${d.activeUsers === 1 ? '' : 's'}` }),
        d.errors ? el('span', { text: `${d.errors} erro${d.errors === 1 ? '' : 's'} da IA` }) : null,
        d.avgSeconds !== null ? el('span', { text: `Resposta média: ${String(d.avgSeconds).replace('.', ',')} s` }) : null,
        ].filter(Boolean),
      );
      tip.hidden = false;
      const pct = ((pad.l + i * slot + slot / 2) / W) * 100;
      tip.style.left = `${pct}%`;
      tip.classList.toggle('flip', pct > 70);
      for (const b of root.querySelectorAll('.bar-hit.on')) b.classList.remove('on');
      hit.classList.add('on');
    };
    hit.addEventListener('mouseenter', show);
    hit.addEventListener('focus', show);
    hit.addEventListener('click', show);
    root.append(hit);
  });
  root.addEventListener('mouseleave', () => {
    tip.hidden = true;
    for (const b of root.querySelectorAll('.bar-hit.on')) b.classList.remove('on');
  });
  host.replaceChildren(root, tip);
}

function niceStep(max) {
  const raw = max / 4;
  const p = 10 ** Math.floor(Math.log10(raw || 1));
  const n = raw / p;
  return Math.max(1, (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p);
}

function breakdown(host, entries, total) {
  host.replaceChildren(
    ...entries.map(([label, n]) => {
      const bar = el('span', { class: 'bd-bar', 'aria-hidden': 'true' });
      bar.style.setProperty('--w', `${total ? Math.round((n / total) * 100) : 0}%`);
      return el('li', {}, el('span', { class: 'bd-label', text: label }), el('strong', { text: num.format(n) }), bar);
    }),
  );
}

loaders.visao = async () => {
  const o = await api('overview');
  const t = o.totals;
  $('#kpis').replaceChildren(
    kpi('Contas', num.format(t.users), `+${num.format(t.new7)} em 7 dias · +${num.format(t.new30)} em 30 dias`),
    kpi('Ativos hoje', num.format(t.activeToday), `${num.format(t.active7)} nos últimos 7 dias`),
    kpi('Mensagens hoje', num.format(t.messagesToday), `${num.format(t.messages7)} em 7 dias · ${num.format(t.messages30)} em 30 dias`),
    kpi('Erros da IA', `${String(t.errorRate30).replace('.', ',')}%`, 'das chamadas em 30 dias'),
    kpi('Custo estimado da IA', formatBRL(t.estCost30), 'nos últimos 30 dias'),
  );
  barChart($('#chart-messages'), o.series);
  $('#table-messages').replaceChildren(
    el(
      'table',
      { class: 'adm-table' },
      el('thead', {}, el('tr', {}, ['Dia', 'Mensagens', 'Alunos ativos', 'Erros', 'Resposta média'].map((h) => el('th', { scope: 'col', text: h })))),
      el(
        'tbody',
        {},
        [...o.series].reverse().map((d) =>
          el(
            'tr',
            {},
            el('td', { text: fmtDay(d.day) }),
            el('td', { text: num.format(d.messages) }),
            el('td', { text: num.format(d.activeUsers) }),
            el('td', { text: num.format(d.errors) }),
            el('td', { text: d.avgSeconds === null ? '—' : `${String(d.avgSeconds).replace('.', ',')} s` }),
          ),
        ),
      ),
    ),
  );
  breakdown($('#plan-counts'), Object.entries(o.planCounts).map(([k, n]) => [PLAN_NAMES[k] || k, n]), t.users);
  breakdown(
    $('#provider-counts'),
    Object.entries(o.providerCounts).sort((a, b) => b[1] - a[1]).map(([k, n]) => [PROVIDER_NAMES[k] || k, n]),
    Object.values(o.providerCounts).reduce((a, b) => a + b, 0),
  );
  $('#cost-note').textContent = 'O custo é uma estimativa (cerca de R$ 0,003 por mensagem de texto). O valor real aparece na sua conta da Vercel (AI Gateway).';
};

/* ---------- usuários ---------- */

const users = { q: '', page: 1, list: [] };

function planCell(u) {
  const parts = [PLAN_NAMES[u.plan] || u.plan];
  if (u.planSaved !== u.plan) parts.push(`(${PLAN_NAMES[u.planSaved]} vencido)`);
  else if (u.plan !== 'basic' && u.cycle) parts.push(CYCLE_NAMES[u.cycle] || '');
  if (u.plan !== 'basic' && u.expiresAt) parts.push(`até ${fmtDate(u.expiresAt)}`);
  return parts.filter(Boolean).join(' ');
}

async function loadUsers() {
  $('#user-count').textContent = 'Carregando…';
  const data = await api('users', { params: { q: users.q, page: String(users.page) } });
  users.list = data.users;
  $('#user-count').textContent = `${num.format(data.total)} conta${data.total === 1 ? '' : 's'}${users.q ? ` encontrada${data.total === 1 ? '' : 's'}` : ''}.`;
  $('#user-table').replaceChildren(
    el('thead', {}, el('tr', {}, ['Nome', 'E-mail', 'Entra com', 'Criada em', 'Plano', 'Mensagens (7d / 30d)', 'Último uso', ''].map((h) => el('th', { scope: 'col', text: h })))),
    el(
      'tbody',
      {},
      data.users.map((u) =>
        el(
          'tr',
          {},
          el('td', { text: u.name || '—' }),
          el('td', { class: 'nowrap', text: u.email }),
          el('td', { text: (u.providers.length ? u.providers : ['email']).map((p) => PROVIDER_NAMES[p] || p).join(', ') }),
          el('td', { text: fmtDate(u.createdAt) }),
          el('td', { text: planCell(u) }),
          el('td', { text: `${num.format(u.messages7)} / ${num.format(u.messages30)}` }),
          el('td', { text: u.lastActiveDay ? fmtDay(u.lastActiveDay) : '—' }),
          el('td', {}, el('button', { type: 'button', class: 'btn btn-sm btn-ghost', text: 'Mudar plano', onclick: () => openPlanDialog(u) })),
        ),
      ),
    ),
  );
  const pages = Math.ceil(data.total / data.pageSize);
  $('#user-pager').replaceChildren(
    ...(pages > 1
      ? [
          el('button', { type: 'button', class: 'btn btn-sm btn-ghost', text: 'Anterior', disabled: users.page <= 1, onclick: () => ((users.page -= 1), loadUsers()) }),
          el('span', { class: 'muted', text: `Página ${users.page} de ${pages}` }),
          el('button', { type: 'button', class: 'btn btn-sm btn-ghost', text: 'Próxima', disabled: users.page >= pages, onclick: () => ((users.page += 1), loadUsers()) }),
        ]
      : []),
  );
}
loaders.usuarios = loadUsers;

let editingUser = null;
function openPlanDialog(u) {
  editingUser = u;
  $('#plan-dialog-who').textContent = `${u.name ? `${u.name} · ` : ''}${u.email}`;
  $('#pd-plan').value = u.planSaved;
  $('#pd-cycle').value = u.cycle || 'month';
  $('#pd-expires').value = u.expiresAt ? u.expiresAt.slice(0, 10) : '';
  $('#pd-limit').value = u.dailyLimit ?? '';
  $('#pd-note').value = u.note || '';
  $('#pd-error').textContent = '';
  syncPlanDialog();
  $('#plan-dialog').showModal();
}
function syncPlanDialog() {
  const basic = $('#pd-plan').value === 'basic';
  for (const id of ['#pd-cycle', '#pd-expires', '#pd-limit', '#pd-note']) $(id).closest('.field').hidden = basic;
}
/** Sugere a validade ao escolher o ciclo (1 mês ou 1 ano a partir de hoje). */
function suggestExpiry() {
  const c = $('#pd-cycle').value;
  if (c === 'custom') return;
  const d = new Date();
  if (c === 'month') d.setMonth(d.getMonth() + 1);
  else d.setFullYear(d.getFullYear() + 1);
  $('#pd-expires').value = d.toISOString().slice(0, 10);
}

/* ---------- planos e preços / vozes / personalização (todas salvam as configurações do site) ---------- */

let site = null;
async function loadSiteSettings() {
  if (!site) site = await api('settings');
  return site;
}
async function saveSite(mutate, okMessage) {
  const next = structuredClone(await loadSiteSettings());
  mutate(next);
  site = await post('settings', { site: next });
  toast(okMessage);
}

const PERSONA_LABELS = { gentil: 'Gentil', desbocada: 'Desbocada (18+)' };

function planEditor(id, p) {
  const f = (name, label, input) => el('div', { class: 'field' }, el('label', { for: `p-${id}-${name}`, text: label }), input);
  const paid = id === 'premium';
  return el(
    'fieldset',
    { class: 'card plan-edit', 'data-plan': id },
    el('legend', { text: PLAN_NAMES[id] + (id === 'basic' ? ' (grátis)' : id === 'enterprise' ? ' (sob medida)' : '') }),
    f('name', 'Nome', el('input', { id: `p-${id}-name`, maxlength: '30', value: p.name })),
    f('tagline', 'Frase curta', el('input', { id: `p-${id}-tagline`, maxlength: '80', value: p.tagline })),
    paid ? f('priceMonth', 'Preço mensal (R$)', el('input', { id: `p-${id}-priceMonth`, inputmode: 'decimal', value: String(p.priceMonth).replace('.', ',') })) : null,
    paid ? f('priceYear', 'Preço anual (R$)', el('input', { id: `p-${id}-priceYear`, inputmode: 'decimal', value: String(p.priceYear).replace('.', ',') })) : null,
    f('dailyMessages', id === 'basic' ? 'Mensagens por dia' : 'Mensagens por dia (uso justo)', el('input', { id: `p-${id}-dailyMessages`, type: 'number', min: '0', value: String(p.dailyMessages) })),
    el(
      'fieldset',
      { class: 'adm-checks' },
      el('legend', { text: 'Tutoras liberadas' }),
      Object.entries(PERSONA_LABELS).map(([pid, label]) =>
        el('label', { class: 'check' }, el('input', { type: 'checkbox', 'data-persona': pid, checked: p.personas.includes(pid) }), ` ${label}`),
      ),
    ),
    el('label', { class: 'check' }, el('input', { type: 'checkbox', id: `p-${id}-fullReport`, checked: p.fullReport }), ' Relatório de progresso completo'),
    f('features', 'Benefícios mostrados no cartão (um por linha)', el('textarea', { id: `p-${id}-features`, rows: '5', text: p.features.join('\n') })),
  );
}

loaders.planos = async () => {
  const s = await loadSiteSettings();
  $('#plans-editor').replaceChildren(...['basic', 'premium', 'enterprise'].map((id) => planEditor(id, s.plans[id])));
};

loaders.vozes = async () => {
  const s = await loadSiteSettings();
  $('#v-accent').value = s.voice.accent;
  $('#v-gender').value = s.voice.gender;
  $('#v-ptgender').value = s.voice.ptGender || 'female';
  $('#v-rate').value = String(s.voice.rate);
  $('#v-rate-out').textContent = `${Number(s.voice.rate).toFixed(2)}x`;
  $('#v-natural').checked = s.voice.preferNatural;
};

function voiceFromForm() {
  return {
    accent: $('#v-accent').value,
    gender: $('#v-gender').value,
    ptGender: $('#v-ptgender').value,
    rate: Number($('#v-rate').value),
    preferNatural: $('#v-natural').checked,
  };
}

loaders.visual = async () => {
  const s = await loadSiteSettings();
  $('#s-accent').value = s.branding.defaultAccent;
  $('#s-support').value = s.branding.supportEmail;
  $('#s-announce').value = s.branding.announcement;
  $('#s-title').value = s.home.heroTitle;
  $('#s-sub').value = s.home.heroSubtitle;
  $('#s-cta').value = s.home.ctaLabel;
  for (const k of ['instagram', 'facebook', 'youtube', 'tiktok', 'whatsapp']) $(`#s-${k}`).value = s.social[k] || '';
};

/* ---------- cupons ---------- */

function couponValue(c) {
  return c.kind === 'percent' ? `${String(c.value).replace('.', ',')}%` : formatBRL(c.value);
}

async function loadCoupons() {
  const { coupons } = await api('coupons');
  $('#coupon-table').replaceChildren(
    el('thead', {}, el('tr', {}, ['Código', 'Desconto', 'Vale para', 'Validade', 'Usos', 'Situação', ''].map((h) => el('th', { scope: 'col', text: h })))),
    el(
      'tbody',
      {},
      coupons.length
        ? coupons.map((c) => {
            const expired = c.expires_at && new Date(c.expires_at) <= new Date();
            return el(
              'tr',
              {},
              el('td', {}, el('strong', { text: c.code }), c.note ? el('div', { class: 'hint', text: c.note }) : null),
              el('td', { text: couponValue(c) }),
              el('td', { text: (c.cycles || []).map((x) => (x === 'year' ? 'anual' : 'mensal')).join(' e ') }),
              el('td', { text: c.expires_at ? fmtDate(c.expires_at) : 'Sem prazo' }),
              el('td', { text: `${num.format(c.uses || 0)}${c.max_uses ? ` de ${num.format(c.max_uses)}` : ''}` }),
              el('td', { text: !c.active ? 'Desativado' : expired ? 'Vencido' : 'Ativo' }),
              el(
                'td',
                { class: 'nowrap' },
                el('button', { type: 'button', class: 'btn btn-sm btn-ghost', text: 'Editar', onclick: () => editCoupon(c) }),
                ' ',
                el('button', {
                  type: 'button',
                  class: 'btn btn-sm btn-danger',
                  text: 'Apagar',
                  onclick: async () => {
                    if (!(await confirmBox(`Apagar o cupom ${c.code}? Quem ainda não usou não vai conseguir mais.`))) return;
                    try {
                      await post('delete-coupon', { code: c.code });
                      toast('Cupom apagado.');
                      loadCoupons();
                    } catch (err) {
                      toast(err.message);
                    }
                  },
                }),
              ),
            );
          })
        : [el('tr', {}, el('td', { colspan: '7', class: 'muted', text: 'Nenhum cupom ainda. Crie o primeiro acima.' }))],
    ),
  );
}
loaders.cupons = loadCoupons;

function editCoupon(c) {
  $('#coupon-edit-title').textContent = `Editar cupom ${c.code}`;
  $('#c-code').value = c.code;
  $('#c-code').readOnly = true;
  $('#c-kind').value = c.kind;
  $('#c-value').value = String(c.value).replace('.', ',');
  $('#c-expires').value = c.expires_at ? c.expires_at.slice(0, 10) : '';
  $('#c-max').value = c.max_uses ?? '';
  $('#c-note').value = c.note || '';
  $('#c-month').checked = (c.cycles || []).includes('month');
  $('#c-year').checked = (c.cycles || []).includes('year');
  $('#c-active').checked = c.active;
  $('#coupon-error').textContent = '';
  $('#coupon-edit').scrollIntoView({ block: 'start' });
  $('#c-value').focus({ preventScroll: true });
}
function resetCoupon() {
  $('#coupon-edit').reset();
  $('#c-code').readOnly = false;
  $('#coupon-edit-title').textContent = 'Novo cupom';
  $('#coupon-error').textContent = '';
}

/* ---------- contatos ---------- */

const LEAD_STATUS = ['novo', 'em contato', 'fechado', 'descartado'];
async function loadLeads() {
  const { leads } = await api('leads');
  $('#lead-list').replaceChildren(
    ...(leads.length
      ? leads.map((l) =>
          el(
            'article',
            { class: 'card lead' },
            el('h2', { text: l.company ? `${l.company} — ${l.name}` : l.name }),
            el('p', {}, el('a', { href: `mailto:${l.email}`, text: l.email }), l.phone ? ` · ${l.phone}` : '', l.seats ? ` · ${num.format(l.seats)} alunos` : ''),
            l.message ? el('p', { class: 'lead-msg', text: l.message }) : null,
            el(
              'div',
              { class: 'row wrap' },
              el('span', { class: 'hint', text: `Recebido em ${fmtDate(l.created_at)}` }),
              el('label', { class: 'visually-hidden', for: `lead-st-${l.id}`, text: 'Situação' }),
              el(
                'select',
                {
                  id: `lead-st-${l.id}`,
                  onchange: async (e) => {
                    try {
                      await post('lead-status', { id: l.id, status: e.target.value });
                      toast('Situação atualizada.');
                    } catch (err) {
                      toast(err.message);
                    }
                  },
                },
                LEAD_STATUS.map((s) => el('option', { value: s, selected: s === l.status, text: s[0].toUpperCase() + s.slice(1) })),
              ),
            ),
          ),
        )
      : [el('p', { class: 'muted', text: 'Nenhum contato ainda.' })]),
  );
}
loaders.contatos = loadLeads;

/* ---------- funil e divulgação ---------- */

const FUNNEL_SQL = `create table if not exists public.funnel_daily (
  day date not null,
  event text not null check (char_length(event) between 1 and 40),
  source text not null default 'direto' check (char_length(source) between 1 and 32),
  campaign text not null default '' check (char_length(campaign) <= 48),
  count int not null default 0,
  primary key (day, event, source, campaign)
);
alter table public.funnel_daily enable row level security;
revoke all on public.funnel_daily from anon, authenticated;

create or replace function public.funnel_hit(p_day date, p_event text, p_source text, p_campaign text)
returns void language sql security definer set search_path = public as $$
  insert into public.funnel_daily (day, event, source, campaign, count)
  values (p_day, p_event, p_source, p_campaign, 1)
  on conflict (day, event, source, campaign) do update set count = funnel_daily.count + 1;
$$;
revoke execute on function public.funnel_hit(date, text, text, text) from public, anon, authenticated;
grant execute on function public.funnel_hit(date, text, text, text) to service_role;`;

const SOURCE_NAMES = { direto: 'Direto / sem origem', 'outros-sites': 'Outros sites', indicacao: 'Indicação' };
const pct = (v) => (v === null || v === undefined ? '—' : `${String(v).replace('.', ',')}%`);

async function copyText(text, done = 'Copiado!') {
  try {
    await navigator.clipboard.writeText(text);
    toast(done);
  } catch {
    toast('Não consegui copiar. Selecione o texto e copie manualmente.');
  }
}

async function loadFunnel() {
  const days = $('#funnel-days').value;
  const r = await api('funnel', { params: { days } });
  $('#funnel-setup').hidden = r.ready;
  $('#funnel-report').hidden = !r.ready;
  if (!r.ready) {
    $('#funnel-sql').textContent = FUNNEL_SQL;
    return;
  }
  const top = Math.max(1, ...r.steps.map((s) => s.count));
  $('#funnel-steps').replaceChildren(
    ...r.steps.map((s, i) => {
      const li = el(
        'li',
        {},
        el('span', {}, el('strong', { text: s.label })),
        el('span', { class: 'nowrap' }, el('strong', { text: num.format(s.count) }), i ? el('span', { class: 'hint', text: ` · ${pct(s.rate)}` }) : null),
        el('span', { class: 'bd-bar' }),
      );
      li.querySelector('.bd-bar').style.setProperty('--w', `${(s.count / top) * 100}%`);
      return li;
    }),
  );
  const head = el('tr', {}, ...['Origem', 'Visitas', 'Cliques', 'Cadastros', 'Conversaram', 'Premium', 'Conversão'].map((t) => el('th', { scope: 'col', text: t })));
  const rows = r.sources.length
    ? r.sources.map((s) =>
        el(
          'tr',
          {},
          el('th', { scope: 'row', text: SOURCE_NAMES[s.source] || s.source }),
          ...[s.visits, s.cta, s.signup, s.activated, s.premium].map((n) => el('td', { text: num.format(n) })),
          el('td', { text: pct(s.conversion) }),
        ),
      )
    : [el('tr', {}, el('td', { colspan: 7, class: 'muted', text: 'Ainda sem visitas neste período.' }))];
  $('#funnel-sources').replaceChildren(el('thead', {}, head), el('tbody', {}, ...rows));
  const camps = Object.entries(r.campaigns || {}).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
  $('#funnel-campaigns').replaceChildren(
    ...(camps.length
      ? camps.map(([name, n]) => el('li', {}, el('span', { text: name }), el('strong', { text: num.format(n) })))
      : [el('li', { class: 'muted', text: 'Nenhum cadastro veio de link com campanha ainda.' })]),
  );
}

function slug(v) {
  return String(v || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

function updateLink() {
  const url = new URL($('#link-page').value, location.origin);
  url.searchParams.set('utm_source', $('#link-source').value);
  const c = slug($('#link-campaign').value);
  if (c) url.searchParams.set('utm_campaign', c);
  $('#link-url').value = url.toString();
}

function bindFunnel() {
  $('#funnel-days').addEventListener('change', () => loadFunnel().catch((err) => toast(err.message)));
  $('#funnel-sql-copy').addEventListener('click', () => copyText(FUNNEL_SQL, 'Texto copiado. Agora cole no SQL Editor do Supabase.'));
  for (const id of ['#link-source', '#link-campaign', '#link-page']) $(id).addEventListener('input', updateLink);
  $('#link-form').addEventListener('submit', (e) => e.preventDefault());
  $('#link-copy').addEventListener('click', () => copyText($('#link-url').value, 'Link copiado!'));
  updateLink();
}

loaders.funil = loadFunnel;

/* ---------- administradores ---------- */

async function loadAdmins() {
  const { admins, me } = await api('admins');
  $('#admin-list').replaceChildren(
    ...admins.map((a) =>
      el(
        'li',
        {},
        el('span', { text: a.email }),
        a.email.toLowerCase() === String(me).toLowerCase()
          ? el('span', { class: 'muted', text: '(você)' })
          : el('button', {
              type: 'button',
              class: 'btn btn-sm btn-danger',
              text: 'Remover',
              onclick: async () => {
                if (!(await confirmBox(`Tirar o acesso de ${a.email} ao painel?`))) return;
                try {
                  await post('remove-admin', { email: a.email });
                  toast('Acesso removido.');
                  loadAdmins();
                } catch (err) {
                  toast(err.message);
                }
              },
            }),
      ),
    ),
  );
}
loaders.admins = loadAdmins;

/* ---------- eventos ---------- */

function bind() {
  bindFunnel();
  for (const b of $$('[data-tab]')) b.addEventListener('click', () => showTab(b.dataset.tab));
  $('.adm-tabs').addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    const tabs = $$('[data-tab]');
    const i = tabs.indexOf(document.activeElement);
    if (i < 0) return;
    const next = tabs[(i + (e.key === 'ArrowLeft' ? -1 : 1) + tabs.length) % tabs.length];
    next.focus();
    showTab(next.dataset.tab);
  });

  $('#user-search').addEventListener('submit', (e) => {
    e.preventDefault();
    users.q = $('#user-q').value.trim();
    users.page = 1;
    loadUsers().catch((err) => toast(err.message));
  });

  $('#pd-plan').addEventListener('change', () => {
    syncPlanDialog();
    if ($('#pd-plan').value !== 'basic' && !$('#pd-expires').value) suggestExpiry();
  });
  $('#pd-cycle').addEventListener('change', suggestExpiry);
  $('#pd-cancel').addEventListener('click', () => $('#plan-dialog').close());
  $('#plan-dialog-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const plan = $('#pd-plan').value;
    const expires = $('#pd-expires').value;
    try {
      await post('set-plan', {
        userId: editingUser.id,
        plan,
        cycle: $('#pd-cycle').value,
        // Vale até o fim do dia escolhido, no horário de Brasília.
        expiresAt: expires ? `${expires}T23:59:59-03:00` : null,
        dailyLimit: $('#pd-limit').value,
        note: $('#pd-note').value,
      });
      $('#plan-dialog').close();
      toast(`Plano de ${editingUser.email} atualizado para ${PLAN_NAMES[plan]}.`);
      loaded.delete('visao');
      loadUsers();
    } catch (err) {
      $('#pd-error').textContent = err.message;
    }
  });

  $('#plans-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await saveSite((s) => {
        for (const box of $$('.plan-edit')) {
          const id = box.dataset.plan;
          const p = s.plans[id];
          const v = (name) => $(`#p-${id}-${name}`)?.value;
          p.name = v('name');
          p.tagline = v('tagline');
          if (id === 'premium') {
            p.priceMonth = v('priceMonth');
            p.priceYear = v('priceYear');
          }
          p.dailyMessages = Number(v('dailyMessages'));
          p.personas = $$('[data-persona]', box).filter((c) => c.checked).map((c) => c.dataset.persona);
          p.fullReport = $(`#p-${id}-fullReport`).checked;
          p.features = v('features').split('\n').map((x) => x.trim()).filter(Boolean);
        }
      }, 'Planos salvos.');
      loaders.planos();
    } catch (err) {
      toast(err.message);
    }
  });

  $('#coupon-reset').addEventListener('click', resetCoupon);
  $('#coupon-edit').addEventListener('submit', async (e) => {
    e.preventDefault();
    const cycles = [$('#c-month').checked && 'month', $('#c-year').checked && 'year'].filter(Boolean);
    const expires = $('#c-expires').value;
    try {
      await post('coupon', {
        code: $('#c-code').value,
        kind: $('#c-kind').value,
        value: $('#c-value').value,
        cycles,
        expiresAt: expires ? `${expires}T23:59:59-03:00` : null,
        maxUses: $('#c-max').value === '' ? null : Number($('#c-max').value),
        active: $('#c-active').checked,
        note: $('#c-note').value,
      });
      toast('Cupom salvo.');
      resetCoupon();
      loadCoupons();
    } catch (err) {
      $('#coupon-error').textContent = err.message;
    }
  });

  $('#v-rate').addEventListener('input', (e) => ($('#v-rate-out').textContent = `${Number(e.target.value).toFixed(2)}x`));
  $('#v-test').addEventListener('click', async () => {
    const v = voiceFromForm();
    voice.configureDefaults(v);
    voice.unlockSpeech();
    // O navegador carrega a lista de vozes aos poucos: espera um instante se ainda estiver vazia.
    if (voice.voiceSupport.output && !speechSynthesis.getVoices().length) {
      await new Promise((r) => {
        voice.onVoicesChanged(r);
        setTimeout(r, 1500);
      });
    }
    const ok = voice.voiceSupport.output;
    voice.speakSequence(
      [
        { text: "Hi! I'm your English tutor. Let's practice together.", lang: 'en-US' },
        { text: 'E quando você errar, eu explico tudo em português.', lang: 'pt-BR' },
      ],
      { rate: 0.95 * v.rate },
    );
    const en = voice.listEnglishVoices();
    const pt = voice.listPortugueseVoices();
    const ptMale = pt.filter((x) => voice.voiceGender(x) === 'male').length;
    const ptFemale = pt.filter((x) => voice.voiceGender(x) === 'female').length;
    const chosen = voice.portugueseVoiceFor('');
    $('#v-which').textContent = ok
      ? `Este aparelho tem ${en.length} voz${en.length === 1 ? '' : 'es'} em inglês e ${pt.length} em português (${ptFemale} feminina${ptFemale === 1 ? '' : 's'}, ${ptMale} masculina${ptMale === 1 ? '' : 's'}). Em português, tocou: ${chosen ? chosen.name : 'nenhuma'}. Cada aluno ouve a voz mais parecida que existir no aparelho dele.`
      : 'Este navegador não fala em voz alta.';
  });
  $('#voice-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await saveSite((s) => (s.voice = voiceFromForm()), 'Vozes salvas.');
    } catch (err) {
      toast(err.message);
    }
  });

  $('#visual-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await saveSite((s) => {
        s.branding.defaultAccent = $('#s-accent').value;
        s.branding.supportEmail = $('#s-support').value.trim();
        s.branding.announcement = $('#s-announce').value.trim();
        s.home.heroTitle = $('#s-title').value.trim();
        s.home.heroSubtitle = $('#s-sub').value.trim();
        s.home.ctaLabel = $('#s-cta').value.trim();
        for (const k of ['instagram', 'facebook', 'youtube', 'tiktok', 'whatsapp']) s.social[k] = $(`#s-${k}`).value.trim();
      }, 'Personalização salva.');
      // O servidor descarta endereços inválidos (sem https://): avisa se algum sumiu.
      const lost = ['instagram', 'facebook', 'youtube', 'tiktok'].filter((k) => $(`#s-${k}`).value.trim() && !site.social[k]);
      loaders.visual();
      if (lost.length) toast(`Não salvei: ${lost.join(', ')} (o endereço precisa começar com https://).`);
    } catch (err) {
      toast(err.message);
    }
  });

  $('#admin-add').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await post('add-admin', { email: $('#admin-email').value });
      $('#admin-email').value = '';
      toast('Administrador adicionado.');
      loadAdmins();
    } catch (err) {
      toast(err.message);
    }
  });
}

/* ---------- início ---------- */

function gate(text, link) {
  const g = $('#adm-gate');
  g.replaceChildren(text, link ? el('span', {}, ' ', el('a', { href: link.href, text: link.label })) : '');
  g.hidden = false;
  $('#adm-app').hidden = true;
}

async function init() {
  const cfg = await fetchServerConfig();
  if (!cfg.auth) return gate('Este servidor não usa contas, então não há painel.', { href: '/', label: 'Voltar ao app' });
  auth.configure(cfg.auth);
  const session = await auth.getSession();
  if (!session) return gate('Entre no app com a sua conta de administrador e depois volte aqui.', { href: '/', label: 'Ir para o login' });
  try {
    const me = await api('me');
    $('#adm-who').textContent = me.email;
  } catch (err) {
    if (err.code === 'not_admin') return gate(`A conta ${session.user.email} não tem acesso ao painel.`, { href: '/', label: 'Voltar ao app' });
    return gate(err.message);
  }
  $('#adm-gate').hidden = true;
  $('#adm-app').hidden = false;
  bind();
  const first = location.hash.slice(1);
  showTab($(`[data-tab="${first}"]`) ? first : 'visao');
}

init();
