// Landing page (/conheca/): planos e textos vêm das configurações do site (Painel do Administrador).
import { fetchServerConfig } from './api.js';
import { formatBRL, renderAnnouncement, renderCycleToggle, renderPlans, renderSocial } from './plans-ui.js';
import { captureSource, track } from './funnel.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

/** Quem já entrou neste aparelho vê "Abrir o app" em vez de "Começar grátis". */
function signedIn() {
  try {
    return Boolean(JSON.parse(localStorage.getItem('papo-fluente:auth') || 'null')?.user);
  } catch {
    return false;
  }
}

function markMember() {
  if (!signedIn()) return;
  for (const a of $$('[data-cta]')) {
    a.href = '/#/inicio';
    a.textContent = 'Abrir o app';
  }
  for (const n of $$('[data-guest]')) n.hidden = true;
}

let site = null;
let cycle = 'month';

function renderPlanCards() {
  renderCycleToggle($('#cycle'), cycle, (c) => {
    cycle = c;
    renderPlanCards();
  }, site.plans.premium);
  const member = signedIn();
  renderPlans($('#plans'), site, {
    cycle,
    actionFor: (id) => {
      if (id === 'enterprise') return { label: 'Falar com a gente', href: '/?contato=empresa' };
      if (member) return { label: 'Abrir o app', href: id === 'premium' ? '/#/planos' : '/#/inicio', primary: id === 'basic' };
      if (id === 'basic') return { label: 'Começar grátis', href: '/?entrar=cadastro', primary: true };
      return { label: 'Criar conta e conhecer', href: '/?entrar=cadastro', note: 'Assinatura online em breve.' };
    },
  });
}

async function loadSite() {
  const cfg = await fetchServerConfig();
  site = cfg.site;
  if (!site) return;
  renderAnnouncement($('#announce'), site);
  renderSocial($('#social'), site);
  const p = site.plans.premium;
  if (p?.priceYear) $('#compare-price').textContent = `✓ Grátis, ou ${formatBRL(p.priceYear / 12)}/mês no anual`;
  $('#planos').hidden = false;
  renderPlanCards();
}

function watchScroll() {
  const top = $('#top');
  const sticky = $('#sticky');
  const cta = $('.cta-row');
  const onScroll = () => top.classList.toggle('scrolled', scrollY > 8);
  addEventListener('scroll', onScroll, { passive: true });
  onScroll();
  if ('IntersectionObserver' in window && cta) {
    new IntersectionObserver(([e]) => {
      sticky.hidden = e.isIntersecting || e.boundingClientRect.top > 0;
    }).observe(cta);
  }
}

captureSource();
track('lp_view', { once: 'session' });
// Cliques em "Começar" (inclusive nos cartões de planos, criados depois).
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href^="/?entrar=cadastro"]');
  if (a) track('lp_cta');
});

markMember();
watchScroll();
loadSite();
