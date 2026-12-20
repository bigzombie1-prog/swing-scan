// 치는 손 자동 판별: 화면에서 라켓을 찾아, 어느 손목에 붙어 있는지로 가린다.
// 손목 속도로 가리는 방법은 공개 영상에서 틀렸다(서브 토스하는 손·공 건네는 손이 더 빠르게 잡히고, 양손 백핸드는 받치는 손이 더 빠르다).
// 라켓 방식은 공개 영상 12편에서 표가 난 11편 모두 맞았고(오른손 101표 : 왼손 17표), 한 번 정한 뒤 뒤집힌 적이 없었다.
// 모델은 vendor 폴더에 있어 인터넷 없이 돌고, 그림은 기기 밖으로 나가지 않는다.
let wk = null, busy = null, seq = 0, ok = false;
const wait = new Map();
// 라켓 찾기는 일꾼(hand-worker.js)에서 돈다. 준비되면 true.
export function initRacket() {
  if (!busy) busy = new Promise((res, rej) => {
    try {
      wk = new Worker(new URL('./hand-worker.js', import.meta.url));
      wk.onmessage = (e) => {
        if ('ready' in e.data) { if (e.data.ready) { ok = true; res(true); } else { busy = null; rej(new Error(e.data.why)); } return; }
        const f = wait.get(e.data.id); wait.delete(e.data.id); if (f) f(e.data.boxes);
      };
      wk.onerror = () => { busy = null; rej(new Error('worker')); for (const f of wait.values()) f([]); wait.clear(); };
    } catch (e) { busy = null; rej(e); }
  });
  return busy;
}

// 기준(사람 키 대비): 라켓 상자가 한 손목에 0.1 안으로 붙어 있고, 다른 손목은 그보다 0.15 넘게 떨어져 있을 때만 한 표.
// 두 손목이 다 또렷이 보일 때(0.5 이상)만 본다. 안 보이는 손목은 자리가 틀리게 나와, 양손 백핸드 준비를 왼손으로 잘못 본다.
const NEAR = 0.1, GAP = 0.15, VIS = 0.5, BIG = 0.9;
const dBox = (px, py, b) => Math.hypot(Math.max(b.x - px, 0, px - b.x - b.w), Math.max(b.y - py, 0, py - b.y - b.h));
export function voteFrom(lm, boxes, sw, sh) {
  if (lm[15 * 4 + 3] < VIS || lm[16 * 4 + 3] < VIS) return null;
  let y0 = Infinity, y1 = -Infinity;
  for (let k = 0; k < 33; k++) { const y = lm[k * 4 + 1] * sh; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  const ph = Math.max(y1 - y0, 20);
  let best = null;
  for (const b of boxes) {
    if (Math.max(b.w, b.h) > ph * BIG) continue; // 사람만 한 상자는 라켓이 아니다
    const dl = dBox(lm[15 * 4] * sw, lm[15 * 4 + 1] * sh, b) / ph, dr = dBox(lm[16 * 4] * sw, lm[16 * 4 + 1] * sh, b) / ph;
    if (Math.min(dl, dr) > NEAR) continue;
    if (!best || b.s > best.s) best = { s: b.s, dl, dr };
  }
  if (!best || Math.abs(best.dl - best.dr) < GAP) return null;
  return best.dr < best.dl ? 'R' : 'L';
}

// 사람 둘레만 잘라(라켓까지 들어오게 키의 0.6배씩 넓혀) 일꾼에게 넘기고, 화면 좌표로 바꾼 라켓 상자를 돌려받는다.
// 화면 전체에서 찾으면 멀리 선 사람의 라켓은 너무 작다.
// 두 걸음으로 나눈 까닭: 불러온 영상은 장면이 곧 닫히므로 '잘라 두기'까지는 그 자리에서 기다리고, '찾기'는 기다리지 않는다.
export async function racketSnap(source, lm, sw, sh) {
  if (!wk || !ok || !globalThis.createImageBitmap) return null;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let k = 0; k < 33; k++) { const x = lm[k * 4] * sw, y = lm[k * 4 + 1] * sh; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  const ph = Math.max(y1 - y0, 20);
  const cx0 = Math.max(0, Math.floor(x0 - ph * 0.6)), cy0 = Math.max(0, Math.floor(y0 - ph * 0.45));
  const cw = Math.min(sw, Math.ceil(x1 + ph * 0.6)) - cx0, ch = Math.min(sh, Math.ceil(y1 + ph * 0.15)) - cy0;
  if (cw < 16 || ch < 16) return null;
  const k = Math.min(1, 384 / Math.max(cw, ch));
  const bmp = await createImageBitmap(source, cx0, cy0, cw, ch, { resizeWidth: Math.round(cw * k), resizeHeight: Math.round(ch * k), resizeQuality: 'low' });
  return { bmp, cx0, cy0, k };
}
export async function racketFind(snap) {
  const { bmp, cx0, cy0, k } = snap, id = ++seq;
  const boxes = await new Promise((res) => { wait.set(id, res); wk.postMessage({ id, bmp }, [bmp]); setTimeout(() => { if (wait.delete(id)) res([]); }, 4000); });
  return boxes.map((b) => ({ x: cx0 + b.x / k, y: cy0 + b.y / k, w: b.w / k, h: b.h / k, s: b.s }));
}
export async function racketBoxes(source, lm, sw, sh) {
  const snap = await racketSnap(source, lm, sw, sh);
  return snap ? racketFind(snap) : [];
}
export const racketReady = () => ok;

// 표를 차례로 쌓는다. 한쪽이 2표 앞서면 그 손으로 정하고, 4표 앞서면 굳힌다(더 보지 않는다).
// 그 사이에 반대쪽 표가 쌓여 뒤집히면 손을 바꾼다 = 처음 본 것을 첫 스윙들 동안 계속 확인한다.
export const HAND_PICK = 2, HAND_LOCK = 4;
export const newHandState = () => ({ s: 0, n: 0, r: 0, l: 0, hand: null, locked: false, last: -1, ms: [], off: false, fly: 0, log: [] });
export function handStep(H, v, t) {
  if (!v || H.locked) return null;
  H.n++; if (v === 'R') H.r++; else H.l++;
  H.s = Math.max(-HAND_LOCK, Math.min(HAND_LOCK, H.s + (v === 'R' ? 1 : -1)));
  H.log.push({ t, v });
  const now = H.s >= HAND_PICK ? 'R' : H.s <= -HAND_PICK ? 'L' : H.hand;
  if (Math.abs(H.s) >= HAND_LOCK) H.locked = true;
  if (now === H.hand) return null;
  H.hand = now;
  return now;
}
