// Modo demonstração local: regras simples que rodam no navegador, sem IA e
// sem enviar nada para fora. Detecta erros comuns de falantes de português
// e continua a conversa com perguntas prontas. Toda resposta sai marcada
// como demonstração.

const pick = (list, seed = Math.random()) => list[Math.floor(seed * list.length) % list.length];

function thirdPerson(verb) {
  const lower = verb.toLowerCase();
  if (lower === 'have') return 'has';
  if (lower === 'go') return 'goes';
  if (lower === 'do') return 'does';
  if (/[^aeiou]y$/.test(lower)) return `${lower.slice(0, -1)}ies`;
  if (/(s|sh|ch|x|z|o)$/.test(lower)) return `${lower}es`;
  return `${lower}s`;
}

const BASE_FORM = { went: 'go', did: 'do', saw: 'see', ate: 'eat', had: 'have', got: 'get', made: 'make', took: 'take', came: 'come', bought: 'buy', was: 'be', were: 'be', said: 'say', knew: 'know', thought: 'think' };

// Evita falsos positivos em perguntas e modais: "Did she go", "Can he swim".
const NOT_AFTER = '(?<!\\b(?:did|does|do|didn\'t|doesn\'t|can|could|will|would|should|must|might|may)\\s)';

// Cada regra: padrão, função de correção, explicação neutra e piada (Desbocada).
const RULES = [
  {
    pattern: /\b(I|you|we|they|he|she) (have|has) (\d{1,3}) years?( old)?\b/gi,
    fix: (m, subj, _v, n) => {
      const be = { i: 'am', you: 'are', we: 'are', they: 'are', he: 'is', she: 'is' }[subj.toLowerCase()];
      return `${subj === 'i' ? 'I' : subj} ${be} ${n} years old`;
    },
    explain: 'Em inglês, a idade usa o verbo "to be" (ser/estar), não "have": "I am 20 years old".',
    joke: 'Você não "possui" anos guardados numa gaveta, caralho. Idade é com "to be".',
  },
  {
    pattern: /\bI have (hungry|thirsty|sleepy|cold|hot|afraid|fear)\b/gi,
    fix: (m, adj) => `I am ${adj.toLowerCase() === 'fear' ? 'afraid' : adj.toLowerCase()}`,
    explain: 'Fome, sede, sono, frio e medo são estados em inglês: usa-se "I am hungry", não "I have hungry".',
    joke: '"I have hungry" é o português vestido de inglês numa festa à fantasia de quinta categoria.',
  },
  {
    pattern: /\bI am agree\b/gi,
    fix: () => 'I agree',
    explain: '"Agree" já é verbo: diga "I agree", sem o "am".',
    joke: 'Esse "am" aí tá sobrando que nem vela em bolo de criança. "Agree" já é verbo, porra.',
  },
  {
    pattern: /\bpeople (is|was)\b/gi,
    fix: (m, v) => `people ${v.toLowerCase() === 'is' ? 'are' : 'were'}`,
    explain: '"People" é plural em inglês, então pede "are"/"were".',
    joke: '"People" é um monte de gente, cacete. Plural: "are".',
  },
  {
    pattern: /\bpeoples\b/gi,
    fix: () => 'people',
    explain: '"People" já é o plural de "person"; "peoples" só existe no sentido de "povos".',
    joke: '"Peoples"? Tá falando de povos indígenas ou só exagerou no plural, criatura?',
  },
  {
    pattern: /\b(he|she|it) don't\b/gi,
    fix: (m, s) => `${s} doesn't`,
    explain: 'Com he/she/it, a negação no presente usa "doesn\'t".',
    joke: 'He/she/it e "don\'t" juntos é briga de casal. O certo é "doesn\'t", porra.',
  },
  {
    pattern: new RegExp(`${NOT_AFTER}\\b(he|she|it) (have|like|want|need|live|work|go|play|love|eat|study|know|think|watch|do|speak|say|cook|travel|get)\\b`, 'gi'),
    fix: (m, s, v) => `${s} ${thirdPerson(v)}`,
    explain: 'No presente simples, com he/she/it o verbo ganha "-s" (ou "-es", "-ies"; "have" vira "has").',
    joke: 'Esqueceu o "-s" da terceira pessoa, o erro mais clássico do universo. Puta merda.',
  },
  {
    pattern: /\bdidn'?t (went|did|saw|ate|had|got|made|took|came|bought|said|knew|thought)\b/gi,
    fix: (m, v) => `${m.toLowerCase().startsWith('didnt') ? "didn't" : m.slice(0, m.length - v.length - 1)} ${BASE_FORM[v.toLowerCase()]}`,
    explain: 'Depois de "didn\'t", o verbo volta para a forma base: "I didn\'t go", não "didn\'t went".',
    joke: 'Passado duas vezes na mesma frase? O "didn\'t" já fez o serviço, deixa o verbo em paz, caralho.',
  },
  {
    pattern: /\bexplain me\b/gi,
    fix: () => 'explain to me',
    explain: 'Em inglês se diz "explain something to someone": "Can you explain it to me?".',
    joke: '"Explain me" é tradução direta, e tradução direta é a mãe de todas as merdas.',
  },
  {
    pattern: /\b(depends?|depending) of\b/gi,
    fix: (m, d) => `${d} on`,
    explain: 'A preposição de "depend" é "on": "It depends on the weather".',
    joke: '"Depends of" é o português gritando dentro da sua cabeça. É "depends on".',
  },
  {
    pattern: /\bmarried with\b/gi,
    fix: () => 'married to',
    explain: 'Em inglês alguém é "married to" outra pessoa.',
    joke: 'Casado "with"? Casou com a pessoa ou com o buffet? É "married to".',
  },
  {
    pattern: /\bmake (a|some|many|one|two|few) questions?\b/gi,
    fix: (m) => m.replace(/make/i, 'ask'),
    explain: 'Perguntas se "ask" (ask a question), não se "make".',
    joke: 'Pergunta não se fabrica, se faz com "ask". Fábrica de perguntas é foda.',
  },
  {
    pattern: /\bmore (better|worse|bigger|smaller|easier|harder|cheaper)\b/gi,
    fix: (m, c) => c,
    explain: 'Comparativos com "-er" (ou irregulares como "better") já significam "mais": não use "more" junto.',
    joke: '"More better" é tipo "mais melhor". Escolhe um, porra.',
  },
  {
    pattern: /\b(informations|advices|furnitures|homeworks|equipments)\b/gi,
    fix: (m) => m.slice(0, -1),
    explain: 'Essas palavras são incontáveis em inglês e não vão para o plural.',
    joke: 'Essa palavra não tem plural em inglês, nem com reza brava.',
  },
  {
    pattern: /\bin the weekend\b/gi,
    fix: () => 'on the weekend',
    explain: 'No inglês americano se diz "on the weekend" (no britânico, "at the weekend").',
    joke: 'Ninguém fica "dentro" do fim de semana, caralho. É "on the weekend".',
  },
  {
    pattern: /\b(go|goes|went|going|come|came|coming|get|got) to home\b/gi,
    fix: (m, v) => `${v} home`,
    explain: 'Com "go/come/get", "home" não leva "to": "I go home".',
    joke: 'Esse "to" antes de "home" é um penetra. Tira ele daí.',
  },
  {
    pattern: /\bdo you can\b/gi,
    fix: (m) => (m[0] === 'D' ? 'Can you' : 'can you'),
    explain: 'Perguntas com "can" invertem a ordem sem "do": "Can you help me?".',
    joke: '"Do you can" é auxiliar em cima de auxiliar. Puta merda, é "Can you".',
  },
  {
    pattern: /\bhow do you call\b/gi,
    fix: (m) => (m[0] === 'H' ? 'What do you call' : 'what do you call'),
    explain: 'Para perguntar o nome de algo, diga "What do you call...?".',
    joke: '"How do you call" é o "como se chama" traduzido no tapa. É "What do you call".',
  },
  {
    pattern: /\bsince (\d+|two|three|four|five|six|seven|eight|nine|ten|many|a few) (years|months|weeks|days|hours)\b/gi,
    fix: (m, n, u) => `for ${n} ${u}`,
    explain: 'Para duração use "for" (for 2 years); "since" vem com um ponto no tempo (since 2020).',
    joke: '"Since" é para ponto no tempo, tipo "since 2020". Duração é "for", cacete.',
  },
  {
    pattern: /\bI born\b/gi,
    fix: () => 'I was born',
    explain: 'Nascer em inglês é passivo: "I was born in...".',
    joke: 'Você não "nasceu" sozinho, alguém te pariu. É "I was born", na voz passiva.',
  },
  {
    pattern: /\bassist(ed|ing)? (a |the |to )?(movie|film|series|show|game|match|tv)\b/gi,
    fix: (m, suf = '', art = '', obj) => `watch${suf === 'ed' ? 'ed' : suf === 'ing' ? 'ing' : ''} ${art === 'to ' ? '' : art}${obj}`,
    explain: '"Assist" é falso cognato: significa "ajudar". Para filme ou jogo, use "watch".',
    joke: 'Você "ajudou" o filme? "Assist" é falso cognato, porra. É "watch".',
  },
  {
    pattern: /(^|[\s"(])i(?=['’][a-z]|[\s,.!?]|$)/g,
    fix: (m, pre) => `${pre}I`,
    explain: 'O pronome "I" (eu) é sempre escrito com letra maiúscula em inglês.',
    joke: 'O "I" é maiúsculo sempre. O inglês é egocêntrico assim mesmo.',
    tag: 'pronoun',
  },
];

const PT_HINT = /\b(eu|você|voce|não|nao|que|é|está|tenho|gosto|muito|para|uma|com|porque|também|tambem|sim|olá|ola)\b/gi;

function looksPortuguese(text) {
  const words = text.split(/\s+/).filter(Boolean).length || 1;
  const hits = (text.match(PT_HINT) || []).length;
  return hits >= 2 && hits / words > 0.25;
}

export function findMistakes(text) {
  const corrections = [];
  const covered = [];
  let corrected = text;
  for (const rule of RULES) {
    rule.pattern.lastIndex = 0;
    const matches = [...text.matchAll(rule.pattern)];
    if (!matches.length) continue;
    // Mostra só um trecho por erro: ignora ocorrências já cobertas por outra correção.
    const first = matches.find((m) => !covered.some(([s, e]) => m.index < e && m.index + m[0].length > s));
    corrected = corrected.replace(rule.pattern, (...args) => rule.fix(...args));
    if (!first) continue;
    covered.push([first.index, first.index + first[0].length]);
    const original = first[0].trim();
    const fixed = first[0].replace(new RegExp(rule.pattern.source, rule.pattern.flags.replace('g', '')), rule.fix).trim();
    if (original === fixed) continue;
    corrections.push({ original, corrected: fixed, explain: rule.explain, joke: rule.joke });
  }
  return { corrections: corrections.slice(0, 4), corrected };
}

const QUESTIONS = {
  viagem: {
    b: ['Do you like to travel?', 'Where do you want to go on vacation?', 'Do you prefer the beach or the mountains?', 'What is your favorite city?'],
    m: ['What was the most memorable trip you have ever taken?', 'If you could travel anywhere next month, where would you go and why?', 'Do you prefer planning every detail or improvising on a trip?', 'What do you always pack in your suitcase?'],
  },
  comida: {
    b: ['What is your favorite food?', 'Do you like to cook?', 'What do you eat for breakfast?', 'Do you like pizza?'],
    m: ['What dish from your region would you recommend to a tourist?', 'Have you ever tried a food that you really disliked?', 'Do you prefer eating out or cooking at home? Why?', 'What is the best restaurant you have been to?'],
  },
  trabalho: {
    b: ['What do you do?', 'Do you like your job?', 'What time do you start work?', 'Do you work from home?'],
    m: ['What does a typical workday look like for you?', 'What skills would you like to develop in your career?', 'How do you deal with stress at work?', 'Would you rather work in an office or remotely?'],
  },
  social: {
    b: ['Do you have many friends?', 'What do you do with your friends on the weekend?', 'Do you like parties?', 'How do you say hello to a new person?'],
    m: ['How do you usually start a conversation with someone you just met?', 'What makes a party really fun for you?', 'Is it easy for you to make new friends? Why?', 'How do you politely leave a conversation?'],
  },
  rotina: {
    b: ['What time do you wake up?', 'What do you do in the morning?', 'Do you exercise?', 'What do you do at night?'],
    m: ['What part of your daily routine would you like to change?', 'Are you a morning person or a night owl?', 'How do you usually unwind after a long day?', 'What habit has made the biggest difference in your life?'],
  },
  entrevista: {
    b: ['Tell me about yourself.', 'What is your job?', 'Why do you want this job?', 'What are you good at?'],
    m: ['Can you tell me about a challenge you faced at work and how you solved it?', 'Where do you see yourself in five years?', 'What is your greatest strength, and how has it helped you?', 'Why should we hire you instead of other candidates?'],
  },
  compras: {
    b: ['Do you like shopping?', 'Where do you buy clothes?', 'What did you buy last week?', 'Do you shop online?'],
    m: ['Do you prefer shopping online or in physical stores? Why?', 'What was the best purchase you made this year?', 'How do you decide if something is worth the price?', 'Have you ever regretted buying something?'],
  },
  filmes: {
    b: ['Do you like movies?', 'What is your favorite TV show?', 'Do you watch movies at home or at the cinema?', 'Who is your favorite actor?'],
    m: ['What series are you watching at the moment, and would you recommend it?', 'Which movie could you watch again and again?', 'Do you prefer watching with subtitles or dubbed? Why?', 'What makes a good plot twist, in your opinion?'],
  },
};

function genericQuestions(topicText, level) {
  const t = topicText;
  return level === 'iniciante'
    ? [`Do you like ${t}?`, `Why do you like ${t}?`, `Tell me one thing about ${t}.`, `Is ${t} popular in your city?`]
    : [`What first got you interested in ${t}?`, `What do most people get wrong about ${t}?`, `How has ${t} changed in recent years?`, `What would you tell a beginner about ${t}?`];
}

const REACTIONS = {
  gentil: {
    iniciante: ['Nice!', 'Cool!', 'Great!', 'I see.', 'Good!'],
    intermediario: ['That sounds interesting.', 'Oh, really?', 'I totally get that.', 'Nice, thanks for sharing.'],
    avancado: ['That is a fascinating point.', 'Fair enough, I can see where you are coming from.', 'Interesting take.', 'I hadn\'t thought of it that way.'],
  },
  desbocada: {
    iniciante: ['Okay, okay!', 'Not bad!', 'Ha, cool.', 'Alright!'],
    intermediario: ['Well, look at you.', 'Huh, fair enough.', 'Okay, I\'ll allow it.', 'Not bad at all, champ.'],
    avancado: ['Bold claim. I respect it.', 'Look at you, all articulate and stuff.', 'Huh, you actually have a point there.', 'Alright, philosopher, I\'ll bite.'],
  },
};

const COMMENTS = {
  gentil: {
    ok: ['Muito bem! Sua frase está correta.', 'Ótimo! Não encontrei erros nessa frase.', 'Mandou bem, frase correta!'],
    err: ['Boa tentativa! Só um ajuste para ficar natural:', 'Você se comunicou bem! Vamos só ajustar um detalhe:', 'Quase lá! Olha esse ponto:'],
    pt: 'Percebi que você escreveu em português. No modo demonstração eu não traduzo frases, mas pode tentar em inglês do seu jeito: o erro faz parte do aprendizado!',
  },
  desbocada: {
    ok: ['Porra, mandou bem! Nada pra corrigir.', 'Caralho, frase limpinha. Tô até emocionada.', 'Olha só, acertou tudo. Milagres acontecem.'],
    err: ['Puta merda, quase! Bora consertar essa bagunça:', 'Que porra é essa? Calma, dá pra salvar:', 'Ih, tropeçou feio. Vem cá que eu explico:'],
    pt: 'Isso aí é português, espertinho. No modo demonstração eu não traduzo porra nenhuma: tenta em inglês, nem que saia torto.',
  },
};

const OPENINGS = {
  gentil: {
    iniciante: 'Hi! I\'m happy to practice with you. Let\'s talk about {topic}.',
    intermediario: 'Hey there! Great to have you here. Today let\'s chat about {topic}.',
    avancado: 'Welcome! I\'m looking forward to a good conversation about {topic}.',
  },
  desbocada: {
    iniciante: 'Hey! Ready to suffer a little? Let\'s talk about {topic}.',
    intermediario: 'Well, well, look who showed up. Let\'s talk about {topic}, shall we?',
    avancado: 'Ah, a brave soul. Let\'s dissect {topic} like grown-ups.',
  },
};

function questionPool(topic, level) {
  const preset = QUESTIONS[topic?.id];
  if (preset) return level === 'iniciante' ? preset.b : preset.m;
  return genericQuestions(topic?.label || 'this topic', level);
}

function nextQuestion(topic, level, history) {
  const asked = new Set(history.filter((m) => m.role === 'assistant').map((m) => m.content));
  const pool = questionPool(topic, level);
  const fresh = pool.filter((q) => ![...asked].some((a) => a.includes(q)));
  return pick(fresh.length ? fresh : pool);
}

export function demoOpening({ topic, level, persona, name = '' }) {
  const p = OPENINGS[persona] ? persona : 'gentil';
  const topicText = topic?.en || topic?.label || 'anything you like';
  let greeting = OPENINGS[p][level].replace('{topic}', topicText);
  // Com nome no perfil: "Hi, Ana!" / "look who showed up, Ana."
  if (name) greeting = greeting.replace(/[!.]/, (m) => `, ${name}${m}`);
  return {
    reply: `${greeting} ${questionPool(topic, level)[0]}`,
    corrections: [],
    comment: '',
    retryPrompt: '',
    correctedSentence: '',
    source: 'demo',
  };
}

export function demoReply({ text, topic, level, persona, history }) {
  const p = COMMENTS[persona] ? persona : 'gentil';
  const lvl = REACTIONS[p][level] ? level : 'iniciante';
  const question = nextQuestion(topic, lvl, history);

  if (looksPortuguese(text)) {
    return {
      reply: `Let's try that in English! ${question}`,
      corrections: [],
      comment: COMMENTS[p].pt,
      retryPrompt: '',
      correctedSentence: '',
      source: 'demo',
    };
  }

  const { corrections, corrected } = findMistakes(text);
  const reaction = pick(REACTIONS[p][lvl]);
  const isQuestion = /\?\s*$/.test(text.trim());
  const answerNote = isQuestion
    ? lvl === 'iniciante'
      ? 'Good question! '
      : 'Good question, but in demo mode I can only ask, not answer. '
    : '';

  return {
    reply: `${isQuestion ? answerNote : `${reaction} `}${question}`,
    corrections: corrections.map((c) => ({
      original: c.original,
      corrected: c.corrected,
      explanation: p === 'desbocada' ? `${c.joke} ${c.explain}` : c.explain,
    })),
    comment: pick(corrections.length ? COMMENTS[p].err : COMMENTS[p].ok),
    correctedSentence: corrections.length ? corrected : '',
    retryPrompt: corrections.length
      ? p === 'desbocada'
        ? 'Agora manda de novo, direito dessa vez, porra:'
        : 'Agora repita comigo a frase corrigida:'
      : '',
    source: 'demo',
  };
}
