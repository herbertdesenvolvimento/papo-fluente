import { LEVELS, TOPICS, levelLabel } from './topics.js';
import * as store from './storage.js';
import { fetchServerConfig, sendToTutor, fetchMe, siteAction, ApiError } from './api.js';
import { formatBRL, renderCycleToggle, renderPlans, renderAnnouncement, renderSocial } from './plans-ui.js';
import { demoOpening, demoReply } from './demo.js';
import * as voice from './voice.js';
import { isGoodRepeat, practiceLine } from './practice.js';
import * as auth from './auth.js';
import { captureSource, track } from './funnel.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const PERSONA_INFO = {
  gentil: { label: 'Gentil', desc: 'Paciente e encorajadora' },
  desbocada: { label: 'Desbocada', desc: '18+, sarcástica, com palavrões' },
};

const app = {
  server: { mode: 'demo', providerHost: null, model: null, accessCodeRequired: false, reachable: false },
  sessionId: null,
  pending: false,
  controller: null,
  lastError: null,
  site: null, // configurações do site (planos, textos, vozes), vindas do servidor
  me: null, // plano e uso de hoje da conta logada
  cycle: 'month',
  coupon: null, // { code, quote }
};

/* ---------- utilidades ---------- */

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
  toastTimer = setTimeout(() => {
    t.hidden = true;
  }, 3500);
}

