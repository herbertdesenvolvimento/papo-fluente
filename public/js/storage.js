// Dados da pessoa: perfil, ajustes, conversas e progresso.
// Sem login, ficam só no localStorage deste navegador. Com login, cada conta
// tem sua própria cópia local (chave separada) e o app sincroniza com a nuvem.

const LEGACY_KEY = 'papo-fluente:v1';
const ACTIVE_KEY = 'papo-fluente:active'; // lido pelo theme-boot.js
const MAX_SYNCED_SESSIONS = 80; // limite enviado para a nuvem (tamanho do banco gratuito)
let KEY = LEGACY_KEY;
let onChange = null;

const DEFAULT_SETTINGS = {
  level: 'iniciante',
  persona: 'gentil',
  adultConfirmed: false,
  inputMode: 'voz', // 'voz' (padrão: conversa falada) ou 'texto'
  handsFree: true, // volta a ouvir sozinha depois que a tutora fala
  retryLoop: true, // pede para repetir em voz alta a frase corrigida
  speakExplanations: true, // lê em voz alta o comentário e a explicação em português
  autoSpeak: true, // no modo texto, lê as respostas em voz alta
  speechRate: 0.95,
  voiceName: '',
  ptVoice: '', // voz em português: '' (padrão do app), 'female', 'male' ou o nome de uma voz
  forceDemo: false,
  providerConsent: false,
  accessCode: '',
  // Aparência
  theme: 'auto', // 'auto' (segue o aparelho), 'light' ou 'dark'
  accent: 'azul', // azul (padrão) ou roxo
  textSize: 'normal', // normal, grande, extra
  useName: true, // a tutora chama a pessoa pelo nome
};

const DEFAULT_PROFILE = {
  name: '',
  photo: '', // data URL JPEG pequena (256 px), guardada só aqui
  dailyGoal: 10, // falas por dia
  reason: '',
};

function emptyState() {
  return { version: 1, settings: { ...DEFAULT_SETTINGS }, profile: { ...DEFAULT_PROFILE }, sessions: [] };
}

let state = load();

function normalize(parsed) {
  return {
    version: 1,
    savedAt: typeof parsed?.savedAt === 'string' ? parsed.savedAt : '',
    settings: { ...DEFAULT_SETTINGS, ...(parsed?.settings || {}) },
    profile: { ...DEFAULT_PROFILE, ...(parsed?.profile || {}) },
    sessions: Array.isArray(parsed?.sessions) ? parsed.sessions : [],
  };
}

function load(key = KEY) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return emptyState();
    return normalize(JSON.parse(raw));
  } catch {
    return emptyState();
  }
}

let saveError = null;
function save({ silent = false } = {}) {
  if (!silent) state.savedAt = new Date().toISOString();
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
    saveError = null;
  } catch (err) {
    saveError = err;
  }
  if (!silent && onChange) onChange();
}

/* ---------- contas ---------- */

/** Passa a usar a cópia local da conta indicada (ou a do navegador, sem login). */
export function useAccount(userId) {
  KEY = userId ? `${LEGACY_KEY}:u:${userId}` : LEGACY_KEY;
  state = load();
  try {
    localStorage.setItem(ACTIVE_KEY, KEY);
  } catch {
    /* ignora */
  }
}

/** Dados de antes do login (deste navegador), se houver conversas ou perfil. */
export function legacyData() {
  const legacy = load(LEGACY_KEY);
  const has = legacy.sessions.length || legacy.profile.name || legacy.profile.photo;
  return has ? legacy : null;
}

export function forgetLegacyData() {
  try {
    localStorage.removeItem(LEGACY_KEY);
  } catch {
    /* ignora */
  }
}

/** Apaga a cópia local da conta atual (ao sair num aparelho compartilhado). */
export function forgetLocalCopy() {
  try {
    localStorage.removeItem(KEY);
    localStorage.removeItem(ACTIVE_KEY);
  } catch {
    /* ignora */
  }
  KEY = LEGACY_KEY;
  state = emptyState();
}

export function setOnChange(fn) {
  onChange = fn;
}

export function savedAt() {
  return state.savedAt || '';
}

/** O que vai para a nuvem: tudo, menos o código de acesso do servidor. */
export function snapshot() {
  const { accessCode, ...settings } = state.settings;
  return {
    version: 1,
    savedAt: state.savedAt || new Date().toISOString(),
    settings,
    profile: state.profile,
    sessions: state.sessions.slice(0, MAX_SYNCED_SESSIONS),
  };
}

/** Troca os dados locais pelos que vieram da nuvem (mantém o código de acesso local). */
export function applyRemote(data) {
  const accessCode = state.settings.accessCode;
  state = normalize(data);
  state.settings.accessCode = accessCode || '';
  save({ silent: true });
}

