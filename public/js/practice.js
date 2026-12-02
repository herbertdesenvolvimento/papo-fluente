// Prática de repetição por voz: compara o que a pessoa falou com a frase
// corrigida e escolhe a reação da tutora. Roda no navegador, sem IA.

const CONTRACTIONS = {
  "i'm": 'i am', "you're": 'you are', "we're": 'we are', "they're": 'they are', "he's": 'he is', "she's": 'she is',
  "it's": 'it is', "that's": 'that is', "what's": 'what is', "there's": 'there is', "i've": 'i have', "you've": 'you have',
  "we've": 'we have', "they've": 'they have', "i'll": 'i will', "you'll": 'you will', "we'll": 'we will', "i'd": 'i would',
  "don't": 'do not', "doesn't": 'does not', "didn't": 'did not', "isn't": 'is not', "aren't": 'are not', "wasn't": 'was not',
  "weren't": 'were not', "can't": 'cannot', "won't": 'will not', "wouldn't": 'would not', "couldn't": 'could not',
  "shouldn't": 'should not', "haven't": 'have not', "hasn't": 'has not', "let's": 'let us',
};

export function normalizeWords(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[’‘`]/g, "'")
    .replace(/[^a-z0-9' ]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .flatMap((w) => (CONTRACTIONS[w] ? CONTRACTIONS[w].split(' ') : [w]))
    .flatMap((w) => (w === 'cannot' ? ['can', 'not'] : [w]));
}

function lcs(a, b) {
  const dp = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) {
      dp[i][j] = a[i - 1] === b[j - 1] ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1]);
    }
  }
  return dp[a.length][b.length];
}

/** 0..1: quanto da frase-alvo foi dito, na ordem, sem palavras sobrando demais. */
export function similarity(said, target) {
  const a = normalizeWords(said);
  const b = normalizeWords(target);
  if (!a.length || !b.length) return 0;
  return lcs(a, b) / Math.max(a.length, b.length);
}

export const REPEAT_THRESHOLD = 0.8;

export function isGoodRepeat(said, target) {
  return similarity(said, target) >= REPEAT_THRESHOLD;
}

const LINES = {
  gentil: {
    ok: ['Perfeito! Você disse certinho.', 'Isso! Ficou ótimo.', 'Muito bem, agora sim!'],
    again: ['Quase lá! Escute mais uma vez e repita:', 'Foi por pouco. Ouça de novo e tente outra vez:'],
    moveOn: ['Tudo bem, a gente pratica mais depois. Vamos seguir a conversa.', 'Sem problema, vamos continuar.'],
    ask: 'Agora repita comigo:',
  },
  desbocada: {
    ok: ['Caralho, agora sim! Viu como não doeu?', 'Porra, mandou bem! Nem parecia você.', 'Aí sim, cacete! Bora seguir.'],
    again: ['Errou de novo, porra. Escuta direito e repete:', 'Quase, mas quase não conta, caralho. De novo:'],
    moveOn: ['Tá, deixa pra lá, segue o baile.', 'Beleza, a gente volta nessa merda depois. Bora conversar.'],
    ask: 'Agora repete comigo, e direito:',
  },
};

const pick = (list) => list[Math.floor(Math.random() * list.length)];

export function practiceLine(persona, kind) {
  const lines = LINES[persona] || LINES.gentil;
  return kind === 'ask' ? lines.ask : pick(lines[kind]);
}