function formatDate(iso) {
  try {
    return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function effectiveMode() {
  return store.getSettings().forceDemo || app.server.mode !== 'ai' ? 'demo' : 'ai';
}

function openDialog(dialog) {
  // Resolve pelo botão usado no formulário (submit), por Esc (cancel) ou pelo
  // evento close — o que vier primeiro. Alguns navegadores atrasam o "close".
  return new Promise((resolve) => {
    const form = dialog.querySelector('form');
    let done = false;
    const finish = (value) => {
      if (done) return;
      done = true;
      form?.removeEventListener('submit', onSubmit);
      dialog.removeEventListener('cancel', onCancel);
      dialog.removeEventListener('close', onClose);
      resolve(value);
    };
    const onSubmit = (e) => finish(e.submitter?.value ?? dialog.returnValue);
    const onCancel = () => finish('cancel');
    const onClose = () => finish(dialog.returnValue);
    dialog.returnValue = '';
    form?.addEventListener('submit', onSubmit);
    dialog.addEventListener('cancel', onCancel);
    dialog.addEventListener('close', onClose);
    dialog.showModal();
  });
}

async function confirmAction(text, okLabel = 'Apagar') {
  $('#confirm-desc').textContent = text;
  $('#confirm-ok').textContent = okLabel;
  return (await openDialog($('#confirm-dialog'))) === 'confirm';
}

/* ---------- roteamento ---------- */

const ROUTES = ['inicio', 'praticar', 'progresso', 'perfil', 'ajustes', 'planos'];
const ROUTE_TITLES = { inicio: 'Início', praticar: 'Praticar', progresso: 'Progresso', perfil: 'Perfil', ajustes: 'Ajustes', planos: 'Planos' };

function route() {
  const name = (location.hash.match(/^#\/(\w+)/) || [])[1];
  const current = ROUTES.includes(name) ? name : 'inicio';
  // Sair da conversa encerra microfone e fala.
  if (current !== 'praticar' && (talk.state !== 'idle' || voice.isSpeaking())) stopTalk();
  for (const r of ROUTES) $(`#view-${r}`).hidden = r !== current;
  for (const a of $$('.mainnav a')) {
    if (a.dataset.route === current) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  if (current === 'inicio') renderHome();
  if (current === 'praticar') renderPractice();
  if (current === 'progresso') renderProgress();
  if (current === 'perfil') renderProfile();
  if (current === 'ajustes') renderSettings();
  if (current === 'planos') renderPlansView();
  document.title = `${ROUTE_TITLES[current]} · Papo Fluente`;
  // Leva o foco para o título da tela (ajuda leitores de tela e teclado).
  const heading = $$(`#view-${current} h1`).find((h) => h.offsetParent !== null);
  if (heading && document.activeElement !== $('#composer-input')) {
    heading.setAttribute('tabindex', '-1');
    heading.focus({ preventScroll: false });
  }
}

/* ---------- aparência e avatar ---------- */

const darkQuery = window.matchMedia?.('(prefers-color-scheme: dark)');
const THEME_COLORS = { light: '#1d4ed8', dark: '#0b0f17' };

function effectiveTheme() {
  const { theme } = store.getSettings();
  if (theme === 'light' || theme === 'dark') return theme;
  return darkQuery?.matches ? 'dark' : 'light';
}

function applyAppearance() {
  const { theme, accent, textSize } = store.getSettings();
  const root = document.documentElement;
  if (theme === 'light' || theme === 'dark') root.setAttribute('data-theme', theme);
  else root.removeAttribute('data-theme');
  if (accent === 'roxo') root.setAttribute('data-accent', 'roxo');
  else root.removeAttribute('data-accent');
  if (textSize && textSize !== 'normal') root.setAttribute('data-size', textSize);
  else root.removeAttribute('data-size');

  // Cor da barra do sistema (celular) acompanha o tema escolhido.
  const eff = effectiveTheme();
  for (const meta of $$('meta[name="theme-color"]')) {
    const media = meta.getAttribute('media') || '';
    const own = media.includes('dark') ? 'dark' : 'light';
    meta.setAttribute('content', THEME_COLORS[theme === 'auto' ? own : eff]);
  }
  const btn = $('#theme-toggle');
  btn.dataset.effective = eff;
  const label = eff === 'dark' ? 'Mudar para o tema claro' : 'Mudar para o tema escuro';
  btn.setAttribute('aria-label', label);
  btn.title = label;
}

const PERSON_ICON =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 12a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9Zm0 2c-4.4 0-8 2.2-8 5v2h16v-2c0-2.8-3.6-5-8-5Z"/></svg>';

function initials(name) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '';
  const first = [...parts[0]][0] || '';
  const last = parts.length > 1 ? [...parts[parts.length - 1]][0] || '' : '';
  return (first + last).toUpperCase();
}

/** Preenche um elemento .avatar com a foto, as iniciais ou um ícone. */
function fillAvatar(node) {
  const { photo, name } = store.getProfile();
  if (photo && photo.startsWith('data:image/')) {
    node.replaceChildren(el('img', { src: photo, alt: '' }));
  } else if (initials(name)) {
    node.replaceChildren(el('span', { 'aria-hidden': 'true', text: initials(name) }));
  } else {
    node.innerHTML = PERSON_ICON;
  }
}

function renderAvatars() {
  for (const id of ['#top-avatar', '#home-avatar', '#profile-avatar']) fillAvatar($(id));
  const { name } = store.getProfile();
  $('#top-avatar').setAttribute('aria-label', name ? `Seu perfil (${name})` : 'Seu perfil');
}

function learnerName() {
  const s = store.getSettings();
  const name = store.getProfile().name.trim();
  return s.useName && name ? name.slice(0, 40) : '';
}

/* ---------- selo de modo ---------- */

function renderModeBadge() {
  const badge = $('#mode-badge');
  if (effectiveMode() === 'ai') {
    badge.textContent = 'IA conectada';
    badge.className = 'mode-badge ai';
    badge.title = `Provedor: ${app.server.providerHost || 'configurado'}${app.server.model ? ` · ${app.server.model}` : ''}`;
  } else {
    badge.textContent = 'Demonstração';
    badge.className = 'mode-badge demo';
    badge.title = 'Respostas geradas por regras locais, sem IA';
  }
  $('#demo-banner').hidden = effectiveMode() !== 'demo';
}

/* ---------- planos ---------- */

/** A tutora está liberada no plano atual? Sem informação do plano (sem conta/servidor), libera. */
function personaAllowed(id) {
  return !app.me || !Array.isArray(app.me.personas) || app.me.personas.includes(id);
}

/** Nome do plano mais barato que inclui a tutora (para o aviso de cadeado). */
function planNameWith(personaId) {
  const plans = app.site?.plans;
  if (!plans) return 'Premium';
  const id = ['basic', 'premium', 'enterprise'].find((p) => plans[p]?.personas?.includes(personaId));
  return plans[id || 'premium']?.name || 'Premium';
}

function fullReportAllowed() {
  return !app.me || app.me.fullReport !== false;
}

function usageText() {
  const me = app.me;
  if (!me || !me.dailyMessages) return '';
  const used = Math.min(me.usedToday || 0, me.dailyMessages);
  if (me.plan === 'basic') return `Hoje: ${used} de ${me.dailyMessages} mensagens do plano grátis.`;
  return `Hoje: ${used} mensagens (uso justo de até ${me.dailyMessages} por dia).`;
}

function planDetail() {
  const me = app.me;
  if (!me) return '';
  if (me.admin) return '· acesso total: todas as tutoras e recursos, sem limite diário';
  if (me.plan === 'basic') return '· gratuito';
  if (me.expiresAt) return `· válido até ${new Intl.DateTimeFormat('pt-BR', { dateStyle: 'long' }).format(new Date(me.expiresAt))}`;
  return '· ativo';
}

function renderUsageNote() {
  const node = $('#usage-note');
  if (!node) return;
  const text = effectiveMode() === 'ai' ? usageText() : '';
  node.textContent = text;
  node.hidden = !text;
  const me = app.me;
  node.classList.toggle('warn', Boolean(me && me.plan === 'basic' && me.dailyMessages && me.usedToday >= me.dailyMessages));
}

function renderPlanCard() {
  const card = $('#plan-card');
  if (!card) return;
  card.hidden = !app.me || !app.site;
  if (card.hidden) return;
  $('#plan-card-name').textContent = app.me.planName || 'Basic';
  $('#plan-card-detail').textContent = planDetail();
  $('#plan-card-usage').textContent = usageText();
  $('#plan-card-btn').textContent = app.me.plan === 'basic' ? 'Conhecer o Premium' : 'Ver planos';
  $('#admin-link').hidden = !app.me.isAdmin;
}

/** Links para o Painel do Administrador (topo do app e da página inicial), só para admins. */
function showAdminLinks() {
  const admin = Boolean(app.me && app.me.isAdmin && auth.enabled() && auth.currentUser());
  for (const n of $$('[data-admin-link]')) n.hidden = !admin;
}

/** Busca plano e uso da conta. Se a tutora atual não estiver no plano, volta para a Gentil. */
async function refreshMe() {
  if (!auth.enabled() || !auth.currentUser() || !app.server.reachable) {
    app.me = null;
    return;
  }
  let token = '';
  try {
    token = await auth.accessToken();
  } catch {
    return;
  }
  const me = await fetchMe(token);
  if (!me || !me.plan) return;
  app.me = me;
  showAdminLinks();
  const { persona } = store.getSettings();
  if (!personaAllowed(persona)) store.updateSettings({ persona: 'gentil' });
  if (app.ready) {
    renderPersonaSwitches();
    renderUsageNote();
    renderPlanCard();
    // Telas que dependem do plano e podem ter aparecido antes desta resposta.
    if (location.hash.startsWith('#/progresso')) renderProgress();
    if (location.hash.startsWith('#/planos')) renderPlansView();
  }
}

function supportLine() {
  const email = app.site?.branding?.supportEmail;
  return email ? `Dúvidas sobre planos? Escreva para ${email}.` : '';
}

function premiumNote() {
  return 'Assinatura online em breve. Por enquanto, fale com a gente para ativar.';
}

function renderPlansView() {
  track('plan_view', { once: 'session' });
  const site = app.site;
  if (!site) {
    $('#app-plans').replaceChildren(el('p', { class: 'muted', text: 'Os planos não estão disponíveis agora (sem conexão com o servidor).' }));
    return;
  }
  const me = app.me;
  $('#plan-current-name').textContent = me?.planName || site.plans.basic.name;
  $('#plan-current-detail').textContent = planDetail();
  $('#plan-current-usage').textContent = usageText();
  renderCycleToggle($('[data-cycle-toggle="app"]'), app.cycle, (c) => {
    app.cycle = c;
    app.coupon = null;
    $('#coupon-result').textContent = '';
    renderPlansView();
  }, site.plans.premium);
  const current = me?.plan || 'basic';
  renderPlans($('#app-plans'), site, {
    cycle: app.cycle,
    current,
    quote: app.coupon?.quote?.coupon?.ok ? app.coupon.quote : null,
    actionFor: (id) => {
      if (id === current) return { label: 'Plano atual', disabled: true };
      if (id === 'basic') return { label: 'Plano gratuito', disabled: true, note: current !== 'basic' ? 'Você volta para ele se o seu plano acabar.' : '' };
      if (id === 'enterprise') return { label: 'Falar com a gente', onClick: openLeadDialog };
      return {
        label: 'Quero o Premium',
        primary: true,
        note: premiumNote(),
        onClick: () => {
          track('premium_interest', { once: 'session' });
          const email = site.branding?.supportEmail;
          toast(email ? `Anotamos seu interesse! A assinatura online chega em breve. Para ativar agora, escreva para ${email}.` : 'Anotamos seu interesse! A assinatura online chega em breve.');
        },
      };
    },
  });
  $('#plans-support').textContent = supportLine();
}

async function applyCoupon(code, resultNode, rerender) {
  const clean = code.trim().toUpperCase();
  resultNode.classList.remove('ok');
  if (!clean) {
    app.coupon = null;
    resultNode.textContent = 'Digite o código do cupom.';
    rerender();
    return;
  }
  resultNode.textContent = 'Conferindo…';
  try {
    const q = await siteAction({ action: 'quote', plan: 'premium', cycle: app.cycle, code: clean });
    app.coupon = { code: clean, quote: q };
    if (q.coupon?.ok) {
      resultNode.textContent = `Cupom ${clean} válido: ${formatBRL(q.discount)} de desconto no Premium ${app.cycle === 'year' ? 'anual' : 'mensal'}. Total: ${formatBRL(q.total)}.`;
      resultNode.classList.add('ok');
    } else {
      resultNode.textContent = q.coupon?.reason || 'Cupom inválido.';
    }
  } catch (err) {
    app.coupon = null;
    resultNode.textContent = err.message;
  }
  rerender();
}

async function openLeadDialog() {
  const dialog = $('#lead-dialog');
  const form = $('#lead-form');
  form.reset();
  $('#lead-error').textContent = '';
  const user = auth.enabled() ? auth.currentUser() : null;
  if (user?.email) $('#lead-email').value = user.email;
  const name = store.getProfile?.().name;
  if (name) $('#lead-name').value = name;
  dialog.showModal();
  $('#lead-name').focus();
}

function bindLeadDialog() {
  const dialog = $('#lead-dialog');
  $('#lead-cancel').addEventListener('click', () => dialog.close());
  $('#lead-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    const err = $('#lead-error');
    err.textContent = '';
    const body = {
      action: 'lead',
      name: f.name.value.trim(),
      email: f.email.value.trim(),
      company: f.company.value.trim(),
      phone: f.phone.value.trim(),
      seats: f.seats.value ? Number(f.seats.value) : null,
      message: f.message.value.trim(),
      website: f.website.value,
      consent: $('#lead-consent').checked,
    };
    if (!body.name) {
      err.textContent = 'Digite seu nome.';
      f.name.focus();
      return;
    }
    if (!EMAIL_RE.test(body.email)) {
      err.textContent = 'Digite um e-mail válido.';
      f.email.focus();
      return;
    }
    if (!body.consent) {
      err.textContent = 'Marque a autorização para podermos responder.';
      return;
    }
    $('#lead-submit').disabled = true;
    try {
      await siteAction(body);
      dialog.close();
      track('lead');
      toast('Recebemos seu contato! Respondemos em breve por e-mail.');
    } catch (ex) {
      err.textContent = ex.message;
    } finally {
      $('#lead-submit').disabled = false;
    }
  });
  $('#coupon-form').addEventListener('submit', (e) => {
    e.preventDefault();
    applyCoupon($('#coupon-code').value, $('#coupon-result'), renderPlansView);
  });
}

/** Aplica as configurações do site: aviso, vozes e (na página inicial) textos, planos e redes. */
function applySite() {
  const site = app.site;
  if (!site) return;
  voice.configureDefaults(site.voice);
  renderAnnouncement($('#app-announce'), site);
  renderAnnouncement($('#lp-announce'), site);
}

/* ---------- página inicial (visitantes) ---------- */

function renderLanding() {
  const site = app.site;
  if (site) {
    $('#lp-title').textContent = site.home.heroTitle;
    $('#lp-sub').textContent = site.home.heroSubtitle;
    $('#lp-cta').textContent = site.home.ctaLabel;
    const n = renderSocial($('#lp-social-links'), site);
    $('#lp-social-soon').hidden = n > 0;
  } else {
    $('#lp-sub').textContent = 'Converse em voz alta com uma tutora de inteligência artificial e receba correções explicadas em português.';
  }
  if (site) {
    const p = site.plans.premium;
    $('#lp-compare-price').textContent = p.priceYear ? `Grátis, ou ${formatBRL(p.priceYear / 12)}/mês no anual` : 'Grátis';
  }
  const plansSection = $('#lp-planos');
  plansSection.hidden = !site;
  for (const a of $$('a[href="#lp-planos"]')) a.hidden = !site;
  if (!site) return;
  renderCycleToggle($('[data-cycle-toggle="lp"]'), app.cycle, (c) => {
    app.cycle = c;
    renderLanding();
  }, site.plans.premium);
  renderPlans($('#lp-plans'), site, {
    cycle: app.cycle,
    actionFor: (id) => {
      if (id === 'basic') return { label: site.home.ctaLabel, primary: true, onClick: () => openAuth('signup') };
      if (id === 'enterprise') return { label: 'Falar com a gente', onClick: openLeadDialog };
      return { label: 'Criar conta e conhecer', onClick: () => openAuth('signup'), note: 'Assinatura online em breve.' };
    },
  });
}

/** Rola até o alvo e só depois põe o foco (focar no meio da rolagem suave a interrompe). */
function scrollAndFocus(target, focusEl) {
  const smooth = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  let done = false;
  const focus = () => {
    if (done) return;
    done = true;
    focusEl?.focus({ preventScroll: true });
  };
  if (smooth && 'onscrollend' in window) window.addEventListener('scrollend', focus, { once: true });
  target.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' });
  setTimeout(focus, smooth ? 900 : 0);
}

function openAuth(mode) {
  if ($('#auth-email-block').hidden === false) setAuthMode(mode);
  $('#h-auth').textContent = mode === 'signup' ? 'Crie sua conta grátis' : 'Entre no Papo Fluente';
  $('#auth-sub').textContent =
    mode === 'signup'
      ? 'Leva menos de 1 minuto. Sem cartão de crédito.'
      : 'Seu progresso, perfil e personalização ficam salvos na sua conta, em qualquer aparelho.';
  showAuthDialog();
  const target = !$('#auth-email-block').hidden ? (mode === 'signup' ? $('#auth-name') : $('#auth-email')) : $('#h-auth');
  target.focus();
}

function showAuthDialog() {
  const d = $('#auth-dialog');
  if (!d.open) d.showModal();
}

/** Mostra "Entrar/Começar" para visitantes ou "Abrir o app" para quem já entrou. */
function setLandingMember(user) {
  for (const n of $$('#auth-screen [data-guest]')) n.hidden = Boolean(user);
  for (const n of $$('#auth-screen [data-member]')) n.hidden = !user;
  if (user) $('#lp-member-email').textContent = user.email || 'sua conta';
  showAdminLinks();
}

/** Barra fixa de cadastro no celular: aparece quando o botão principal sai da tela. */
let stickyObserver = null;
function watchSticky() {
  if (stickyObserver || !('IntersectionObserver' in window)) return;
  const bar = $('#lp-sticky');
  stickyObserver = new IntersectionObserver(([entry]) => {
    bar.hidden = entry.isIntersecting || $('#auth-screen').hidden;
  });
  stickyObserver.observe($('.lp-cta-row'));
}

function bindLanding() {
  $('#auth-close').addEventListener('click', () => $('#auth-dialog').close());
  $('#auth-dialog').addEventListener('click', (e) => {
    if (e.target === e.currentTarget) e.currentTarget.close(); // toque fora da janela
  });
  for (const a of $$('[data-open-app]')) {
    a.addEventListener('click', (e) => {
      e.preventDefault();
      history.pushState(null, '', `${location.pathname}#/inicio`);
      showApp();
    });
  }
  for (const btn of $$('[data-auth-open]')) {
    btn.addEventListener('click', () => {
      if (btn.dataset.authOpen === 'signup') track('home_cta');
      openAuth(btn.dataset.authOpen);
    });
  }
  for (const a of $$('[data-scroll]')) {
    a.addEventListener('click', (e) => {
      const target = $(a.getAttribute('href'));
      if (!target) return;
      e.preventDefault();
      const h = target.querySelector('h2');
      h?.setAttribute('tabindex', '-1');
      scrollAndFocus(target, h);
    });
  }
}

/* ---------- personalidade ---------- */

function renderPersonaSwitches() {
  const { persona } = store.getSettings();
  $('#chat-panel').dataset.persona = persona;
  for (const host of $$('[data-persona-switch]')) {
    host.replaceChildren(
      ...Object.entries(PERSONA_INFO).map(([id, info]) =>
        el(
          'button',
          {
            type: 'button',
            role: 'radio',
            class: `persona-opt ${id}`,
            'aria-checked': String(persona === id),
            tabindex: persona === id ? '0' : '-1',
            'data-persona': id,
            'data-locked': personaAllowed(id) ? null : 'true',
            title: personaAllowed(id) ? null : `Disponível no plano ${planNameWith(id)}`,
          },
          el('span', { class: 'persona-name', text: personaAllowed(id) ? info.label : `🔒 ${info.label}` }),
          host.classList.contains('compact') ? null : el('span', { class: 'persona-desc', text: info.desc }),
        ),
      ),
    );
  }
}

async function choosePersona(id, { announce = true } = {}) {
  const settings = store.getSettings();
  if (id === settings.persona) return;
  if (!personaAllowed(id)) {
    renderPersonaSwitches();
    toast(`A tutora ${PERSONA_INFO[id].label} faz parte do plano ${planNameWith(id)}. Veja os planos no seu Perfil.`);
    return;
  }
  if (id === 'desbocada' && !settings.adultConfirmed) {
    $('#adult-check').checked = false;
    $('#adult-confirm').disabled = true;
    const answer = await openDialog($('#adult-dialog'));
    if (answer !== 'confirm' || !$('#adult-check').checked) {
      renderPersonaSwitches();
      return;
    }
    store.updateSettings({ adultConfirmed: true });
  }
  store.updateSettings({ persona: id });
  renderPersonaSwitches();
  renderSettings();
  if (app.sessionId && !$('#chat-panel').hidden) {
    store.addMessage(app.sessionId, { role: 'note', content: `Tutora trocada para ${PERSONA_INFO[id].label}.` });
    renderMessages();
  }
  if (announce) toast(`Tutora ${PERSONA_INFO[id].label} ativada.`);
}

function bindPersonaSwitches() {
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-persona]');
    if (btn) choosePersona(btn.dataset.persona);
  });
  document.addEventListener('keydown', (e) => {
    const btn = e.target.closest?.('[data-persona]');
    if (!btn || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    e.preventDefault();
    const ids = Object.keys(PERSONA_INFO);
    const idx = ids.indexOf(btn.dataset.persona);
    const next = ids[(idx + (e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1) + ids.length) % ids.length];
    btn.parentElement.querySelector(`[data-persona="${next}"]`)?.focus();
  });
  $('#adult-check').addEventListener('change', (e) => {
    $('#adult-confirm').disabled = !e.target.checked;
  });
}

/* ---------- início ---------- */

const REASONS = {
  trabalho: 'Trabalho',
  viagem: 'Viagens',
  estudos: 'Estudos e provas',
  series: 'Filmes, séries e música',
  pessoas: 'Conversar com pessoas',
  diversao: 'Por diversão',
};

function greeting() {
  const h = new Date().getHours();
  return h < 5 ? 'Boa noite' : h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite';
}

function renderHome() {
  const profile = store.getProfile();
  const settings = store.getSettings();
  const name = profile.name.trim().split(/\s+/)[0] || '';
  $('#home-greeting').textContent = name ? `${greeting()}, ${name}!` : `${greeting()}!`;
  $('#home-lead').textContent = REASONS[profile.reason]
    ? `Seu objetivo: ${REASONS[profile.reason].toLowerCase()}. Converse em voz alta com a tutora: ela responde falando, corrige o que você disse e pede para você repetir do jeito certo.`
    : 'Converse em voz alta com a tutora: ela responde falando, corrige o que você disse com explicação em português e pede para você repetir do jeito certo.';

  const last = store.getSessions().find((s) => s.messages.some((m) => m.role === 'user'));
  const resume = $('#resume-btn');
  resume.hidden = !last;
  resume.textContent = last ? `Continuar: ${last.topic?.label || 'última conversa'}` : 'Continuar a última';
  resume.onclick = () => last && openSession(last.id);

  // Meta diária: conta falas/mensagens reais de hoje.
  const p = store.computeProgress();
  const goal = Math.max(1, Number(profile.dailyGoal) || 10);
  const pct = Math.min(100, Math.round((p.today / goal) * 100));
  $('#goal-text').textContent = `${Math.min(p.today, goal)} de ${goal} falas`;
  $('#goal-bar').style.width = `${pct}%`;
  $('#goal').style.setProperty('--pct', String(pct));
  $('#goal-pct').textContent = `${pct}%`;
  $('#goal').classList.toggle('done', p.today >= goal);
  $('#goal').setAttribute('aria-label', `Meta de hoje: ${p.today} de ${goal} falas`);
  $('#goal-hint').textContent =
    p.today >= goal
      ? `Meta cumprida hoje! 🎉${p.streak > 1 ? ` Sequência de ${p.streak} dias.` : ''}`
      : p.today
        ? `Faltam ${goal - p.today}. ${p.streak > 1 ? `Sequência de ${p.streak} dias — não quebre!` : 'Bora continuar?'}`
        : p.streak
          ? `Você praticou ontem. Fale hoje para manter a sequência de ${p.streak} dia${p.streak === 1 ? '' : 's'}.`
          : 'Ainda nada hoje. Uma conversa curta já conta.';

  $('#quick-hint').textContent = `Toque em um tema e a conversa começa na hora (nível ${levelLabel(settings.level).toLowerCase()}, tutora ${PERSONA_INFO[settings.persona].label}).`;
  $('#quick-topics').replaceChildren(
    ...TOPICS.map((t) =>
      el(
        'button',
        { type: 'button', class: 'quick-btn', onclick: () => quickStart(t) },
        el('span', { class: 'emoji', 'aria-hidden': 'true', text: t.icon }),
        el('span', { text: t.label }),
      ),
    ),
  );
  $('#profile-nudge').hidden = Boolean(profile.name || profile.photo);
  renderAvatars();
}

function quickStart(t) {
  const { level } = store.getSettings();
  const session = store.createSession({ level, topic: { id: t.id, label: t.label, en: t.en } });
  voice.unlockSpeech();
  openSession(session.id, { fresh: true });
}

/* ---------- praticar: configuração ---------- */

function renderSetup() {
  const { level } = store.getSettings();
  $('#level-choices').replaceChildren(
    ...LEVELS.map((l) =>
      el(
        'label',
        { class: 'choice' },
        el('input', { type: 'radio', name: 'level', value: l.id, checked: l.id === level }),
        el('span', { class: 'choice-body' }, el('strong', { text: l.label }), el('small', { text: l.hint })),
      ),
    ),
  );
  const selectedTopic = $('#topic-choices input:checked')?.value || TOPICS[0].id;
  $('#topic-choices').replaceChildren(
    ...TOPICS.map((t) =>
      el(
        'label',
        { class: 'choice topic' },
        el('input', { type: 'radio', name: 'topic', value: t.id, checked: t.id === selectedTopic }),
        el('span', { class: 'choice-body' }, el('span', { class: 'emoji', 'aria-hidden': 'true', text: t.icon }), el('strong', { text: t.label })),
      ),
    ),
  );
}

function renderPractice() {
  const session = app.sessionId && store.getSession(app.sessionId);
  $('#setup-panel').hidden = Boolean(session);
  $('#chat-panel').hidden = !session;
  renderPersonaSwitches();
  renderModeBadge();
  renderUsageNote();
  if (session) renderChat();
  else renderSetup();
}

$('#setup-form')?.addEventListener('submit', (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  const level = form.level.value;
  const custom = form.customTopic.value.replace(/\s+/g, ' ').trim();
  let topic;
  if (custom) {
    if (custom.length < 2) {
      $('#setup-error').textContent = 'O tema sugerido está curto demais.';
      form.customTopic.focus();
      return;
    }
    topic = { id: 'custom', label: custom.slice(0, 80), en: custom.slice(0, 80) };
  } else {
    const t = TOPICS.find((x) => x.id === form.topic.value) || TOPICS[0];
    topic = { id: t.id, label: t.label, en: t.en };
  }
  $('#setup-error').textContent = '';
  store.updateSettings({ level });
  const session = store.createSession({ level, topic });
  form.customTopic.value = '';
  // Libera a fala da tutora dentro do toque (exigência de alguns navegadores, como o Safari).
  voice.unlockSpeech();
  openSession(session.id, { fresh: true });
});

async function openSession(id, { fresh = false } = {}) {
  stopTalk();
  app.sessionId = id;
  hideError();
  if (location.hash !== '#/praticar') location.hash = '#/praticar';
  else renderPractice();
  applyInputMode();
  if (fresh) {
    const msg = await callTutor();
    if (msg) await tutorTurn(msg);
  } else {
    setTalkState('idle', 'Toque no microfone para continuar a conversa.');
  }
  if (inputMode() === 'texto') $('#composer-input').focus();
  else $('#talk-btn').focus();
}

/* ---------- chat ---------- */

function renderChat() {
  const session = store.getSession(app.sessionId);
  if (!session) return;
  $('#chat-title').textContent = session.topic?.label || 'Conversa';
  $('#chat-sub').textContent = `Nível ${levelLabel(session.level).toLowerCase()} · iniciada em ${formatDate(session.startedAt)}`;
  applyInputMode();
  renderMessages();
}

function correctionsBlock(msg) {
  if (!msg.corrections?.length) return null;
  const said = msg.spoken ? 'Você disse' : 'Você escreveu';
  return el(
    'div',
    { class: 'corrections', role: 'group', 'aria-label': 'Correções' },
    el('h3', { class: 'corrections-title', text: msg.corrections.length > 1 ? 'Correções' : 'Correção' }),
    el(
      'ul',
      {},
      msg.corrections.map((c) =>
        el(
          'li',
          { class: 'correction' },
          el('p', { class: 'pair' }, el('span', { class: 'label', text: said }), el('del', { lang: 'en', text: c.original })),
          el('p', { class: 'pair' }, el('span', { class: 'label', text: 'Forma correta' }), el('ins', { lang: 'en', text: c.corrected })),
          c.explanation ? el('p', { class: 'why', text: c.explanation }) : null,
        ),
      ),
    ),
    msg.correctedSentence || msg.retryPrompt
      ? el(
          'div',
          { class: 'retry' },
          el('p', {}, msg.retryPrompt || 'Tente repetir a frase corrigida:'),
          msg.correctedSentence ? el('p', { class: 'retry-sentence', lang: 'en', text: msg.correctedSentence }) : null,
          el(
            'div',
            { class: 'row wrap' },
            el('button', {
              type: 'button',
              class: 'btn btn-sm btn-primary',
              text: inputMode() === 'voz' ? 'Repetir falando' : 'Repetir agora',
              onclick: () => practiceAgain(msg),
            }),
            msg.correctedSentence && voice.voiceSupport.output
              ? el('button', { type: 'button', class: 'btn btn-sm btn-ghost', text: 'Ouvir a frase correta', onclick: () => speakText(msg.correctedSentence) })
              : null,
          ),
        )
      : null,
  );
}

function messageNode(msg) {
  if (msg.role === 'note') return el('li', { class: 'msg note' }, el('p', { text: msg.content }));
  if (msg.role === 'practice') {
    return el('li', { class: `msg practice ${msg.ok ? 'ok' : 'again'}` }, el('p', {}, el('span', { 'aria-hidden': 'true', text: msg.ok ? '✓ ' : '↻ ' }), msg.content));
  }
  if (msg.role === 'user') {
    const profile = store.getProfile();
    let avatar = null;
    if (profile.photo || profile.name) {
      avatar = el('span', { class: 'avatar avatar-xs', 'aria-hidden': 'true' });
      fillAvatar(avatar);
    }
    return el(
      'li',
      { class: `msg user${msg.practice ? ' repeat' : ''}` },
      avatar,
      el(
        'div',
        { class: 'bubble' },
        el('p', { class: 'visually-hidden', text: msg.practice ? 'Sua repetição:' : 'Você:' }),
        msg.practice || msg.spoken
          ? el('p', { class: 'user-meta', 'aria-hidden': 'true', text: msg.practice ? 'Repetição' : 'Falado' })
          : null,
        el('p', { lang: 'en', text: msg.content }),
      ),
    );
  }
  const persona = PERSONA_INFO[msg.persona] || PERSONA_INFO.gentil;
  const tag =
    msg.source === 'ai'
      ? el('span', { class: 'tag ai', text: `IA${msg.model ? ` · ${msg.model}` : ''}` })
      : el('span', { class: 'tag demo', text: 'Demonstração (sem IA)' });
  return el(
    'li',
    { class: `msg tutor ${msg.persona || 'gentil'}` },
    el(
      'div',
      { class: 'bubble' },
      el('p', { class: 'meta' }, el('span', { text: `Tutora ${persona.label}` }), tag),
      msg.comment ? el('p', { class: 'comment', text: msg.comment }) : null,
      correctionsBlock(msg),
      el('p', { class: 'reply', lang: 'en', text: msg.content }),
      voice.voiceSupport.output
        ? el('button', { type: 'button', class: 'link-btn', text: 'Ouvir resposta', 'aria-label': 'Ouvir a resposta em voz alta', onclick: () => speakText(msg.content) })
        : null,
    ),
  );
}

function renderMessages() {
  const session = store.getSession(app.sessionId);
  const list = $('#messages');
  list.replaceChildren(...(session?.messages || []).map(messageNode));
  list.lastElementChild?.scrollIntoView({ block: 'end', behavior: 'smooth' });
}

function setPending(on) {
  app.pending = on;
  $('#typing').hidden = !on;
  $('#send-btn').disabled = on;
  $('#send-btn').textContent = on ? 'Aguarde…' : 'Enviar';
  $('#messages').setAttribute('aria-busy', String(on));
}

function showError(message, { allowDemo = true } = {}) {
  $('#chat-error-text').textContent = message;
  $('#demo-once-btn').hidden = !allowDemo;
  $('#chat-error').hidden = false;
}

function hideError() {
  $('#chat-error').hidden = true;
  app.lastError = null;
}

function apiMessages(session) {
  // Repetições de prática ficam só no navegador: não vão para a IA.
  return session.messages
    .filter((m) => (m.role === 'user' && !m.practice) || m.role === 'assistant')
    .map((m) => ({ role: m.role, content: m.content }));
}

async function ensureConsent() {
  const settings = store.getSettings();
  if (settings.providerConsent) return true;
  $('#consent-provider').textContent = app.server.providerHost || 'provedor externo';
  const answer = await openDialog($('#consent-dialog'));
  if (answer === 'ok') {
    store.updateSettings({ providerConsent: true });
    return true;
  }
  if (answer === 'demo') {
    store.updateSettings({ forceDemo: true });
    renderModeBadge();
    toast('Modo demonstração local ativado. Você pode mudar em Ajustes.');
  }
  return false;
}

function saveTutorMessage(result) {
  const { persona } = store.getSettings();
  const session = store.getSession(app.sessionId);
  const lastUser = session ? [...session.messages].reverse().find((m) => m.role === 'user' && !m.practice) : null;
  const msg = store.addMessage(app.sessionId, {
    role: 'assistant',
    content: result.reply,
    corrections: result.corrections || [],
    comment: result.comment || '',
    retryPrompt: result.retryPrompt || '',
    correctedSentence: result.correctedSentence || '',
    source: result.source,
    model: result.model || '',
    persona,
    opening: Boolean(result.opening),
    spoken: Boolean(lastUser?.spoken) && !result.opening,
  });
  renderMessages();
  if (store.lastSaveFailed()) toast('Não consegui salvar no navegador (armazenamento cheio ou bloqueado).');
  return msg;
}

/** Pede a próxima fala da tutora. Devolve a mensagem salva ou null em caso de erro. */
async function callTutor({ forceDemo = false, authRetry = false } = {}) {
  const session = store.getSession(app.sessionId);
  if (!session) return null;
  const settings = store.getSettings();
  const history = apiMessages(session);
  const lastUser = [...history].reverse().find((m) => m.role === 'user');
  const isOpening = !lastUser;
  hideError();

  if (forceDemo || effectiveMode() === 'demo') {
    setPending(true);
    await new Promise((r) => setTimeout(r, 450)); // pequena pausa para soar natural
    const result = isOpening
      ? { ...demoOpening({ topic: session.topic, level: session.level, persona: settings.persona, name: learnerName().split(' ')[0] }), opening: true }
      : demoReply({ text: lastUser.content, topic: session.topic, level: session.level, persona: settings.persona, history: session.messages });
    setPending(false);
    return saveTutorMessage(result);
  }

  if (!(await ensureConsent())) {
    if (effectiveMode() === 'demo') return callTutor({ forceDemo: true });
    return null;
  }

  setPending(true);
  app.controller = new AbortController();
  try {
    const result = await sendToTutor({
      level: session.level,
      persona: settings.persona,
      adultConfirmed: settings.adultConfirmed,
      topic: session.topic?.en || session.topic?.label || 'free conversation',
      messages: history,
      learnerName: learnerName(),
      accessCode: settings.accessCode,
      authToken: auth.enabled() ? await auth.accessToken({ forceRefresh: authRetry }) : '',
      signal: app.controller.signal,
    });
    if (result.usage && app.me) {
      app.me.usedToday = result.usage.used;
      renderUsageNote();
    }
    return saveTutorMessage({ ...result, opening: isOpening });
  } catch (err) {
    if (err?.code === 'aborted') return null;
    const message = err instanceof ApiError ? err.message : 'Algo deu errado. Tente de novo.';
    app.lastError = err;
    if (err?.code === 'auth_required') {
      if (!authRetry) {
        app.controller = null;
        return callTutor({ authRetry: true });
      }
      // Sessão vencida: volta ao login sem apagar a cópia local (ela sobe na próxima entrada).
      stopTalk();
      auth.forgetSession();
      showAuthScreen({ info: 'Sua sessão expirou. Entre de novo para continuar — sua conversa ficou salva.' });
      return null;
    }
    if (err?.code === 'plan_limit') {
      track('limit_hit', { once: `limit:${new Date().toISOString().slice(0, 10)}` });
      if (app.me) app.me.usedToday = app.me.dailyMessages;
      renderUsageNote();
      showError(message);
    } else if (err?.code === 'plan_persona') {
      store.updateSettings({ persona: 'gentil' });
      refreshMe();
      renderPersonaSwitches();
      showError(`${message} Voltei para a tutora Gentil: toque em "Tentar de novo".`, { allowDemo: false });
    } else if (err?.code === 'access_code') {
      showError(`${message} Vá em Ajustes → Inteligência artificial.`);
    } else if (err?.code === 'ai_not_configured') {
      app.server.mode = 'demo';
      renderModeBadge();
      showError('O servidor não tem mais um provedor de IA configurado. Continue no modo demonstração.');
    } else {
      showError(navigator.onLine === false ? 'Você está sem internet. Sua conversa continua salva aqui; tente de novo quando a conexão voltar.' : message);
    }
    return null;
  } finally {
    app.controller = null;
    setPending(false);
  }
}

/** Registra a fala/texto da pessoa, chama a tutora e, no modo voz, faz ela responder falando. */
async function sendUserText(text, { spoken = false } = {}) {
  store.addMessage(app.sessionId, { role: 'user', content: text, spoken });
  renderMessages();
  if (inputMode() === 'voz') setTalkState('thinking', 'A tutora está pensando…');
  const msg = await callTutor();
  if (!msg) {
    if (inputMode() === 'voz') setTalkState('idle', 'Não consegui a resposta da tutora. Veja o aviso acima e tente de novo.');
    return;
  }
  const me = auth.enabled() ? auth.currentUser() : null;
  if (me) track('activated', { once: `activated:${me.id}` });
  if (inputMode() === 'voz') await tutorTurn(msg);
  else if (store.getSettings().autoSpeak) speakText(msg.content);
}

async function retryLastCall(opts) {
  const msg = await callTutor(opts);
  if (msg && inputMode() === 'voz') await tutorTurn(msg);
  else if (msg && store.getSettings().autoSpeak) speakText(msg.content);
}

$('#composer').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (app.pending) return;
  const input = $('#composer-input');
  const text = input.value.trim();
  if (!text) {
    setVoiceNote('Escreva uma mensagem antes de enviar.');
    input.focus();
    return;
  }
  if (text.length > 1000) {
    setVoiceNote('Sua mensagem passou de 1000 caracteres. Divida em partes menores.');
    return;
  }
  input.value = '';
  autoResize();
  setVoiceNote('');
  voice.stopSpeaking();
  await sendUserText(text);
  input.focus();
});

