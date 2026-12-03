// Service worker: guarda a "casca" do app para abrir offline.
// A API nunca é armazenada em cache. Mude VERSION a cada publicação.
const VERSION = 'papo-fluente-v16';
const SHELL = [
  '/',
  '/index.html',
  '/css/styles.css',
  '/css/app2.css',
  '/img/lp/hero.svg',
  '/img/lp/tutora-desbocada.svg',
  '/js/app.js',
  '/js/api.js',
  '/js/demo.js',
  '/js/practice.js',
  '/js/theme-boot.js',
  '/js/auth.js',
  '/js/storage.js',
  '/js/topics.js',
  '/js/voice.js',
  '/js/plans-ui.js',
  '/js/funnel.js',
  '/manifest.webmanifest',
  '/icons/icon.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(VERSION).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;

  // Rede primeiro (para pegar atualizações), cache como reserva offline.
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(VERSION).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(() =>
        caches.match(request).then((hit) => hit || (request.mode === 'navigate' ? caches.match('/index.html') : Response.error())),
      ),
  );
});
