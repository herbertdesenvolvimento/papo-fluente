// Limite simples em memória, por IP, em janela deslizante de 1 minuto.
// Em hospedagens serverless cada instância tem sua própria memória, então
// o limite é aproximado. Para algo mais rígido, use um armazenamento externo.

const WINDOW_MS = 60_000;
const hits = new Map();
let lastSweep = Date.now();

export function checkRateLimit(key, limit) {
  const now = Date.now();
  if (now - lastSweep > WINDOW_MS) {
    for (const [k, list] of hits) {
      if (!list.length || now - list[list.length - 1] > WINDOW_MS) hits.delete(k);
    }
    lastSweep = now;
  }
  const list = (hits.get(key) || []).filter((t) => now - t < WINDOW_MS);
  if (list.length >= limit) {
    hits.set(key, list);
    return { ok: false, retryAfter: Math.ceil((WINDOW_MS - (now - list[0])) / 1000) };
  }
  list.push(now);
  hits.set(key, list);
  return { ok: true };
}