const composerInput = $('#composer-input');
function autoResize() {
  composerInput.style.height = 'auto';
  composerInput.style.height = `${Math.min(composerInput.scrollHeight, 180)}px`;
}
composerInput.addEventListener('input', autoResize);
composerInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    $('#composer').requestSubmit();
  }
});

$('#retry-btn').addEventListener('click', () => retryLastCall());
$('#demo-once-btn').addEventListener('click', () => retryLastCall({ forceDemo: true }));
$('#new-chat-btn').addEventListener('click', () => {
  app.controller?.abort();
  stopTalk();
  app.sessionId = null;
  hideError();
  renderPractice();
  $('#h-praticar').focus();
});

/* ---------- conversa por voz ---------- */

const talk = {
  state: 'idle', // idle | listening | thinking | speaking
  run: 0, // muda a cada ação, cancelando fluxos antigos
  micReady: false, // vira true depois que a pessoa toca no microfone e o acesso funciona
  retry: null, // { sentence, reply, attempts }
  lastSegments: [],
};

function inputMode() {
  return store.getSettings().inputMode === 'voz' && voice.voiceSupport.input ? 'voz' : 'texto';
}

function applyInputMode() {
  const mode = inputMode();
  $('#talkbar').hidden = mode !== 'voz';
  $('#composer').hidden = mode !== 'texto';
  $('#handsfree-toggle').checked = store.getSettings().handsFree;
  if (!voice.voiceSupport.input) {
    $('#mic-btn').setAttribute('aria-disabled', 'true');
    setVoiceNote(
      `Este navegador não reconhece fala, então a conversa por voz não está disponível aqui. Use Chrome, Edge ou Safari para falar com a tutora.${voice.voiceSupport.output ? ' A tutora ainda pode ler as respostas em voz alta.' : ''}`,
    );
  }
}

