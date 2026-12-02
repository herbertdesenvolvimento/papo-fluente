// Aplica tema, cor e tamanho de letra antes da página aparecer (evita "piscar").
// Script clássico e pequeno: roda antes do app. Usa os dados da conta ativa.
(function () {
  try {
    var key = localStorage.getItem('papo-fluente:active') || 'papo-fluente:v1';
    var raw = localStorage.getItem(key);
    var s = raw ? JSON.parse(raw).settings || {} : {};
    var root = document.documentElement;
    if (s.theme === 'light' || s.theme === 'dark') root.setAttribute('data-theme', s.theme);
    if (s.accent && s.accent !== 'verde') root.setAttribute('data-accent', s.accent);
    if (s.textSize && s.textSize !== 'normal') root.setAttribute('data-size', s.textSize);
  } catch (e) {
    /* sem armazenamento: usa o padrão */
  }
})();
