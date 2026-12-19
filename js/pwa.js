// 홈 화면 설치(PWA): 서비스 워커 등록, 설치 단추, 오프라인 준비.
let deferred = null;
let offline = 'none'; // none | loading | ready

const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const ua = navigator.userAgent;
const isIOS = /iphone|ipad|ipod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const offText = () => offline === 'ready' ? '인터넷 없이도 열립니다.' : offline === 'loading' ? '인터넷 없이 쓸 파일을 받는 중…' : '';

export function installHtml() {
  if (standalone()) {
    const t = offText();
    return t ? `<div class="card install" id="installCard"><p class="sub" id="offState">앱으로 실행 중 · ${t}</p></div>` : '';
  }
  let how;
  if (deferred) how = `<button class="btn primary" id="btnInstall">앱 설치</button>`;
  else if (isIOS) how = `<ol class="guide"><li>Safari 아래쪽 <b>공유</b> 단추(네모에 위 화살표)</li><li><b>홈 화면에 추가</b> 누르기</li></ol>`;
  else how = `<ol class="guide"><li>브라우저 <b>메뉴(⋮)</b> 열기</li><li><b>앱 설치</b> 또는 <b>홈 화면에 추가</b> 누르기</li></ol>`;
  return `<div class="card install" id="installCard"><h3>홈 화면에 앱으로 설치</h3><p class="sub">주소창 없이 전체 화면으로 열리고, 한 번 받아 두면 코트에서 인터넷이 약해도 켜집니다. <span id="offState">${offText()}</span></p>${how}</div>`;
}

function refresh() {
  const top = document.getElementById('btnInstallTop');
  if (top) top.hidden = standalone();
  const el = document.getElementById('installCard');
  if (!el) return;
  const html = installHtml();
  if (html) el.outerHTML = html; else el.remove();
}

addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; refresh(); });
addEventListener('appinstalled', () => { deferred = null; refresh(); });
document.addEventListener('click', async (e) => {
  if (!e.target.closest || !e.target.closest('#btnInstall, #btnInstallTop')) return;
  if (!deferred) { // 브라우저가 설치 창을 주지 않으면(아이폰 등) 방법 안내로 데려간다
    let card = document.getElementById('installCard');
    if (!card) { const host = document.querySelector('.tab:not([hidden])') || document.body; host.insertAdjacentHTML('afterbegin', installHtml()); card = document.getElementById('installCard'); }
    if (card) card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return;
  }
  const p = deferred; deferred = null;
  p.prompt();
  try { await p.userChoice; } catch { /* 닫음 */ }
  refresh();
});
addEventListener('DOMContentLoaded', refresh);
if (document.readyState !== 'loading') refresh();

// 큰 파일(인식 모델)을 한가할 때 미리 받아 둔다. 데이터 절약 모드면 건너뛴다.
const WARM = ['vendor/tasks-vision/vision_bundle.mjs', 'vendor/tasks-vision/wasm/vision_wasm_internal.js', 'vendor/tasks-vision/wasm/vision_wasm_internal.wasm', 'vendor/mp4box/styp-BbiO7KT1.mjs', 'vendor/mp4box/rolldown-runtime-CNh9ExCG.mjs', 'vendor/models/pose_landmarker_lite.task', 'vendor/models/pose_landmarker_full.task', 'vendor/mp4box/mp4box.all.mjs', 'vendor/mp4-muxer/mp4-muxer.mjs'];
async function warm() {
  if (navigator.connection && navigator.connection.saveData) return;
  offline = 'loading'; refresh();
  try {
    for (const u of WARM) { const r = await fetch(u); if (r.ok) await r.arrayBuffer(); }
    offline = 'ready';
  } catch { offline = 'none'; }
  refresh();
}

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
  addEventListener('load', async () => {
    try {
      await navigator.serviceWorker.register('sw.js');
      await navigator.serviceWorker.ready;
      if (!navigator.serviceWorker.controller) await new Promise((r) => navigator.serviceWorker.addEventListener('controllerchange', r, { once: true }));
      setTimeout(warm, 3000);
    } catch (err) { console.warn('서비스 워커 등록 안 됨', err); }
  });
}
