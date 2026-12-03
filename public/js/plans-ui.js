// Cartões de planos, usados na página inicial e na tela "Planos" do app.
// Os dados (nomes, preços, benefícios) vêm das configurações do site,
// editáveis no Painel do Administrador.

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
export const formatBRL = (n) => brl.format(Number(n) || 0);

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

/** Quanto o anual economiza em relação a 12 meses (em %), ou 0. */
export function yearlySavings(plan) {
  const full = plan.priceMonth * 12;
  if (!full || !plan.priceYear || plan.priceYear >= full) return 0;
  return Math.round((1 - plan.priceYear / full) * 100);
}

/** Botões "Mensal / Anual". */
export function renderCycleToggle(host, cycle, onChange, premium) {
  const save = premium ? yearlySavings(premium) : 0;
  const opts = [
    ['month', 'Mensal'],
    ['year', save ? `Anual (economize ${save}%)` : 'Anual'],
  ];
  host.replaceChildren(
    ...opts.map(([id, label]) =>
      el('button', {
        type: 'button',
        role: 'radio',
        'aria-checked': String(cycle === id),
        text: label,
        onclick: () => onChange(id),
      }),
    ),
  );
}

function priceBlock(id, plan, cycle, q) {
  if (id === 'enterprise') return el('p', { class: 'plan-price' }, el('strong', { text: 'Sob medida' }));
  const base = cycle === 'year' ? plan.priceYear : plan.priceMonth;
  if (!base) return el('p', { class: 'plan-price' }, el('strong', { text: 'Grátis' }), el('span', { text: ' para sempre' }));
  const per = cycle === 'year' ? '/ano' : '/mês';
  const total = q && q.discount > 0 ? q.total : base;
  return el(
    'div',
    { class: 'plan-price-wrap' },
    el(
      'p',
      { class: 'plan-price' },
      q && q.discount > 0 ? el('s', { class: 'muted', text: formatBRL(base) }) : null,
      q && q.discount > 0 ? ' ' : null,
      el('strong', { text: formatBRL(total) }),
      el('span', { text: per }),
    ),
    cycle === 'year' ? el('p', { class: 'hint', text: `Equivale a ${formatBRL(total / 12)} por mês` }) : null,
    q && q.discount > 0 ? el('p', { class: 'plan-discount', text: `Cupom aplicado: −${formatBRL(q.discount)}` }) : null,
  );
}

/**
 * Desenha os cartões.
 * opts.actionFor(id) => { label, onClick?, href?, primary?, disabled?, note? }
 * opts.current: id do plano atual da pessoa (marca o cartão)
 * opts.quote: preço calculado com cupom para o Premium
 */
export function renderPlans(host, site, { cycle = 'month', actionFor, current = null, quote = null } = {}) {
  const ids = ['basic', 'premium', 'enterprise'];
  host.replaceChildren(
    ...ids.map((id) => {
      const plan = site.plans[id];
      const action = actionFor(id);
      const isCurrent = current === id;
      const btnAttrs = {
        class: `btn ${action.primary ? 'btn-primary' : 'btn-ghost'} btn-block`,
        text: action.label,
      };
      const btn = action.href
        ? el('a', { ...btnAttrs, href: action.href })
        : el('button', { ...btnAttrs, type: 'button', disabled: Boolean(action.disabled), onclick: action.onClick });
      return el(
        'article',
        { class: `plan plan-${id}${id === 'premium' ? ' plan-featured' : ''}${isCurrent ? ' plan-current-card' : ''}`, 'aria-labelledby': `plan-h-${host.id}-${id}` },
        id === 'premium' ? el('p', { class: 'plan-badge', text: 'Mais escolhido' }) : null,
        isCurrent ? el('p', { class: 'plan-badge plan-badge-current', text: 'Seu plano' }) : null,
        el('h3', { id: `plan-h-${host.id}-${id}`, text: plan.name }),
        plan.tagline ? el('p', { class: 'muted plan-tagline', text: plan.tagline }) : null,
        priceBlock(id, plan, cycle, id === 'premium' ? quote : null),
        el('ul', { class: 'plan-features' }, plan.features.map((f) => el('li', { text: f }))),
        btn,
        action.note ? el('p', { class: 'hint plan-note', text: action.note }) : null,
      );
    }),
  );
}

/** Aviso do topo (definido no Painel). */
export function renderAnnouncement(node, site) {
  const text = site?.branding?.announcement || '';
  node.textContent = text;
  node.hidden = !text;
}

const SOCIAL_LABELS = { instagram: 'Instagram', facebook: 'Facebook', youtube: 'YouTube', tiktok: 'TikTok', whatsapp: 'WhatsApp' };

/** Links das redes sociais. Devolve quantos foram mostrados. */
export function renderSocial(list, site) {
  const social = site?.social || {};
  const items = Object.entries(SOCIAL_LABELS)
    .filter(([id]) => social[id])
    .map(([id, label]) => {
      const href = id === 'whatsapp' ? `https://wa.me/${social[id]}` : social[id];
      return el('li', {}, el('a', { href, class: `btn btn-ghost social-${id}`, target: '_blank', rel: 'noopener noreferrer', text: label }));
    });
  list.replaceChildren(...items);
  return items.length;
}
