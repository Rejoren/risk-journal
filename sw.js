// 自己的檔案：先連網路拿最新版，連不上才用快取。Firebase SDK：網址含版本號，快取優先。
const CACHE = 'risklog-5';
const SDK = ['app', 'auth', 'firestore-lite'].map(x => `https://www.gstatic.com/firebasejs/13.5.1/firebase-${x}.js`);
const SHELL = ['./', 'import.js', 'trades.js', 'cloud.js', 'google.js', 'firebase-config.js', 'manifest.webmanifest', 'icon-32.png', 'icon-180.png', 'icon-192.png', 'icon-512.png'];

self.addEventListener('install', e => e.waitUntil((async () => {
  const c = await caches.open(CACHE);
  await c.addAll(SHELL.map(u => new Request(u, {cache: 'reload'})));
  await Promise.allSettled(SDK.map(u => c.add(u)));
  await self.skipWaiting();
})()));

self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('risklog-') && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));

const put = async (key, res) => { if (res.ok) await (await caches.open(CACHE)).put(key, res); };

self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET') return;
  if (SDK.includes(url.href)) {
    e.respondWith(caches.match(url.href).then(hit => hit || fetch(req).then(res => { e.waitUntil(put(url.href, res.clone())); return res; })));
    return;
  }
  // 網頁字型：用過的留一份，離線也看得到
  if (/^https:\/\/fonts\.(googleapis|gstatic)\.com\//.test(url.href)) {
    e.respondWith(caches.match(url.href).then(hit => hit || fetch(req).then(res => { e.waitUntil(put(url.href, res.clone())); return res; })));
    return;
  }
  if (!url.href.startsWith(self.registration.scope)) return;
  const key = req.mode === 'navigate' ? self.registration.scope : url.origin + url.pathname;
  e.respondWith((async () => {
    const stop = new AbortController(), t = setTimeout(() => stop.abort(), 4000);
    try {
      const res = await fetch(url.href, {cache: 'no-cache', signal: stop.signal});
      if (req.mode !== 'navigate' || url.pathname === new URL(key).pathname) e.waitUntil(put(key, res.clone()));
      return res;
    } catch (err) {
      return await caches.match(key) || Response.error();
    } finally { clearTimeout(t); }
  })());
});
