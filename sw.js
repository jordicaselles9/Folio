const CACHE_PREFIX = 'folio-lectura-';
const CACHE_NAME = `${CACHE_PREFIX}v10`;
const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './assets/icon.svg',
  './assets/icon-maskable.svg',
  './assets/apple-touch-icon.png',
  './assets/icon-192.png',
  './assets/icon-512.png',
  './css/tokens.css',
  './css/base.css',
  './css/components.css',
  './css/views.css',
  './js/app.js',
  './js/bookSearch.js',
  './js/db.js',
  './js/store.js',
  './js/sync.js',
  './js/timer.js',
  './js/markdown.js',
  './js/utils.js',
  './js/views/home.js',
  './js/views/library.js',
  './js/views/bookDetail.js',
  './js/views/explore.js',
  './js/views/archive.js',
  './js/views/modals.js'
];

const IS_LOCALHOST =
  self.location.hostname === 'localhost' ||
  self.location.hostname === '127.0.0.1' ||
  self.location.hostname === '[::1]';

self.addEventListener('install', (event) => {
  self.skipWaiting();
  if (IS_LOCALHOST) return;
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_ASSETS))
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => {
            const isFolioCache = k.startsWith(CACHE_PREFIX) || k === 'folio-cache-v1';
            return IS_LOCALHOST ? isFolioCache : (isFolioCache && k !== CACHE_NAME);
          })
          .map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  // On localhost / 127.0.0.1, never intercept or cache — always load fresh files
  if (IS_LOCALHOST) return;

  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  // Never cache GitHub API or external book search API calls
  if (
    url.hostname === 'api.github.com' ||
    url.hostname === 'www.googleapis.com' ||
    url.hostname === 'openlibrary.org'
  ) {
    return;
  }

  // Network-first for Google Fonts or external assets
  if (url.origin !== self.location.origin) {
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res.ok && (url.hostname.includes('fonts.googleapis.com') || url.hostname.includes('fonts.gstatic.com'))) {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(request, clone));
          }
          return res;
        })
        .catch(() => caches.open(CACHE_NAME).then((c) => c.match(request)))
    );
    return;
  }

  // Network-first for HTML, JS, CSS and JSON so updates apply immediately when online
  const isCodeOrDoc =
    request.mode === 'navigate' ||
    /\.(?:html|js|css|json)$/i.test(url.pathname) ||
    url.pathname.endsWith('/');

  if (isCodeOrDoc) {
    event.respondWith(
      fetch(request)
        .then((networkRes) => {
          if (networkRes && networkRes.ok) {
            const clone = networkRes.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
          }
          return networkRes;
        })
        .catch(() => caches.open(CACHE_NAME).then((cache) => cache.match(request)))
    );
    return;
  }

  // Stale-while-revalidate for static icons/images
  event.respondWith(
    caches.open(CACHE_NAME).then((cache) =>
      cache.match(request).then((cached) => {
        const fetchPromise = fetch(request)
          .then((networkRes) => {
            if (networkRes && networkRes.ok) {
              cache.put(request, networkRes.clone());
            }
            return networkRes;
          })
          .catch(() => cached);
        return cached || fetchPromise;
      })
    )
  );
});
