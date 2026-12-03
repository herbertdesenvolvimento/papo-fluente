// Voz com recursos nativos do navegador (Web Speech API), sem serviços pagos.
// O microfone só é solicitado quando a pessoa toca no botão de falar.

const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;

export const voiceSupport = {
  input: Boolean(Recognition),
  output: 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window,
};

/* ---------- ouvir ---------- */

let recognition = null;

const RECOGNITION_ERRORS = {
  'not-allowed': 'O acesso ao microfone foi negado. Libere o microfone nas configurações do navegador para conversar por voz.',
  'service-not-allowed': 'O reconhecimento de fala está bloqueado neste navegador.',
  'no-speech': 'Não ouvi nada. Toque no microfone e fale de novo.',
  'audio-capture': 'Nenhum microfone encontrado.',
  network: 'O reconhecimento de fala deste navegador precisa de internet.',
  'language-not-supported': 'Este navegador não reconhece fala em inglês.',
};

/**
 * Ouve uma fala em inglês. Resolve com o texto reconhecido ('' se nada foi dito
 * ou se foi cancelado) e rejeita com uma mensagem em português em caso de erro.
 */
export function listenOnce({ onInterim, lang = 'en-US' } = {}) {
  return new Promise((resolve, reject) => {
    if (!Recognition) {
      reject(new Error('Seu navegador não oferece reconhecimento de fala. Chrome, Edge e Safari costumam oferecer.'));
      return;
    }
    stopListening();
    const rec = new Recognition();
    recognition = rec;
    rec.lang = lang;
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;

    let finalText = '';
    let failure = null;
    rec.onresult = (event) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const r = event.results[i];
        if (r.isFinal) finalText += r[0].transcript;
        else interim += r[0].transcript;
      }
      onInterim?.((finalText + interim).trim());
    };
    rec.onerror = (event) => {
      if (event.error === 'aborted') return;
      if (event.error === 'no-speech') return; // trata como "nada foi dito"
      failure = new Error(RECOGNITION_ERRORS[event.error] || 'Não foi possível reconhecer a fala. Tente de novo.');
      failure.code = event.error;
    };
    rec.onend = () => {
      if (recognition === rec) recognition = null;
      if (failure) reject(failure);
      else resolve(finalText.trim());
    };
    try {
      rec.start();
    } catch {
      recognition = null;
      reject(new Error('Não foi possível iniciar o microfone.'));
    }
  });
}

/** Encerra a escuta e entrega o que já foi reconhecido. */
export function stopListening() {
  if (recognition) {
    try {
      recognition.stop();
    } catch {
      /* já parado */
    }
  }
}

/** Cancela a escuta descartando o que foi dito. */
export function abortListening() {
  if (recognition) {
    const rec = recognition;
    recognition = null;
    try {
      rec.abort();
    } catch {
      /* já parado */
    }
  }
}

export function isListening() {
  return Boolean(recognition);
}

/* ---------- falar ---------- */

export function listEnglishVoices() {
  if (!voiceSupport.output) return [];
  return window.speechSynthesis.getVoices().filter((v) => v.lang?.toLowerCase().startsWith('en'));
}

/* Padrões definidos no Painel do Administrador (sotaque, gênero, preferir vozes naturais). */
const defaults = { accent: 'en-US', gender: 'female', rate: 1, preferNatural: true };

export function configureDefaults(v = {}) {
  if (v.accent === 'en-US' || v.accent === 'en-GB') defaults.accent = v.accent;
  if (['female', 'male', 'any'].includes(v.gender)) defaults.gender = v.gender;
  if (typeof v.rate === 'number' && v.rate >= 0.6 && v.rate <= 1.3) defaults.rate = v.rate;
  if (typeof v.preferNatural === 'boolean') defaults.preferNatural = v.preferNatural;
}

export const defaultRate = () => defaults.rate;

