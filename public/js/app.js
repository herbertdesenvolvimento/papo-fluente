import { LEVELS, TOPICS, levelLabel } from './topics.js';
import * as store from './storage.js';
import { fetchServerConfig, sendToTutor, ApiError } from './api.js';
import { demoOpening, demoReply } from './demo.js';
import * as voice from './voice.js';
import { isGoodRepeat, practiceLine } from './practice.js';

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

const ROUTES = ['inicio', 'praticar', 'progresso', 'ajustes'];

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
  if (current === 'ajustes') renderSettings();
  document.title = `${{ inicio: 'Início', praticar: 'Praticar', progresso: 'Progresso', ajustes: 'Ajustes' }[current]} · Papo Fluente`;
  // Leva o foco para o título da tela (ajuda leitores de tela e teclado).
  const heading = $$(`#view-${current} h1`).find((h) => h.offsetParent !== null);
  if (heading && document.activeElement !== $('#composer-input')) {
    heading.setAttribute('tabindex', '-1');
    heading.focus({ preventScroll: false });
  }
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

/* ---------- personalidade ---------- */

function renderPersonaSwitches() {
  const { persona } = store.getSettings();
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
          },
          el('span', { class: 'persona-name', text: info.label }),
          host.classList.contains('compact') ? null : el('span', { class: 'persona-desc', text: info.desc }),
        ),
      ),
    );
  }
}

async function choosePersona(id, { announce = true } = {}) {
  const settings = store.getSettings();
  if (id === settings.persona) return;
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

function renderHome() {
  const last = store.getSessions().find((s) => s.messages.some((m) => m.role === 'user'));
  const resume = $('#resume-btn');
  resume.hidden = !last;
  resume.onclick = () => last && openSession(last.id);
  const p = store.computeProgress();
  $('#home-progress').textContent = p.messagesSent
    ? `Até agora: ${p.conversations} conversa(s), ${p.messagesSent} mensagem(ns) enviada(s)${p.streak ? `, sequência de ${p.streak} dia(s)` : ''}.`
    : '';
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
    return el(
      'li',
      { class: `msg user${msg.practice ? ' repeat' : ''}` },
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
async function callTutor({ forceDemo = false } = {}) {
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
      ? { ...demoOpening({ topic: session.topic, level: session.level, persona: settings.persona }), opening: true }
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
      accessCode: settings.accessCode,
      signal: app.controller.signal,
    });
    return saveTutorMessage({ ...result, opening: isOpening });
  } catch (err) {
    if (err?.code === 'aborted') return null;
    const message = err instanceof ApiError ? err.message : 'Algo deu errado. Tente de novo.';
    app.lastError = err;
    if (err?.code === 'access_code') {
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
  const { speechRate, voiceName } = store.getSettings();
  return { rate: speechRate, voiceName };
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
  $('#stats').replaceChildren(
    ...stats.map(([label, value]) => el('div', { class: 'stat' }, el('span', { class: 'stat-value', text: String(value) }), el('span', { class: 'stat-label', text: label }))),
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
    ...(topics.length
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

/* ---------- ajustes ---------- */

function fillVoices() {
  const select = $('#voice-select');
  const { voiceName } = store.getSettings();
  const voices = voice.listEnglishVoices();
  select.replaceChildren(
    el('option', { value: '', text: 'Padrão do navegador' }),
    ...voices.map((v) => el('option', { value: v.name, selected: v.name === voiceName, text: `${v.name} (${v.lang})` })),
  );
}

function renderSettings() {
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
  $('#test-voice').addEventListener('click', () => speakText("Hi! Let's practice English together."));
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
  if (action === 'clear-all' && (await confirmAction('Histórico, progresso e todos os ajustes (inclusive a confirmação de idade e o aviso de privacidade) serão apagados deste navegador.', 'Apagar tudo'))) {
    store.clearEverything();
    app.sessionId = null;
    renderModeBadge();
    route();
    toast('Todos os dados locais foram apagados.');
  }
});

/* ---------- inicialização ---------- */

async function init() {
  bindPersonaSwitches();
  bindSettings();
  applyInputMode();
  window.addEventListener('hashchange', route);
  renderModeBadge();
  route();
  app.server = await fetchServerConfig();
  renderModeBadge();
  if (!$('#view-ajustes').hidden) renderSettings();

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }
}

init();