function setTalkState(state, status) {
  talk.state = state;
  const btn = $('#talk-btn');
  btn.dataset.state = state;
  const labels = {
    idle: talk.retry ? 'Falar: repetir a frase corrigida' : 'Falar',
    listening: 'Parar de ouvir e enviar',
    thinking: 'Aguarde a tutora',
    speaking: 'Interromper a tutora e falar',
  };
  btn.setAttribute('aria-label', labels[state]);
  btn.disabled = state === 'thinking';
  if (status !== undefined) $('#talk-status').textContent = status;
  $('#skip-btn').hidden = !talk.retry;
  $('#replay-btn').disabled = !talk.lastSegments.length || !voice.voiceSupport.output;
  if (state !== 'listening') $('#talk-live').textContent = '';
}

function stopTalk() {
  talk.run += 1;
  talk.retry = null;
  voice.abortListening();
  voice.stopSpeaking();
  if ($('#talk-btn')) setTalkState('idle', 'Toque no microfone e fale em inglês.');
}

function speechOpts() {
  const { speechRate, voiceName, ptVoice } = store.getSettings();
  return { rate: speechRate * voice.defaultRate(), voiceName, ptVoice };
}

/** A tutora fala os trechos e depois (se for o caso) a escuta recomeça. */
async function tutorSay(segments) {
  const run = ++talk.run;
  talk.lastSegments = segments;
  if (voice.voiceSupport.output && segments.length) {
    setTalkState('speaking', 'A tutora está falando… toque no botão para interromper e responder.');
    await voice.speakSequence(segments, speechOpts());
    if (run !== talk.run) return; // interrompida
  }
  if (store.getSettings().handsFree && talk.micReady) {
    startListening();
  } else {
    setTalkState(
      'idle',
      talk.retry ? 'Toque no microfone e repita a frase corrigida.' : 'Toque no microfone para responder.',
    );
  }
}

