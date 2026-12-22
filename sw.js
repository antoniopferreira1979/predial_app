// Predial — service worker
// Guarda o "esqueleto" da app (HTML, manifesto, ícones e bibliotecas externas)
// para que a app continue a abrir mesmo sem ligação à internet.
// Os DADOS continuam a precisar de internet (vêm do Supabase) — isto só
// garante que a aplicação em si carrega offline.

const CACHE_NAME = 'predial-cache-v2';

const APP_SHELL = [
  './predial.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './icon-512-maskable.png',
];

// Bibliotecas de terceiros (CDN) de que a app depende para arrancar.
// Mantidas em sincronia com os <script> do predial.html (SRI + versões).
const EXTERNAL_ASSETS = [
  'https://cdn.jsdelivr.net/npm/react@18.2.0/umd/react.production.min.js',
  'https://cdn.jsdelivr.net/npm/react-dom@18.2.0/umd/react-dom.production.min.js',
  'https://cdn.jsdelivr.net/npm/@babel/standalone@7.23.5/babel.min.js',
  'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js',
  'https://cdn.jsdelivr.net/npm/jspdf@2.5.2/dist/jspdf.umd.min.js',
  'https://cdn.jsdelivr.net/npm/jspdf-autotable@3.8.2/dist/jspdf.plugin.autotable.min.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    try { await cache.addAll(APP_SHELL); } catch (e) { /* ignora falhas parciais */ }
    await Promise.all(EXTERNAL_ASSETS.map(async (url) => {
      try {
        const req = new Request(url, { mode: 'no-cors' });
        const res = await fetch(req);
        await cache.put(req, res);
      } catch (e) { /* sem internet no primeiro arranque — fica por cachear */ }
    }));
  })());
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  const url = new URL(event.request.url);
  const isHTML = event.request.mode === 'navigate' || url.pathname.endsWith('.html');

  if (isHTML) {
    // Rede primeiro para o HTML (o código da app vive no predial.html):
    // garante a versão mais recente logo a seguir a um deploy; cai para a
    // cache quando está offline.
    event.respondWith((async () => {
      try {
        const response = await fetch(event.request);
        if (response && response.ok) {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        }
        return response;
      } catch (e) {
        const cached = await caches.match(event.request);
        return cached || caches.match('./predial.html') || Response.error();
      }
    })());
    return;
  }

  // Restantes recursos (bibliotecas, ícones, manifesto): cache primeiro
  // (rápido, funciona offline) e atualiza em segundo plano quando há internet.
  event.respondWith((async () => {
    const cached = await caches.match(event.request);
    const networkFetch = fetch(event.request)
      .then((response) => {
        if (response && response.ok) {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        }
        return response;
      })
      .catch(() => cached);
    return cached || networkFetch;
  })());
});
