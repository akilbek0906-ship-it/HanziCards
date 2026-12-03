// Service worker: сайт открывается без интернета и ставится на телефон как приложение.
// Файлы сайта — «сначала сеть» (всегда свежая версия, без сети — из кэша).
// Озвучка, шрифты и библиотеки — «сначала кэш» (они не меняются).
const VERSION = 'v15';
const SHELL = 'hanzi-shell-' + VERSION, MEDIA = 'hanzi-media-' + VERSION;
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'auth.js', 'config.js', 'decks.js', 'i18n.js', 'lessons.js',
  'extras.js', 'privacy.html', 'manifest.webmanifest', 'audio/index.json', 'data/hanzi.json', 'icons/icon-192.png', 'icons/favicon-48.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('hanzi-') && k !== SHELL && k !== MEDIA).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || /supabase\.co$/.test(url.hostname)) return;          // вход и синхронизация — только сеть
  const same = url.origin === location.origin;
  if (same && /\/audio\/.+\.(mp3|bin)$/.test(url.pathname)) return e.respondWith(cacheFirst(req, MEDIA));
  if (same) return e.respondWith(networkFirst(req));
  if (/fonts\.(googleapis|gstatic)\.com$|cdn\.jsdelivr\.net$/.test(url.hostname)) return e.respondWith(cacheFirst(req, MEDIA));
});

async function networkFirst(req) {
  const cache = await caches.open(SHELL);
  try {
    const res = await fetch(req);
    if (res.ok) cache.put(req, res.clone());
    return res;
  } catch {
    return (await cache.match(req, { ignoreSearch: true })) || (req.mode === 'navigate' && await cache.match('index.html')) || Response.error();
  }
}
async function cacheFirst(req, name) {
  const cache = await caches.open(name);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok || res.type === 'opaque') cache.put(req, res.clone());
  return res;
}