/** Monta a fala da tutora para uma resposta: correção, pedido de repetição e continuação. */
async function tutorTurn(msg) {
  if (inputMode() !== 'voz') return;
  const s = store.getSettings();
  const pt = (text) => ({ text, lang: 'pt-BR' });
  const en = (text, rate) => ({ text, lang: 'en-US', rate });
  const segments = [];
  if (s.speakExplanations && msg.comment) segments.push(pt(msg.comment));

  const fixes = msg.corrections || [];
  const sentence = msg.correctedSentence || (fixes.length === 1 ? fixes[0].corrected : '');
  if (fixes.length) {
    if (s.speakExplanations) fixes.slice(0, 2).forEach((c) => c.explanation && segments.push(pt(c.explanation)));
    if (s.retryLoop && sentence) {
      talk.retry = { sentence, reply: msg.content, attempts: 0 };
      segments.push(pt(msg.retryPrompt || practiceLine(s.persona, 'ask')), en(sentence, 0.9));
      return tutorSay(segments);
    }
    if (sentence) segments.push(pt('O certo é:'), en(sentence, 0.9));
  }
  talk.retry = null;
  segments.push(en(msg.content));
  return tutorSay(segments);
}

async function handleRepeat(text) {
  const r = talk.retry;
  const { persona } = store.getSettings();
  store.addMessage(app.sessionId, { role: 'user', content: text, spoken: true, practice: true });
  const pt = (t) => ({ text: t, lang: 'pt-BR' });
  const en = (t, rate) => ({ text: t, lang: 'en-US', rate });

  if (isGoodRepeat(text, r.sentence)) {
    talk.retry = null;
    const line = practiceLine(persona, 'ok');
    store.addMessage(app.sessionId, { role: 'practice', ok: true, content: line, target: r.sentence });
    renderMessages();
    return tutorSay([pt(line), en(r.reply)]);
  }
  r.attempts += 1;
  if (r.attempts < 2) {
    const line = practiceLine(persona, 'again');
    store.addMessage(app.sessionId, { role: 'practice', ok: false, content: `${line} “${r.sentence}”`, target: r.sentence });
    renderMessages();
    return tutorSay([pt(line), en(r.sentence, 0.85)]);
  }
  talk.retry = null;
  const line = practiceLine(persona, 'moveOn');
  store.addMessage(app.sessionId, { role: 'practice', ok: false, content: line, target: r.sentence });
  renderMessages();
  return tutorSay([pt(line), en(r.reply)]);
}

async function startListening() {
  if (!app.sessionId) return;
  hideError();
  voice.stopSpeaking();
  const run = ++talk.run;
  setTalkState('listening', talk.retry ? `Ouvindo… repita: “${talk.retry.sentence}”` : 'Ouvindo… fale em inglês. Toque de novo quando terminar.');
  let text = '';
  try {
    text = await voice.listenOnce({
      onInterim: (t) => {
        if (run === talk.run) $('#talk-live').textContent = t;
      },
    });
  } catch (err) {
    if (run !== talk.run) return;
    if (err.code === 'not-allowed' || err.code === 'service-not-allowed') talk.micReady = false;
    setTalkState('idle', err.message);
    return;
  }
  if (run !== talk.run) return;
  if (!text) {
    setTalkState('idle', 'Não ouvi nada. Toque no microfone e fale de novo.');
    return;
  }
  talk.micReady = true;
  $('#talk-live').textContent = '';
  if (text.length > 1000) text = text.slice(0, 1000);
  if (talk.retry) await handleRepeat(text);
  else await sendUserText(text, { spoken: true });
}

function practiceAgain(msg) {
  const sentence = msg.correctedSentence || msg.corrections?.[0]?.corrected;
  if (inputMode() === 'voz' && sentence) {
    stopTalk();
    talk.retry = { sentence, reply: '', attempts: 0 };
    startListening();
    return;
  }
  const input = $('#composer-input');
  input.value = '';
  input.focus();
  setVoiceNote(`Escreva: “${sentence}”`);
}

$('#talk-btn').addEventListener('click', () => {
  voice.unlockSpeech();
  if (talk.state === 'listening') voice.stopListening();
  else if (talk.state === 'speaking' || talk.state === 'idle') startListening();
});

$('#replay-btn').addEventListener('click', () => {
  if (talk.lastSegments.length) tutorSay(talk.lastSegments);
});

$('#skip-btn').addEventListener('click', () => {
  const r = talk.retry;
  stopTalk();
  if (r?.reply) tutorSay([{ text: r.reply, lang: 'en-US' }]);
});

$('#handsfree-toggle').addEventListener('change', (e) => {
  store.updateSettings({ handsFree: e.target.checked });
});

$('#kbd-btn').addEventListener('click', () => {
  stopTalk();
  store.updateSettings({ inputMode: 'texto' });
  applyInputMode();
  $('#composer-input').focus();
});

$('#mic-btn').addEventListener('click', () => {
  if (!voice.voiceSupport.input) return;
  store.updateSettings({ inputMode: 'voz' });
  applyInputMode();
  setVoiceNote('');
  setTalkState('idle', 'Toque no microfone e fale em inglês.');
  $('#talk-btn').focus();
});

function setVoiceNote(text) {
  $('#voice-note').textContent = text;
}

function speakText(text) {
  voice.unlockSpeech();
  if (!voice.speak(text, speechOpts())) {
    toast('Seu navegador não oferece leitura em voz alta.');
  }
}

/* ---------- progresso ---------- */

function renderProgress() {
  const p = store.computeProgress();
  const stats = [
    ['Conversas', p.conversations],
    ['Mensagens enviadas', p.messagesSent],
    ['Palavras em inglês', p.wordsWritten],
    ['Falas por voz', p.spokenMessages],
    ['Correções recebidas', p.correctionsReceived],
    ['Repetições certas', `${p.repeatsOk}/${p.repeatsTotal}`],
    ['Mensagens sem erro', p.cleanRate === null ? '—' : `${p.cleanRate}%`],
    ['Dias praticados', p.daysPracticed],
    ['Sequência atual', `${p.streak} dia${p.streak === 1 ? '' : 's'}`],
  ];
  const full = fullReportAllowed();
  const shown = full ? stats : stats.slice(0, 4);
  $('#stats').replaceChildren(
    ...shown.map(([label, value]) => el('div', { class: 'stat' }, el('span', { class: 'stat-value', text: String(value) }), el('span', { class: 'stat-label', text: label }))),
  );

  const max = Math.max(1, ...p.last7.map((d) => d.count));
  const weekdays = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
  $('#week-chart').replaceChildren(
    el('h2', { text: 'Mensagens nos últimos 7 dias' }),
    el(
      'ul',
      { class: 'bars', 'aria-label': 'Mensagens enviadas por dia nos últimos 7 dias' },
      p.last7.map((d) => {
        const [y, m, day] = d.day.split('-').map(Number);
        const wd = weekdays[new Date(y, m - 1, day).getDay()];
        const bar = el('span', { class: 'bar', 'aria-hidden': 'true' });
        bar.style.setProperty('--h', `${Math.round((d.count / max) * 100)}%`);
        return el('li', {}, el('span', { class: 'bar-count', text: String(d.count) }), bar, el('span', { class: 'bar-day', text: wd }), el('span', { class: 'visually-hidden', text: `${d.count} mensagens` }));
      }),
    ),
  );

  const topics = Object.entries(p.topics).sort((a, b) => b[1] - a[1]);
  $('#topic-stats').replaceChildren(
    ...(!full
      ? [
          el(
            'p',
            { class: 'card upsell' },
            el('strong', { text: 'Relatório completo no Premium. ' }),
            'Taxa de acerto, repetições certas, sequência de dias e temas praticados. ',
            el('a', { href: '#/planos', text: 'Conhecer os planos' }),
          ),
        ]
      : topics.length
      ? [el('h2', { text: 'Temas praticados' }), el('ul', { class: 'chips' }, topics.map(([t, n]) => el('li', { class: 'chip', text: `${t} · ${n}` })))]
      : []),
  );

  const sessions = store.getSessions().filter((s) => s.messages.some((m) => m.role === 'user'));
  $('#history').replaceChildren(
    ...(sessions.length
      ? sessions.map((s) => {
          const users = s.messages.filter((m) => m.role === 'user').length;
          const corr = s.messages.reduce((n, m) => n + (m.corrections?.length || 0), 0);
          return el(
            'li',
            {},
            el(
              'details',
              {},
              el('summary', {}, el('strong', { text: s.topic?.label || 'Conversa' }), ` · ${levelLabel(s.level)} · ${formatDate(s.updatedAt)} · ${users} msg · ${corr} correç${corr === 1 ? 'ão' : 'ões'}`),
              el(
                'ol',
                { class: 'transcript' },
                s.messages
                  .filter((m) => m.role !== 'note')
                  .map((m) =>
                    el(
                      'li',
                      { class: m.role },
                      el('strong', { text: m.role === 'user' ? (m.practice ? 'Você (repetição): ' : 'Você: ') : 'Tutora: ' }),
                      el('span', { lang: m.role === 'practice' ? 'pt-BR' : 'en', text: m.content }),
                    ),
                  ),
              ),
              el(
                'div',
                { class: 'row wrap' },
                el('button', { type: 'button', class: 'btn btn-sm btn-primary', text: 'Continuar conversa', onclick: () => openSession(s.id) }),
                el('button', {
                  type: 'button',
                  class: 'btn btn-sm btn-danger',
                  text: 'Apagar esta conversa',
                  onclick: async () => {
                    if (await confirmAction('Esta conversa será apagada deste navegador. Não dá para desfazer.')) {
                      store.deleteSession(s.id);
                      if (app.sessionId === s.id) app.sessionId = null;
                      renderProgress();
                      toast('Conversa apagada.');
                    }
                  },
                }),
              ),
            ),
          );
        })
      : [el('li', { class: 'muted' }, 'Nenhuma conversa ainda. ', el('a', { href: '#/praticar', text: 'Comece a praticar' }), '.')]),
  );
}

