// Configurações do site editáveis no Painel do Administrador: planos e preços,
// vozes, textos da página inicial, redes sociais e personalização.
// Tudo aqui é público (vai para o navegador): nunca coloque segredos.

export const PLAN_IDS = ['basic', 'premium', 'enterprise'];
export const PERSONA_IDS = ['gentil', 'desbocada'];
const SOCIAL_IDS = ['instagram', 'facebook', 'youtube', 'tiktok', 'whatsapp'];

export const DEFAULT_SITE = Object.freeze({
  branding: {
    defaultAccent: 'azul',
    announcement: '',
    supportEmail: '',
  },
  home: {
    heroTitle: 'Destrave seu inglês conversando em voz alta, sem vergonha de errar.',
    heroSubtitle:
      'Sua tutora de inteligência artificial conversa com você a qualquer hora, responde falando e corrige cada erro com uma explicação simples em português. Quanto mais você fala, mais rápido destrava.',
    ctaLabel: 'Começar grátis agora',
  },
  social: { instagram: '', facebook: '', youtube: '', tiktok: '', whatsapp: '' },
  plans: {
    basic: {
      name: 'Basic',
      tagline: 'Para começar a praticar',
      priceMonth: 0,
      priceYear: 0,
      dailyMessages: 15,
      personas: ['gentil'],
      aiVoice: false,
      aiVoiceMonthly: 0,
      fullReport: false,
      features: [
        '15 mensagens por dia com a tutora',
        'Tutora Gentil',
        'Correções explicadas em português',
        'Voz do seu aparelho',
      ],
    },
    premium: {
      name: 'Premium',
      tagline: 'Para quem quer fluência',
      priceMonth: 29.9,
      priceYear: 97,
      dailyMessages: 300,
      personas: ['gentil', 'desbocada'],
      aiVoice: true,
      aiVoiceMonthly: 300,
      fullReport: true,
      features: [
        'Conversas sem limite (uso justo)',
        'As duas tutoras: Gentil e Desbocada',
        'Vozes naturais de IA (em breve)',
        'Relatório de progresso completo',
      ],
    },
    enterprise: {
      name: 'Enterprise',
      tagline: 'Para escolas e empresas',
      priceMonth: 0,
      priceYear: 0,
      dailyMessages: 300,
      personas: ['gentil', 'desbocada'],
      aiVoice: true,
      aiVoiceMonthly: 300,
      fullReport: true,
      features: ['Plano sob medida para a sua equipe', 'Vários alunos e turmas', 'Suporte dedicado', 'Condições especiais de pagamento'],
    },
  },
  voice: {
    accent: 'en-US',
    gender: 'female',
    ptGender: 'female',
    rate: 1,
    preferNatural: true,
  },
  payments: { enabled: false },
});

const clone = (v) => JSON.parse(JSON.stringify(v));

function str(v, fallback, max) {
  if (typeof v !== 'string') return fallback;
  return v.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, max);
}
function num(v, fallback, min, max, decimals = 2) {
  const n = typeof v === 'string' ? Number(v.replace(',', '.')) : v;
  if (typeof n !== 'number' || !Number.isFinite(n)) return fallback;
  const f = 10 ** decimals;
  return Math.round(Math.min(max, Math.max(min, n)) * f) / f;
}
const bool = (v, fallback) => (typeof v === 'boolean' ? v : fallback);
const pick = (v, list, fallback) => (list.includes(v) ? v : fallback);

function httpsUrl(v) {
  const s = str(v, '', 300);
  if (!s) return '';
  try {
    const u = new URL(s);
    return u.protocol === 'https:' ? u.href : '';
  } catch {
    return '';
  }
}

function plan(input, def) {
  const p = input && typeof input === 'object' ? input : {};
  const personas = Array.isArray(p.personas) ? PERSONA_IDS.filter((id) => p.personas.includes(id)) : def.personas;
  const features = Array.isArray(p.features)
    ? p.features.map((f) => str(f, '', 90)).filter(Boolean).slice(0, 8)
    : def.features;
  return {
    name: str(p.name, def.name, 30) || def.name,
    tagline: str(p.tagline, def.tagline, 80),
    priceMonth: num(p.priceMonth, def.priceMonth, 0, 100000),
    priceYear: num(p.priceYear, def.priceYear, 0, 1000000),
    dailyMessages: num(p.dailyMessages, def.dailyMessages, 0, 100000, 0),
    personas: personas.length ? personas : ['gentil'],
    aiVoice: bool(p.aiVoice, def.aiVoice),
    aiVoiceMonthly: num(p.aiVoiceMonthly, def.aiVoiceMonthly, 0, 1000000, 0),
    fullReport: bool(p.fullReport, def.fullReport),
    features,
  };
}

/** Valida e completa as configurações (o que vier do Painel ou do banco). */
export function sanitizeSite(input) {
  const d = DEFAULT_SITE;
  const s = input && typeof input === 'object' ? input : {};
  const b = s.branding || {};
  const h = s.home || {};
  const so = s.social || {};
  const pl = s.plans || {};
  const v = s.voice || {};
  const social = {};
  for (const id of SOCIAL_IDS) {
    social[id] = id === 'whatsapp' ? str(so[id], '', 20).replace(/\D/g, '').slice(0, 15) : httpsUrl(so[id]);
  }
  const email = str(b.supportEmail, '', 200);
  return {
    branding: {
      defaultAccent: pick(b.defaultAccent, ['azul', 'roxo'], d.branding.defaultAccent),
      announcement: str(b.announcement, '', 200),
      supportEmail: /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) ? email : '',
    },
    home: {
      heroTitle: str(h.heroTitle, d.home.heroTitle, 120) || d.home.heroTitle,
      heroSubtitle: str(h.heroSubtitle, d.home.heroSubtitle, 300) || d.home.heroSubtitle,
      ctaLabel: str(h.ctaLabel, d.home.ctaLabel, 30) || d.home.ctaLabel,
    },
    social,
    plans: {
      basic: plan(pl.basic, d.plans.basic),
      premium: plan(pl.premium, d.plans.premium),
      enterprise: plan(pl.enterprise, d.plans.enterprise),
    },
    voice: {
      accent: pick(v.accent, ['en-US', 'en-GB'], d.voice.accent),
      gender: pick(v.gender, ['female', 'male', 'any'], d.voice.gender),
      ptGender: pick(v.ptGender, ['female', 'male'], d.voice.ptGender),
      rate: num(v.rate, d.voice.rate, 0.6, 1.3),
      preferNatural: bool(v.preferNatural, d.voice.preferNatural),
    },
    payments: { enabled: false },
  };
}

export function defaultSite() {
  return clone(sanitizeSite(DEFAULT_SITE));
}