const NATURAL_RE = /natural|neural|online|premium|enhanced|aprimorad/i;
const FEMALE_RE = /female|woman|samantha|ava|allison|susan|zira|aria|jenny|emma|libby|sonia|serena|karen|moira|tessa|victoria|joanna|salli|kendra|kimberly|ivy|michelle|ana|francisca|luciana|maria|vitoria|thalita|camila|google us english|google uk english female/i;
const MALE_RE = /male|man|daniel|alex|fred|david|mark|guy|davis|tony|ryan|thomas|oliver|arthur|george|matthew|joey|justin|antonio|donato|fabio|julio|ricardo|google uk english male/i;

function score(v, lang) {
  let n = 0;
  const vl = (v.lang || '').replace('_', '-');
  if (vl.toLowerCase() === lang.toLowerCase()) n += 8;
  if (defaults.preferNatural && NATURAL_RE.test(v.name)) n += 6;
  if (defaults.gender === 'female' && FEMALE_RE.test(v.name) && !MALE_RE.test(v.name)) n += 4;
  if (defaults.gender === 'male' && MALE_RE.test(v.name)) n += 4;
  if (v.localService === false) n += 1; // vozes online costumam soar melhor
  return n;
}

function best(list, lang) {
  return [...list].sort((a, b) => score(b, lang) - score(a, lang))[0] || null;
}

function voiceFor(lang, preferredName) {
  const voices = window.speechSynthesis.getVoices();
  const base = lang.slice(0, 2).toLowerCase();
  if (base === 'en') {
    const en = voices.filter((v) => v.lang?.toLowerCase().startsWith('en'));
    return en.find((v) => v.name === preferredName) || best(en, defaults.accent);
  }
  const same = voices.filter((v) => v.lang?.toLowerCase().replace('_', '-').startsWith(base));
  return best(same, lang);
}

export function onVoicesChanged(cb) {
  if (voiceSupport.output) window.speechSynthesis.addEventListener?.('voiceschanged', cb);
}

/**
 * Alguns navegadores (iOS em especial) só liberam a fala depois de um toque.
 * Chame dentro de um evento de clique antes de respostas assíncronas.
 */
export function unlockSpeech() {
  if (!voiceSupport.output) return;
  try {
    const u = new SpeechSynthesisUtterance(' ');
    u.volume = 0;
    window.speechSynthesis.speak(u);
  } catch {
    /* ignora */
  }
}

let speakToken = 0;

/**
 * Fala uma sequência de trechos, cada um no seu idioma.
 * segments: [{ text, lang: 'en-US' | 'pt-BR', rate? }]
 * Resolve com true ao terminar ou false se for interrompida.
 */
export function speakSequence(segments, { rate = 1, voiceName = '' } = {}) {
  const list = segments.filter((s) => s?.text?.trim());
  if (!voiceSupport.output || !list.length) return Promise.resolve(false);
  const synth = window.speechSynthesis;
  synth.cancel();
  const token = ++speakToken;

  return new Promise((resolve) => {
    let index = 0;
    let watchdog;
    const finish = (ok) => {
      clearTimeout(watchdog);
      resolve(ok);
    };
    const next = () => {
      clearTimeout(watchdog);
      if (token !== speakToken) return finish(false);
      if (index >= list.length) return finish(true);
      const seg = list[index++];
      const u = new SpeechSynthesisUtterance(seg.text);
      u.lang = seg.lang || 'en-US';
      u.rate = (seg.rate || 1) * rate;
      const v = voiceFor(u.lang, voiceName);
      if (v) u.voice = v;
      let advanced = false;
      const advance = () => {
        if (advanced) return;
        advanced = true;
        next();
      };
      u.onend = advance;
      u.onerror = advance;
      // Alguns navegadores às vezes não disparam onend: segue mesmo assim.
      const words = seg.text.split(/\s+/).length;
      watchdog = setTimeout(advance, 4000 + (words * 650) / Math.max(0.5, u.rate));
      synth.speak(u);
    };
    next();
  });
}

export function speak(text, { rate = 1, voiceName = '', lang = 'en-US' } = {}) {
  if (!voiceSupport.output || !text) return false;
  speakSequence([{ text, lang }], { rate, voiceName });
  return true;
}

export function stopSpeaking() {
  speakToken += 1;
  if (voiceSupport.output) window.speechSynthesis.cancel();
}

export function isSpeaking() {
  return voiceSupport.output && window.speechSynthesis.speaking;
}
