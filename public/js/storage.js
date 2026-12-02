// Tudo o que a pessoa faz fica no localStorage deste navegador.

const KEY = 'papo-fluente:v1';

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
  forceDemo: false,
  providerConsent: false,
  accessCode: '',
  // Aparência
  theme: 'auto', // 'auto' (segue o aparelho), 'light' ou 'dark'
  accent: 'verde', // verde, azul, roxo, rosa, grafite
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

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return emptyState();
    const parsed = JSON.parse(raw);
    return {
      version: 1,
      settings: { ...DEFAULT_SETTINGS, ...(parsed.settings || {}) },
      profile: { ...DEFAULT_PROFILE, ...(parsed.profile || {}) },
      sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
    };
  } catch {
    return emptyState();
  }
}

let saveError = null;
function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
    saveError = null;
  } catch (err) {
    saveError = err;
  }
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
