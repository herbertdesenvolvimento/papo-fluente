// Catálogo de níveis e temas prontos.

export const LEVELS = [
  { id: 'iniciante', label: 'Iniciante', hint: 'Frases curtas e vocabulário do dia a dia.' },
  { id: 'intermediario', label: 'Intermediário', hint: 'Conversa natural, expressões comuns.' },
  { id: 'avancado', label: 'Avançado', hint: 'Vocabulário rico, nuances e idiomatismos.' },
];

export const TOPICS = [
  { id: 'viagem', label: 'Viagem', en: 'travel', icon: '✈️' },
  { id: 'comida', label: 'Comida', en: 'food and restaurants', icon: '🍲' },
  { id: 'trabalho', label: 'Trabalho', en: 'work and careers', icon: '💼' },
  { id: 'social', label: 'Situações sociais', en: 'social situations and making friends', icon: '🎉' },
  { id: 'rotina', label: 'Rotina', en: 'daily routine', icon: '⏰' },
  { id: 'entrevista', label: 'Entrevista de emprego', en: 'a job interview', icon: '🤝' },
  { id: 'compras', label: 'Compras', en: 'shopping', icon: '🛍️' },
  { id: 'filmes', label: 'Filmes e séries', en: 'movies and TV shows', icon: '🎬' },
];

export function levelLabel(id) {
  return LEVELS.find((l) => l.id === id)?.label || id;
}

export function topicLabel(topic) {
  return topic?.label || 'Conversa livre';
}