/* ---------- perfil ---------- */

/** Grupo de opções acessível (role=radio), com setas do teclado. */
function radioGroup(host, options, current, onPick, { itemClass = '', render } = {}) {
  host.replaceChildren(
    ...options.map(([value, label]) =>
      el(
        'button',
        {
          type: 'button',
          role: 'radio',
          class: typeof itemClass === 'function' ? itemClass(value) : itemClass,
          'aria-checked': String(value === current),
          tabindex: value === current ? '0' : '-1',
          'data-value': value,
          onclick: () => onPick(value),
        },
        render ? render(value, label) : label,
      ),
    ),
  );
  if (!host.querySelector('[tabindex="0"]')) host.firstElementChild?.setAttribute('tabindex', '0');
  host.onkeydown = (e) => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    e.preventDefault();
    const items = [...host.querySelectorAll('[role="radio"]')];
    const idx = items.indexOf(document.activeElement);
    const step = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1;
    const next = items[(idx + step + items.length) % items.length];
    next.focus();
    next.click();
  };
}

function refocus(hostSel) {
  $(`${hostSel} [aria-checked="true"]`)?.focus();
}

/** Conta recém-criada que ainda não passou pela personalização inicial. */
function needsOnboarding() {
  return auth.enabled() && store.getProfile().onboarded === false;
}

function finishOnboarding() {
  store.updateProfile({ onboarded: true });
  const first = learnerName().split(' ')[0];
  location.hash = '#/inicio';
  toast(`Tudo pronto${first ? `, ${first}` : ''}! Escolha um tema e comece a conversar.`);
}

function renderProfile() {
  renderAccount();
  renderPlanCard();
  const onboarding = needsOnboarding();
  $('#onboarding-intro').hidden = !onboarding;
  $('#onboarding-done').hidden = !onboarding;
  $('#h-perfil').textContent = onboarding ? 'Personalize sua conta' : 'Seu perfil';
  renderPersonaSwitches();
  const profile = store.getProfile();
  const s = store.getSettings();
  renderAvatars();
  const nameInput = $('#profile-name');
  if (document.activeElement !== nameInput) nameInput.value = profile.name;
  $('#use-name').checked = s.useName;
  $('#photo-remove').hidden = !profile.photo;
  $('#photo-label').textContent = profile.photo ? 'Trocar foto' : 'Escolher foto';

  radioGroup(
    $('#goal-choices'),
    [5, 10, 20, 30].map((n) => [n, `${n} por dia`]),
    Number(profile.dailyGoal),
    (n) => {
      store.updateProfile({ dailyGoal: n });
      renderProfile();
      refocus('#goal-choices');
    },
  );
  radioGroup(
    $('#reason-choices'),
    [['', 'Prefiro não dizer'], ...Object.entries(REASONS)],
    profile.reason || '',
    (r) => {
      store.updateProfile({ reason: r });
      renderProfile();
      refocus('#reason-choices');
    },
  );
  const pickAppearance = (patch, host) => {
    store.updateSettings(patch);
    applyAppearance();
    renderProfile();
    refocus(host);
  };
  radioGroup(
    $('#theme-choices'),
    [['auto', 'Automático'], ['light', 'Claro'], ['dark', 'Escuro']],
    s.theme,
    (theme) => pickAppearance({ theme }, '#theme-choices'),
  );
  for (const host of ['#accent-choices', '#welcome-accent']) {
    radioGroup(
      $(host),
      [['azul', 'Azul'], ['roxo', 'Roxo']],
      s.accent === 'roxo' ? 'roxo' : 'azul',
      (accent) => pickAppearance({ accent }, host),
      { itemClass: (v) => `swatch swatch-${v}`, render: (v, label) => [el('i', { 'aria-hidden': 'true' }), el('span', { text: label })] },
    );
  }
  radioGroup(
    $('#size-choices'),
    [['normal', 'Normal'], ['grande', 'Grande'], ['extra', 'Extra grande']],
    s.textSize,
    (textSize) => pickAppearance({ textSize }, '#size-choices'),
    { itemClass: (v) => `size-${v}` },
  );
}

/** Recorta a foto no centro, reduz para 256 px e devolve um JPEG em data URL. */
function processPhoto(file) {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Escolha um arquivo de imagem (JPG, PNG, WebP…).'));
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      reject(new Error('Essa imagem é grande demais (máximo 20 MB).'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Não consegui ler essa imagem.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Esse formato de imagem não abriu neste navegador. Tente uma foto JPG ou PNG.'));
      img.onload = () => {
        const size = 256;
        const side = Math.min(img.naturalWidth, img.naturalHeight);
        const sx = (img.naturalWidth - side) / 2;
        const sy = (img.naturalHeight - side) / 2;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, size, size);
        ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
        resolve(canvas.toDataURL('image/jpeg', 0.85));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

function bindHome() {
  $('#tile-topics').addEventListener('click', () => {
    const smooth = !matchMedia('(prefers-reduced-motion: reduce)').matches;
    $('#h-quick').scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' });
    setTimeout(() => $('#quick-topics button')?.focus({ preventScroll: true }), smooth ? 450 : 0);
  });
}

function bindProfile() {
  $('#onboarding-finish').addEventListener('click', finishOnboarding);
  $('#profile-name').addEventListener('input', (e) => {
    store.updateProfile({ name: e.target.value.replace(/\s+/g, ' ').slice(0, 40) });
    renderAvatars();
  });
  $('#profile-name').addEventListener('change', (e) => {
    store.updateProfile({ name: e.target.value.replace(/\s+/g, ' ').trim().slice(0, 40) });
    renderAvatars();
    toast('Nome salvo.');
  });
  $('#use-name').addEventListener('change', (e) => store.updateSettings({ useName: e.target.checked }));
  $('#photo-input').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const photo = await processPhoto(file);
      store.updateProfile({ photo });
      if (store.lastSaveFailed()) {
        store.updateProfile({ photo: '' });
        toast('Não consegui guardar a foto (armazenamento do navegador cheio).');
        return;
      }
      renderProfile();
      toast('Foto atualizada.');
    } catch (err) {
      toast(err.message);
    }
  });
  $('#photo-remove').addEventListener('click', () => {
    store.updateProfile({ photo: '' });
    renderProfile();
    $('#photo-input').focus();
    toast('Foto removida.');
  });
  $('#theme-toggle').addEventListener('click', () => {
    store.updateSettings({ theme: effectiveTheme() === 'dark' ? 'light' : 'dark' });
    applyAppearance();
    if (!$('#view-perfil').hidden) renderProfile();
  });
  darkQuery?.addEventListener?.('change', () => applyAppearance());
}

/* ---------- ajustes ---------- */

function fillVoices() {
  const select = $('#voice-select');
  const { voiceName } = store.getSettings();
  const voices = voice.listEnglishVoices();
  select.replaceChildren(
    el('option', { value: '', text: 'Padrão do navegador' }),
    ...voices.map((v) => el('option', { value: v.name, selected: v.name === voiceName, text: `${v.name} (${v.lang})` })),
  );
  fillPortugueseVoices();
}

const GENDER_LABEL = { female: 'feminina', male: 'masculina' };

function fillPortugueseVoices() {
  const select = $('#pt-voice-select');
  const { ptVoice } = store.getSettings();
  const pt = voice.listPortugueseVoices();
  const opt = (value, text) => el('option', { value, selected: value === ptVoice, text });
  select.replaceChildren(
    opt('', 'Padrão do app'),
    opt('female', 'Feminina'),
    opt('male', 'Masculina'),
    ...(pt.length ? [el('optgroup', { label: 'Vozes deste aparelho' }, pt.map((v) => opt(v.name, `${v.name} (${v.lang})`)))] : []),
  );
  const chosen = voice.portugueseVoiceFor(ptVoice);
  const hint = $('#pt-voice-hint');
  if (!voice.voiceSupport.output) hint.textContent = '';
  else if (!pt.length) hint.textContent = 'Este aparelho não tem voz em português instalada. As explicações aparecem só por escrito.';
  else {
    const want = ['female', 'male'].includes(ptVoice) ? ptVoice : '';
    const has = (g) => pt.some((v) => voice.voiceGender(v) === g);
    const missing = want && !has(want) ? ` Este aparelho não tem voz ${GENDER_LABEL[want]} em português, então usamos a disponível.` : '';
    hint.textContent = `Voz usada: ${chosen ? chosen.name : 'padrão do aparelho'}.${missing}`;
  }
}

