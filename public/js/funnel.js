// Funil de vendas: guarda de onde a pessoa veio (primeiro contato) e conta as etapas.
// Sem cookies de terceiros e sem dados pessoais: só "qual etapa" e "qual origem".

const SRC_KEY = 'papo-fluente:origem';
const TTL = 30 * 86400000; // a origem vale por 30 dias

const REFERRERS = [
  [/(^|\.)instagram\.com$/, 'instagram'],
  [/(^|\.)(facebook\.com|fb\.com|fb\.me|m\.facebook\.com|l\.facebook\.com)$/, 'facebook'],
  [/(^|\.)(whatsapp\.com|wa\.me)$/, 'whatsapp'],
  [/(^|\.)(google\.[a-z.]+)$/, 'google'],
  [/(^|\.)(bing\.com)$/, 'bing'],
  [/(^|\.)(youtube\.com|youtu\.be)$/, 'youtube'],
  [/(^|\.)(tiktok\.com)$/, 'tiktok'],
  [/(^|\.)(linkedin\.com|lnkd\.in)$/, 'linkedin'],
  [/(^|\.)(t\.co|twitter\.com|x\.com)$/, 'x'],
];

function read() {
  try {
    const v = JSON.parse(localStorage.getItem(SRC_KEY) || 'null');
    return v && Date.now() - v.at < TTL ? v : null;
  } catch {
    return null;
  }
}

/** Anota a origem do primeiro contato (link com ?utm_source=… ou o site que mandou a pessoa). */
export function captureSource() {
  const q = new URLSearchParams(location.search);
  const utm = q.get('utm_source') || q.get('ref') || q.get('origem');
  const campaign = q.get('utm_campaign') || q.get('campanha') || '';
  const current = read();
  let source = '';
  if (utm) source = utm;
  else if (!current && document.referrer) {
    try {
      const host = new URL(document.referrer).hostname;
      if (host !== location.hostname) source = (REFERRERS.find(([re]) => re.test(host)) || [null, 'outros-sites'])[1];
    } catch {
      /* ignora */
    }
  }
  if (source && (!current || utm)) {
    try {
      localStorage.setItem(SRC_KEY, JSON.stringify({ source, campaign, at: Date.now() }));
    } catch {
      /* ignora */
    }
  }
}

/** Conta uma etapa. once: 'session' (uma vez por visita), 'ever' (uma vez neste aparelho) ou chave própria. */
export function track(event, { once } = {}) {
  try {
    if (once) {
      const custom = once !== 'session' && once !== 'ever' && once !== true;
      const key = `papo-fluente:funil:${custom ? once : event}`;
      const store = once === 'session' ? sessionStorage : localStorage;
      if (store.getItem(key)) return;
      store.setItem(key, '1');
    }
  } catch {
    /* sem armazenamento: conta mesmo assim */
  }
  const src = read() || {};
  const body = JSON.stringify({ action: 'event', event, source: src.source || 'direto', campaign: src.campaign || '' });
  try {
    fetch('/api/site', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => {});
  } catch {
    /* ignora */
  }
}
