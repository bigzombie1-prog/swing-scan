// 설치형 앱용 서비스 워커.
// 화면·코드(html/css/js)는 항상 새것을 먼저 받고, 안 되면 저장해 둔 것을 쓴다(예전 코드가 남지 않게).
// 큰 파일(인식 모델·wasm)은 한 번 받으면 저장해 둔 것을 쓴다(코트처럼 신호가 약한 곳에서도 열리게).
const SHELL = 'swingscan-shell-v20';
const BIG = 'swingscan-vendor-v1';
const FILES = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'js/app.js', 'js/ball.js', 'js/ball-worker.js', 'js/coach.js', 'js/decode.js', 'js/hand.js', 'js/hand-worker.js', 'js/level.js', 'js/metrics.js', 'js/mistakes.js', 'js/pose.js', 'js/pwa.js',
  'js/render.js', 'js/shotmodel.js', 'js/skill.js', 'js/sound.js', 'js/standards.js', 'js/store.js', 'js/strokes.js', 'js/theory.js',
  'models/shot.json', 'models/serve.json', 'models/level.json',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('swingscan-') && k !== SHELL && k !== BIG) await caches.delete(k);
    await self.clients.claim();
  })());
});

const timeout = (ms) => new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms));

async function bigFirst(req) {
  const c = await caches.open(BIG);
  const hit = await c.match(req.url);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok && res.status === 200) c.put(req.url, res.clone());
  return res;
}

async function freshFirst(req) {
  const c = await caches.open(SHELL);
  try {
    const res = await Promise.race([fetch(req), timeout(4000)]);
    if (res.ok && res.status === 200) c.put(req, res.clone());
    return res;
  } catch (err) {
    const hit = (await c.match(req, { ignoreSearch: true })) || (req.mode === 'navigate' ? await c.match('index.html') : null);
    if (hit) return hit;
    throw err;
  }
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || req.headers.has('range')) return;
  const url = new URL(req.url);
  if (url.origin !== location.origin || !url.pathname.startsWith(new URL('./', location.href).pathname)) return;
  if (url.pathname.includes('/research/')) return;
  e.respondWith(url.pathname.includes('/vendor/') ? bigFirst(req) : freshFirst(req));
});
