// 앱 화면 파일만 저장해 두는 서비스워커. 구글 출입 화면(다른 주소)과 기사님 자료는 저장하지 않는다.
const C = 'sv-shell-v3';
const FILES = ['./', './index.html', './app.js?v=3', './app.css?v=3', './manifest.webmanifest', './icon-192.png', './icon-512.png', './favicon.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(C).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== C).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (u.origin !== location.origin || e.request.method !== 'GET') return;
  // 새 파일을 먼저 받고, 인터넷이 안 되면 저장해 둔 화면을 보여 준다
  e.respondWith(fetch(e.request).then(r => { const cp = r.clone(); caches.open(C).then(c => c.put(e.request, cp)); return r; }).catch(() => caches.match(e.request).then(r => r || caches.match('./index.html'))));
});