function renderSettings() {
  renderAccount();
  const s = store.getSettings();
  renderPersonaSwitches();
  $('#revoke-adult').hidden = !s.adultConfirmed;

  const levelSelect = $('#default-level');
  levelSelect.replaceChildren(...LEVELS.map((l) => el('option', { value: l.id, selected: l.id === s.level, text: l.label })));

  const parts = [];
  parts.push(voice.voiceSupport.input ? 'Entrada por fala: disponível.' : 'Entrada por fala: indisponível neste navegador (use o teclado).');
  parts.push(voice.voiceSupport.output ? 'Leitura em voz alta: disponível.' : 'Leitura em voz alta: indisponível neste navegador.');
  $('#voice-support').textContent = parts.join(' ');
  $('#input-mode').checked = s.inputMode === 'voz' && voice.voiceSupport.input;
  $('#input-mode').disabled = !voice.voiceSupport.input;
  $('#handsfree').checked = s.handsFree;
  $('#retry-loop').checked = s.retryLoop;
  $('#speak-explanations').checked = s.speakExplanations;
  $('#speak-explanations').disabled = !voice.voiceSupport.output;
  $('#auto-speak').checked = s.autoSpeak;
  $('#auto-speak').disabled = !voice.voiceSupport.output;
  $('#speech-rate').value = String(s.speechRate);
  $('#speech-rate-out').textContent = `${Number(s.speechRate).toFixed(2)}x`;
  $('#test-voice').disabled = !voice.voiceSupport.output;
  fillVoices();

  const st = $('#ai-status');
  if (app.server.mode === 'ai') {
    st.textContent = `Este servidor tem uma IA configurada (${app.server.providerHost || 'provedor externo'}${app.server.model ? `, modelo ${app.server.model}` : ''}). O texto que você enviar é processado por esse provedor.`;
  } else if (app.server.reachable) {
    st.textContent = 'Nenhuma IA configurada neste servidor: o app funciona em modo demonstração local.';
  } else {
    st.textContent = 'Servidor indisponível (offline ou hospedagem só estática): o app funciona em modo demonstração local.';
  }
  $('#force-demo').checked = s.forceDemo;
  $('#force-demo').disabled = app.server.mode !== 'ai';
  $('#access-code-field').hidden = !app.server.accessCodeRequired;
  $('#access-code').value = s.accessCode || '';
  $('#reset-consent').hidden = !s.providerConsent;
}

function bindSettings() {
  $('#default-level').addEventListener('change', (e) => {
    store.updateSettings({ level: e.target.value });
    toast('Nível padrão atualizado.');
  });
  $('#auto-speak').addEventListener('change', (e) => store.updateSettings({ autoSpeak: e.target.checked }));
  $('#input-mode').addEventListener('change', (e) => {
    store.updateSettings({ inputMode: e.target.checked ? 'voz' : 'texto' });
    applyInputMode();
  });
  $('#handsfree').addEventListener('change', (e) => store.updateSettings({ handsFree: e.target.checked }));
  $('#retry-loop').addEventListener('change', (e) => store.updateSettings({ retryLoop: e.target.checked }));
  $('#speak-explanations').addEventListener('change', (e) => store.updateSettings({ speakExplanations: e.target.checked }));
  $('#speech-rate').addEventListener('input', (e) => {
    store.updateSettings({ speechRate: Number(e.target.value) });
    $('#speech-rate-out').textContent = `${Number(e.target.value).toFixed(2)}x`;
  });
  $('#voice-select').addEventListener('change', (e) => store.updateSettings({ voiceName: e.target.value }));
  $('#pt-voice-select').addEventListener('change', (e) => {
    store.updateSettings({ ptVoice: e.target.value });
    fillPortugueseVoices();
  });
  $('#test-voice').addEventListener('click', () => {
    voice.unlockSpeech();
    voice.speakSequence(
      [
        { text: "Hi! Let's practice English together.", lang: 'en-US' },
        { text: 'E quando você errar, eu explico em português.', lang: 'pt-BR' },
      ],
      speechOpts(),
    );
  });
  $('#force-demo').addEventListener('change', (e) => {
    store.updateSettings({ forceDemo: e.target.checked });
    renderModeBadge();
    toast(e.target.checked ? 'Modo demonstração local ativado.' : 'Respostas da IA ativadas.');
  });
  $('#access-code').addEventListener('change', (e) => {
    store.updateSettings({ accessCode: e.target.value.trim() });
    toast('Código de acesso salvo neste navegador.');
  });
  $('#reset-consent').addEventListener('click', () => {
    store.updateSettings({ providerConsent: false });
    renderSettings();
    toast('O aviso aparecerá antes da próxima mensagem para a IA.');
  });
  $('#revoke-adult').addEventListener('click', () => {
    store.updateSettings({ adultConfirmed: false, persona: 'gentil' });
    renderSettings();
    toast('Desbocada desativada. Tutora Gentil ativa.');
  });
  voice.onVoicesChanged(fillVoices);
}

/* ---------- dados ---------- */

function exportJson() {
  const data = store.exportData();
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = el('a', { href: url, download: `papo-fluente-${new Date().toISOString().slice(0, 10)}.json` });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast('Arquivo de exportação gerado.');
}

document.addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-action]');
  if (!btn) return;
  const action = btn.dataset.action;
  if (action === 'export') exportJson();
  if (action === 'clear-history' && (await confirmAction('Todas as conversas e o progresso deste navegador serão apagados. Não dá para desfazer. Exporte antes se quiser guardar.'))) {
    store.clearHistory();
    app.sessionId = null;
    route();
    toast('Histórico apagado.');
  }
  if (action === 'clear-all' && (await confirmAction('Histórico, progresso, perfil (nome e foto) e todos os ajustes (inclusive a confirmação de idade e o aviso de privacidade) serão apagados deste navegador.', 'Apagar tudo'))) {
    store.clearEverything();
    app.sessionId = null;
    applyAppearance();
    renderAvatars();
    renderModeBadge();
    route();
    toast('Todos os dados locais foram apagados.');
  }
});

/* ---------- conta: sincronização com a nuvem ---------- */

const cloud = { timer: null, retryTimer: null, pending: false, inFlight: null, failed: false, lastOk: null };

function scheduleSync() {
  if (!auth.currentUser()) return;
  cloud.pending = true;
  renderSyncStatus();
  clearTimeout(cloud.timer);
  cloud.timer = setTimeout(flushSync, 1500);
}

/** Envia os dados para a conta. Devolve true se está tudo salvo na nuvem. */
async function flushSync() {
  clearTimeout(cloud.timer);
  if (!auth.currentUser()) return true;
  if (cloud.inFlight) await cloud.inFlight;
  if (!cloud.pending) return !cloud.failed;
  cloud.pending = false;
  cloud.inFlight = auth
    .saveRemoteData(store.snapshot())
    .then(() => {
      cloud.failed = false;
      cloud.lastOk = new Date();
      return true;
    })
    .catch(() => {
      cloud.pending = true;
      cloud.failed = true;
      clearTimeout(cloud.retryTimer);
      cloud.retryTimer = setTimeout(flushSync, 30000);
      return false;
    })
    .finally(() => {
      cloud.inFlight = null;
      renderSyncStatus();
    });
  return cloud.inFlight;
}

function renderSyncStatus() {
  const node = $('#sync-status');
  if (!node || !auth.currentUser()) return;
  if (cloud.failed) node.textContent = 'Sem conexão com a nuvem agora: está tudo guardado neste aparelho e será enviado quando a internet voltar.';
  else if (cloud.pending || cloud.inFlight) node.textContent = 'Salvando na sua conta…';
  else node.textContent = 'Tudo salvo na sua conta. Entre em outro aparelho e seus dados estarão lá.';
}

window.addEventListener('online', () => flushSync());
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') flushSync();
});

/** Abre os dados da conta: baixa da nuvem, ou leva para a conta o que já existia neste aparelho. */
async function startAccount(user) {
  store.useAccount(user.id);
  let remote = null;
  let remoteFailed = false;
  try {
    remote = await auth.loadRemoteData();
  } catch {
    remoteFailed = true;
  }
  let note = '';
  if (remote) {
    if (!store.savedAt() || String(remote.savedAt || '') >= store.savedAt()) store.applyRemote(remote);
    else scheduleSync(); // este aparelho tem mudanças mais novas
  } else if (!remoteFailed) {
    track('signup', { once: `signup:${user.id}` });
    // Conta nova na nuvem: o nome da conta vale mais que o que estava no aparelho.
    if (!store.getProfile().name && user.name) store.updateProfile({ name: user.name });
    // Primeira vez nesta conta: leva para a personalização (perfil, tutora, aparência).
    store.updateProfile({ onboarded: false });
    if (app.site?.branding?.defaultAccent) store.updateSettings({ accent: app.site.branding.defaultAccent });
    const legacy = store.legacyData();
    if (legacy) {
      store.mergeIn(legacy);
      store.forgetLegacyData();
      note = 'As conversas que já estavam neste aparelho agora fazem parte da sua conta.';
    }
    scheduleSync();
  } else {
    note = 'Sem conexão com a nuvem: usando a cópia deste aparelho.';
  }
  return note;
}

/* ---------- tela de login ---------- */

let authMode = 'login'; // 'login' | 'signup'

function showApp() {
  document.body.classList.add('in-app');
  $('#boot').hidden = true;
  if ($('#auth-dialog').open) $('#auth-dialog').close();
  $('#lp-sticky').hidden = true;
  $('#auth-screen').hidden = true;
  $('#app-header').hidden = false;
  $('#main').hidden = false;
  app.ready = true;
  applySite();
  applyAppearance();
  refreshMe();
  renderAvatars();
  applyInputMode();
  renderModeBadge();
  if (needsOnboarding() && location.hash !== '#/perfil') {
    history.replaceState(null, '', `${location.pathname}#/perfil`);
  }
  route();
}

function showAuthScreen({ error = '', info = '', recovery = false, member = null } = {}) {
  app.ready = false;
  document.body.classList.remove('in-app');
  setLandingMember(member);
  if (!member) track('home_view', { once: 'session' });
  if (member && !app.me) refreshMe(); // descobre se é admin para mostrar o link do painel
  watchSticky();
  $('#boot').hidden = true;
  $('#app-header').hidden = true;
  $('#main').hidden = true;
  $('#auth-screen').hidden = false;
  applyAppearance();
  document.title = 'Papo Fluente — pratique inglês conversando';
  applySite();
  // Visitante sem preferências salvas: usa a cor padrão do site.
  if (!store.savedAt() && app.site?.branding?.defaultAccent === 'roxo') document.documentElement.setAttribute('data-accent', 'roxo');
  renderLanding();
  const list = auth.providers();
  for (const btn of $$('[data-provider]')) btn.hidden = !list.includes(btn.dataset.provider);
  $('#auth-email-block').hidden = !list.includes('email');
  $('#auth-divider').hidden = !(list.includes('email') && list.some((p) => p !== 'email'));
  $('#auth-main').hidden = recovery;
  $('#reset-form').hidden = !recovery;
  $('#auth-error').textContent = error;
  $('#auth-info').textContent = info;
  authBusy(false);
  if (!member && (error || info || recovery)) {
    showAuthDialog();
    $('#h-auth').focus();
  } else {
    if ($('#auth-dialog').open) $('#auth-dialog').close();
    $('#lp-title').focus({ preventScroll: true });
  }
}