/** Leva para uma conta nova os dados de antes do login (ajustes, perfil e conversas). */
export function mergeIn(other) {
  state.settings = { ...other.settings, accessCode: other.settings.accessCode || state.settings.accessCode };
  const ids = new Set(state.sessions.map((s) => s.id));
  const extra = other.sessions.filter((s) => !ids.has(s.id));
  state.sessions = [...state.sessions, ...extra].sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))).slice(0, 200);
  if (!state.profile.name && other.profile.name) state.profile.name = other.profile.name;
  if (!state.profile.photo && other.profile.photo) state.profile.photo = other.profile.photo;
  if (!state.profile.reason && other.profile.reason) state.profile.reason = other.profile.reason;
  save();
}

export function lastSaveFailed() {
  return Boolean(saveError);
}

export function getSettings() {
  return state.settings;
}

export function updateSettings(patch) {
  state.settings = { ...state.settings, ...patch };
  // Desligar a confirmação de maioridade sempre volta para a Gentil.
  if (!state.settings.adultConfirmed && state.settings.persona === 'desbocada') {
    state.settings.persona = 'gentil';
  }
  save();
  return state.settings;
}

export function getProfile() {
  return state.profile;
}

export function updateProfile(patch) {
  state.profile = { ...state.profile, ...patch };
  save();
  return state.profile;
}

export function getSessions() {
  return state.sessions;
}

export function getSession(id) {
  return state.sessions.find((s) => s.id === id) || null;
}

function newId() {
  return (crypto.randomUUID && crypto.randomUUID()) || `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export function createSession({ level, topic }) {
  const session = {
    id: newId(),
    startedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    level,
    topic, // { id, label, en }
    messages: [],
  };
  state.sessions.unshift(session);
  // Mantém no máximo 200 conversas para não estourar o armazenamento.
  state.sessions = state.sessions.slice(0, 200);
  save();
  return session;
}

export function addMessage(sessionId, message) {
  const session = getSession(sessionId);
  if (!session) return null;
  const msg = { id: newId(), ts: new Date().toISOString(), ...message };
  session.messages.push(msg);
  session.updatedAt = msg.ts;
  save();
  return msg;
}

export function deleteSession(id) {
  state.sessions = state.sessions.filter((s) => s.id !== id);
  save();
}

export function clearHistory() {
  state.sessions = [];
  save();
}

export function clearEverything() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignora */
  }
  state = emptyState();
  // Com login, grava o estado vazio para apagar também a cópia na nuvem.
  if (KEY !== LEGACY_KEY) save();
}

export function exportData() {
  const { accessCode, ...settings } = state.settings; // nunca exporta o código de acesso
  return {
    app: 'Papo Fluente',
    exportedAt: new Date().toISOString(),
    settings,
    profile: state.profile,
    sessions: state.sessions,
    progress: computeProgress(),
  };
}

function dayKey(iso) {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// Progresso calculado só a partir do que realmente aconteceu.
export function computeProgress() {
  const sessions = state.sessions.filter((s) => s.messages.some((m) => m.role === 'user'));
  const userMsgs = sessions.flatMap((s) => s.messages.filter((m) => m.role === 'user'));
  const tutorMsgs = sessions.flatMap((s) => s.messages.filter((m) => m.role === 'assistant'));
  const corrections = tutorMsgs.reduce((n, m) => n + (m.corrections?.length || 0), 0);
  const checked = tutorMsgs.filter((m) => !m.opening && !m.error).length;
  const clean = tutorMsgs.filter((m) => !m.opening && !m.error && !(m.corrections?.length)).length;
  const words = userMsgs.reduce((n, m) => n + (m.content.match(/[A-Za-z']+/g)?.length || 0), 0);

  const days = new Set(userMsgs.map((m) => dayKey(m.ts)));
  let streak = 0;
  const cursor = new Date();
  if (!days.has(dayKey(cursor.toISOString()))) cursor.setDate(cursor.getDate() - 1);
  while (days.has(dayKey(cursor.toISOString()))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }

  const topics = {};
  for (const s of sessions) {
    const label = s.topic?.label || 'Outro';
    topics[label] = (topics[label] || 0) + 1;
  }

  const last7 = [];
  for (let i = 6; i >= 0; i -= 1) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const k = dayKey(d.toISOString());
    last7.push({ day: k, count: userMsgs.filter((m) => dayKey(m.ts) === k).length });
  }

  const practice = sessions.flatMap((s) => s.messages.filter((m) => m.role === 'practice'));

  const today = dayKey(new Date().toISOString());

  return {
    today: userMsgs.filter((m) => dayKey(m.ts) === today).length,
    conversations: sessions.length,
    messagesSent: userMsgs.length,
    spokenMessages: userMsgs.filter((m) => m.spoken).length,
    repeatsOk: practice.filter((m) => m.ok).length,
    repeatsTotal: practice.length,
    wordsWritten: words,
    correctionsReceived: corrections,
    cleanRate: checked ? Math.round((clean / checked) * 100) : null,
    daysPracticed: days.size,
    streak,
    topics,
    last7,
  };
}