function setAuthMode(mode) {
  authMode = mode;
  const signup = mode === 'signup';
  $('#tab-login').setAttribute('aria-selected', String(!signup));
  $('#tab-signup').setAttribute('aria-selected', String(signup));
  $('#signup-name-field').hidden = !signup;
  $('#auth-password-hint').hidden = !signup;
  $('#auth-password').setAttribute('autocomplete', signup ? 'new-password' : 'current-password');
  $('#auth-submit').textContent = signup ? 'Criar conta' : 'Entrar';
  $('#forgot-btn').hidden = signup;
}

function authBusy(on, label) {
  for (const b of $$('#auth-card button')) b.disabled = on;
  if (on && label) $('#auth-submit').textContent = label;
  if (!on) setAuthMode(authMode);
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

async function enterApp(user) {
  if ($('#auth-dialog').open) $('#auth-dialog').close();
  if (!/^#\/\w/.test(location.hash)) history.replaceState(null, '', `${location.pathname}#/inicio`);
  $('#boot').hidden = false;
  $('#auth-screen').hidden = true;
  const note = await startAccount(user);
  showApp();
  const first = store.getProfile().name.split(' ')[0];
  if (!needsOnboarding()) toast(note || `Bem-vindo(a)${first ? `, ${first}` : ''}!`);
  else if (note) toast(note);
}

function bindAuth() {
  $('#tab-login').addEventListener('click', () => setAuthMode('login'));
  $('#tab-signup').addEventListener('click', () => setAuthMode('signup'));
  for (const btn of $$('[data-provider]')) {
    btn.addEventListener('click', () => {
      authBusy(true);
      $('#auth-info').textContent = 'Abrindo a página de login…';
      auth.signInWithProvider(btn.dataset.provider);
    });
  }

  $('#auth-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = $('#auth-email').value.trim();
    const password = $('#auth-password').value;
    const name = $('#auth-name').value.replace(/\s+/g, ' ').trim();
    $('#auth-error').textContent = '';
    $('#auth-info').textContent = '';
    if (!EMAIL_RE.test(email)) {
      $('#auth-error').textContent = 'Digite um e-mail válido.';
      $('#auth-email').focus();
      return;
    }
    if (password.length < 8) {
      $('#auth-error').textContent = 'A senha precisa ter pelo menos 8 caracteres.';
      $('#auth-password').focus();
      return;
    }
    authBusy(true, 'Aguarde…');
    try {
      const session = authMode === 'signup' ? await auth.signUp(email, password, name) : await auth.signIn(email, password);
      $('#auth-password').value = '';
      if (!session) {
        authBusy(false);
        setAuthMode('login');
        $('#auth-info').textContent = `Quase lá! Enviamos um link de confirmação para ${email}. Abra o e-mail (veja também o spam), toque no link e você entra direto.`;
        return;
      }
      await enterApp(session.user);
    } catch (err) {
      authBusy(false);
      $('#auth-error').textContent = err.message || 'Não deu certo. Tente de novo.';
    }
  });

  $('#forgot-btn').addEventListener('click', async () => {
    const email = $('#auth-email').value.trim();
    $('#auth-error').textContent = '';
    $('#auth-info').textContent = '';
    if (!EMAIL_RE.test(email)) {
      $('#auth-error').textContent = 'Digite seu e-mail no campo acima e toque de novo em "Esqueci minha senha".';
      $('#auth-email').focus();
      return;
    }
    authBusy(true);
    try {
      await auth.sendPasswordReset(email);
      $('#auth-info').textContent = `Se existir uma conta com ${email}, enviamos um link para criar uma nova senha.`;
    } catch (err) {
      $('#auth-error').textContent = err.message;
    } finally {
      authBusy(false);
    }
  });

  $('#reset-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const pw = $('#new-password').value;
    $('#auth-error').textContent = '';
    if (pw.length < 8) {
      $('#auth-error').textContent = 'A senha precisa ter pelo menos 8 caracteres.';
      return;
    }
    authBusy(true);
    try {
      await auth.updatePassword(pw);
      $('#new-password').value = '';
      await enterApp(auth.currentUser());
      toast('Senha alterada.');
    } catch (err) {
      authBusy(false);
      $('#auth-error').textContent = err.message;
    }
  });

  $('#signout-btn').addEventListener('click', async () => {
    const saved = await flushSync();
    if (
      !saved &&
      !(await confirmAction(
        'Ainda não consegui salvar suas últimas mudanças na sua conta (parece que está sem internet). Se sair agora, elas se perdem. Sair mesmo assim?',
        'Sair mesmo assim',
      ))
    ) {
      return;
    }
    auth.signOut();
    leaveAccount('Você saiu da conta. Seus dados continuam salvos nela.');
  });

  $('#delete-account-btn').addEventListener('click', async () => {
    const ok = await confirmAction(
      'Sua conta e todos os dados dela (perfil, foto, conversas e progresso) serão apagados para sempre, em todos os aparelhos. Não dá para desfazer. Se quiser guardar algo, exporte antes em Ajustes.',
      'Apagar conta',
    );
    if (!ok) return;
    try {
      await auth.deleteAccount();
      leaveAccount('Sua conta e seus dados foram apagados.');
    } catch (err) {
      toast(err.message);
    }
  });
}

function leaveAccount(info) {
  stopTalk();
  app.controller?.abort();
  app.sessionId = null;
  app.me = null;
  showAdminLinks();
  clearTimeout(cloud.timer);
  clearTimeout(cloud.retryTimer);
  Object.assign(cloud, { pending: false, failed: false, inFlight: null, lastOk: null });
  store.forgetLocalCopy();
  history.replaceState(null, '', location.pathname);
  showAuthScreen();
  toast(info);
}

function renderAccount() {
  const user = auth.enabled() ? auth.currentUser() : null;
  $('#account-card').hidden = !user;
  $('#profile-where').textContent = user
    ? 'Fica salvo na sua conta: aparece igual em qualquer aparelho em que você entrar.'
    : 'Tudo aqui fica só neste aparelho.';
  $('#data-where').textContent = user
    ? 'Perfil, ajustes, conversas e progresso ficam salvos na sua conta (no banco de dados deste app) e numa cópia neste aparelho. Não usamos rastreadores nem analytics.'
    : 'Conversas, progresso e ajustes ficam só no armazenamento local deste navegador. Não usamos rastreadores nem analytics.';
  if (!user) return;
  $('#account-email').textContent = user.email || 'sua conta';
  $('#delete-account-btn').hidden = !auth.canDeleteAccount();
  renderSyncStatus();
}

/* ---------- inicialização ---------- */

const AUTH_CFG_KEY = 'papo-fluente:auth-config';

function cachedAuthConfig() {
  try {
    return JSON.parse(localStorage.getItem(AUTH_CFG_KEY) || 'null');
  } catch {
    return null;
  }
}

function cacheAuthConfig(cfg) {
  try {
    if (cfg) localStorage.setItem(AUTH_CFG_KEY, JSON.stringify(cfg));
    else localStorage.removeItem(AUTH_CFG_KEY);
  } catch {
    /* ignora */
  }
}

/** Pedido vindo da landing (/conheca/): ?entrar=cadastro|login ou ?contato=empresa. Limpa o endereço. */
function takeEntryRequest() {
  const q = new URLSearchParams(location.search);
  const want = q.get('contato') === 'empresa' ? 'empresa' : ['cadastro', 'login'].includes(q.get('entrar')) ? q.get('entrar') : '';
  if (q.has('entrar') || q.has('contato')) {
    history.replaceState(null, '', location.pathname + location.hash);
    // Veio da landing: a visita já foi contada lá.
    try {
      sessionStorage.setItem('papo-fluente:funil:home_view', '1');
    } catch {
      /* ignora */
    }
  }
  return want;
}

async function init() {
  captureSource();
  const entry = takeEntryRequest();
  bindPersonaSwitches();
  bindSettings();
  bindProfile();
  bindHome();
  bindAuth();
  bindLanding();
  bindLeadDialog();
  const onAddress = () => {
    const inApp = /^#\/\w/.test(location.hash);
    const user = auth.enabled() ? auth.currentUser() : null;
    if (app.ready && !inApp && user) showAuthScreen({ member: user });
    else if (app.ready) route();
    else if (inApp && user) showApp();
  };
  window.addEventListener('hashchange', onAddress);
  window.addEventListener('popstate', onAddress);

  app.server = await fetchServerConfig();
  app.site = app.server.site;
  // Offline: lembra que este app usa login, para abrir a conta salva no aparelho.
  if (app.server.reachable) cacheAuthConfig(app.server.auth);
  const authCfg = app.server.reachable ? app.server.auth : cachedAuthConfig();

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }

  if (!authCfg) {
    store.useAccount(null);
    showApp();
    return;
  }

  auth.configure(authCfg);
  const providersReady = auth.refreshProviders();
  store.setOnChange(scheduleSync);
  const back = await auth.consumeRedirect();
  const session = await auth.getSession();
  if (!session) {
    await providersReady;
    showAuthScreen({ error: back.error || '' });
    if (!back.error && entry === 'cadastro') openAuth('signup');
    else if (!back.error && entry === 'login') openAuth('login');
    else if (entry === 'empresa') openLeadDialog();
    return;
  }
  if (back.type === 'recovery') {
    showAuthScreen({ recovery: true, info: 'Crie sua nova senha.' });
    return;
  }
  const note = await startAccount(session.user);
  // Já tem conta e clicou em "Começar" na landing: vai direto para o app.
  if (entry === 'cadastro' || entry === 'login') history.replaceState(null, '', `${location.pathname}#/inicio`);
  if (entry === 'empresa') {
    showAuthScreen({ member: session.user });
    openLeadDialog();
    return;
  }
  if (!back.type && !/^#\/\w/.test(location.hash)) {
    showAuthScreen({ member: session.user });
    return;
  }
  showApp();
  if (back.type === 'signup') toast('E-mail confirmado. Bem-vindo(a)!');
  else if (note) toast(note);
}

init();
