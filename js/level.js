// 카메라 수평 보정. 휴대폰이 기울어 있으면 어깨 기울기 같은 값이 그만큼 틀어지므로, '아래 방향(중력)'을 알아내 관절 좌표를 바로 세운다.
// 아래 방향을 아는 길은 둘: ① 휴대폰의 기울기 센서(실시간 촬영) ② 화면 속 직선(펜스·기둥·코트 선).
// 좌표: x 화면 오른쪽, y 화면 아래, z 카메라에서 멀어지는 쪽. 수평인 카메라에서 아래 방향 g = (0, 1, 0).

const D = 180 / Math.PI;
export const FK = 0.8; // 초점 거리 가정: 화면 긴 변의 0.8배 (휴대폰 기본 카메라 영상에 가까운 값)

const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const median = (a) => { const s = a.filter(Number.isFinite).sort((x, y) => x - y); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : NaN; };

// roll: 옆으로 기운 각도(화면이 시계 방향으로 돌아가 보이면 +), pitch: 앞뒤로 숙인 각도(카메라가 아래를 보면 +)
export const tiltOf = (g) => ({ roll: Math.atan2(g[0], g[1]) * D, pitch: Math.asin(Math.max(-1, Math.min(1, g[2]))) * D });
export function gravityOf(roll, pitch) {
  const r = roll / D, p = pitch / D;
  return [Math.sin(r) * Math.cos(p), Math.cos(r) * Math.cos(p), Math.sin(p)];
}
// g를 (0,1,0)으로 보내는 가장 작은 회전 (좌우로 도는 방향은 건드리지 않는다)
export function levelMatrix(g) {
  const [x, y, z] = norm(g), k = 1 / (1 + y);
  // v = g × e = (−z, 0, x), R = I + [v]× + [v]×² / (1 + g·e)
  return [1 - x * x * k, -x, -x * z * k, x, y, z, -x * z * k, -z, 1 - z * z * k];
}
// 보정은 옆 기울기(roll)만 한다. 앞뒤로 숙인 각도(pitch)는 보정하지 않는다:
// 영상을 일부러 기울여 재 본 결과(research/tools/tilt_exp.mjs), 옆으로 5~10° 기울이면 서브 어깨 기울기가 2~4° 틀어지고 보정하면 0.4~0.9°로 돌아왔다.
// 앞뒤로 5~10° 숙였을 때는 값이 거의 안 변했고(0.3~1.5°), 보정하면 오히려 4~9° 틀어졌다. 인식 모델이 몸을 스스로 바로 세워 내놓기 때문이다.
export const rollOnly = (g) => gravityOf(tiltOf(g).roll, 0);
// 관절 33개의 3차원 좌표(길이 99)를 바로 세운다
export function levelWorld(w, R) {
  const o = new Float32Array(w.length);
  for (let i = 0; i < w.length; i += 3) {
    const x = w[i], y = w[i + 1], z = w[i + 2];
    o[i] = R[0] * x + R[1] * y + R[2] * z; o[i + 1] = R[3] * x + R[4] * y + R[5] * z; o[i + 2] = R[6] * x + R[7] * y + R[8] * z;
  }
  return o;
}
// 이미 찍어 둔 좌표 전체를 한 번에 바로 세운다. fr.level에 적어 두어 두 번 적용하지 않는다.
export function applyLevel(fr, info) {
  if (fr.level && fr.level.applied) return fr;
  const R = levelMatrix(info.g);
  for (let i = 0; i < fr.w.length; i++) if (fr.w[i]) fr.w[i] = levelWorld(fr.w[i], R);
  fr.level = { ...info, applied: true };
  return fr;
}

// ───────── ① 기울기 센서 ─────────
// 방향 센서의 beta(앞뒤)·gamma(좌우)로 '기기에서 본 아래 방향'을 구하고, 화면 회전과 앞·뒤 카메라에 맞춰 영상 좌표로 옮긴다.
export function gravityFromOrientation(beta, gamma, screenAngle = 0, front = false) {
  const b = beta / D, c = gamma / D, a = screenAngle / D;
  // 기기 좌표(x 화면 오른쪽, y 화면 위, z 화면에서 나오는 쪽)에서 본 아래 방향
  const dx = Math.cos(b) * Math.sin(c), dy = -Math.sin(b), dz = -Math.cos(b) * Math.cos(c);
  // 화면이 돌아가 있으면(가로로 눕힘) 지금 화면 기준의 오른쪽·위로 바꾼다
  const sx = dx * Math.cos(a) - dy * Math.sin(a), sy = dx * Math.sin(a) + dy * Math.cos(a);
  // 영상 좌표: 뒤 카메라는 화면 뒤쪽을, 앞 카메라는 화면 앞쪽을 본다 (저장되는 영상은 거울처럼 뒤집히지 않은 실제 방향)
  return front ? [-sx, -sy, dz] : [sx, -sy, -dz];
}
let ori = null, listening = false;
const onOri = (e) => { if (e.beta != null && e.gamma != null) ori = { beta: e.beta, gamma: e.gamma, at: performance.now() }; };
// 사용자가 단추를 누른 바로 그 순간에 불러야 한다 (아이폰은 그때만 허락 창을 띄운다)
export async function startSensor() {
  if (typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) return false;
  try {
    if (typeof DeviceOrientationEvent.requestPermission === 'function' && (await DeviceOrientationEvent.requestPermission()) !== 'granted') return false;
  } catch (e) { return false; }
  if (!listening) { window.addEventListener('deviceorientation', onOri); listening = true; }
  return true;
}
export function stopSensor() {
  if (listening) window.removeEventListener('deviceorientation', onOri);
  listening = false; ori = null;
}
// 지금 아래 방향. 센서 값이 없거나(컴퓨터 웹캠) 말이 안 되면 null.
export const sensorAlive = () => !!ori && performance.now() - ori.at <= 1500;
export function sensorGravity(front) {
  if (!ori || performance.now() - ori.at > 1500) return null;
  const angle = (typeof screen !== 'undefined' && screen.orientation ? screen.orientation.angle : (typeof window !== 'undefined' && window.orientation) || 0) || 0;
  const g = gravityFromOrientation(ori.beta, ori.gamma, angle, front);
  // 영상은 늘 바로 선 채로 오므로 아래 방향이 화면 아래에서 35° 넘게 벗어날 수 없다. 벗어나면 믿지 않는다(바닥에 눕혀 둔 경우 등).
  return g[1] > Math.cos(35 / D) ? g : null;
}
// 장면마다 흔들리지 않게 천천히 따라가는 값
export function smoothGravity(prev, g, k = 0.08) {
  return prev ? norm([prev[0] + (g[0] - prev[0]) * k, prev[1] + (g[1] - prev[1]) * k, prev[2] + (g[2] - prev[2]) * k]) : g;
}

// ───────── ② 화면 속 직선 ─────────
// 밝기 그림(gray: 길이 w·h)에서 곧은 선분을 찾는다. 밝기가 변하는 방향이 비슷한 점들을 이어 붙여 한 덩어리로 묶고, 가늘고 긴 덩어리만 남긴다.
export function findSegments(gray, w, h) {
  const n = w * h, b = new Float32Array(n), tmp = new Float32Array(n);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; tmp[i] = (gray[i - (x > 0)] + 2 * gray[i] + gray[i + (x < w - 1)]) / 4; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; b[i] = (tmp[i - (y > 0 ? w : 0)] + 2 * tmp[i] + tmp[i + (y < h - 1 ? w : 0)]) / 4; }
  const mag = new Float32Array(n), ang = new Float32Array(n);
  let sum = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    const gx = b[i - w + 1] + 2 * b[i + 1] + b[i + w + 1] - b[i - w - 1] - 2 * b[i - 1] - b[i + w - 1];
    const gy = b[i + w - 1] + 2 * b[i + w] + b[i + w + 1] - b[i - w - 1] - 2 * b[i - w] - b[i - w + 1];
    mag[i] = Math.hypot(gx, gy); ang[i] = Math.atan2(gy, gx); sum += mag[i];
  }
  const T = Math.max(24, Math.min(60, (sum / n) * 1.6));
  // 센 점부터 씨앗으로 쓴다 (세기별로 칸에 나눠 담기)
  const NB = 48, top = T * 8, heads = new Int32Array(NB).fill(-1), next = new Int32Array(n);
  for (let i = 0; i < n; i++) if (mag[i] >= T) { const k = Math.min(NB - 1, Math.floor(((mag[i] - T) / (top - T)) * NB)); next[i] = heads[k]; heads[k] = i; }
  const used = new Uint8Array(n), stack = new Int32Array(n), reg = new Int32Array(n);
  const TOL = 22.5 / D, PI2 = Math.PI * 2, minLen = Math.max(24, 0.06 * Math.max(w, h)), out = [];
  const NBR = [-w - 1, -w, -w + 1, -1, 1, w - 1, w, w + 1];
  for (let k = NB - 1; k >= 0; k--) for (let seed = heads[k]; seed >= 0; seed = next[seed]) {
    if (used[seed]) continue;
    let top2 = 0, cnt = 0, sx = Math.cos(ang[seed]), sy = Math.sin(ang[seed]), ra = ang[seed];
    stack[top2++] = seed; used[seed] = 1;
    while (top2) {
      const p = stack[--top2];
      reg[cnt++] = p;
      const px = p % w;
      if (px < 1 || px > w - 2 || p < w || p >= n - w) continue;
      for (let q = 0; q < 8; q++) {
        const j = p + NBR[q];
        if (used[j] || mag[j] < T) continue;
        let d = Math.abs(ang[j] - ra); if (d > Math.PI) d = PI2 - d;
        if (d > TOL) continue;
        used[j] = 1; stack[top2++] = j;
        sx += Math.cos(ang[j]); sy += Math.sin(ang[j]); ra = Math.atan2(sy, sx);
      }
    }
    if (cnt < minLen) continue;
    // 덩어리에 곧은 선을 맞춘다 (세기를 무게로)
    let sw = 0, mx = 0, my = 0;
    for (let q = 0; q < cnt; q++) { const p = reg[q], m = mag[p]; sw += m; mx += m * (p % w); my += m * Math.floor(p / w); }
    mx /= sw; my /= sw;
    let cxx = 0, cyy = 0, cxy = 0;
    for (let q = 0; q < cnt; q++) { const p = reg[q], m = mag[p], dx = (p % w) - mx, dy = Math.floor(p / w) - my; cxx += m * dx * dx; cyy += m * dy * dy; cxy += m * dx * dy; }
    cxx /= sw; cyy /= sw; cxy /= sw;
    const th = 0.5 * Math.atan2(2 * cxy, cxx - cyy), ux = Math.cos(th), uy = Math.sin(th);
    const minor = (cxx + cyy) / 2 - Math.hypot((cxx - cyy) / 2, cxy);
    let t0 = Infinity, t1 = -Infinity;
    for (let q = 0; q < cnt; q++) { const p = reg[q], t = ((p % w) - mx) * ux + (Math.floor(p / w) - my) * uy; if (t < t0) t0 = t; if (t > t1) t1 = t; }
    const len = t1 - t0;
    if (len < minLen || minor > 2.2 || cnt > len * 6) continue; // 굵거나 휜 덩어리는 버린다
    out.push({ x1: mx + ux * t0, y1: my + uy * t0, x2: mx + ux * t1, y2: my + uy * t1, len });
  }
  return out;
}

// 선분을 카메라 기준 값으로 바꾼다. size: 긴 변의 길이(선분을 찾은 그림 기준)
function toLines(segs, w, h, fk = FK) {
  const f = fk * Math.max(w, h), cx = w / 2, cy = h / 2, L = [];
  for (const s of segs) {
    const ax = (s.x1 - cx) / f, ay = (s.y1 - cy) / f, bx = (s.x2 - cx) / f, by = (s.y2 - cy) / f;
    const n = norm([ay - by, bx - ax, ax * by - ay * bx]); // 두 끝점과 카메라를 지나는 면의 방향
    const dl = Math.hypot(bx - ax, by - ay) || 1;
    L.push({ n, mx: (ax + bx) / 2, my: (ay + by) / 2, ux: (bx - ax) / dl, uy: (by - ay) / dl, len: s.len / Math.max(w, h) });
  }
  return L;
}

// 카메라가 옆으로 기운 각도(roll)를 선들에서 찾는다. 단서는 둘이다.
//  V: 세로로 선 것(기둥·펜스·건물 모서리). 카메라를 숙이면 위나 아래의 한 점으로 모이므로, 숙인 각도를 바꿔 가며 가장 잘 모이는 경우로 센다.
//  H: 화면에서 서로 나란한 가로선 무리(베이스라인·서비스 라인·네트·펜스 가로대를 정면에서 본 것). 높이가 다른데도 기울기가 같으면 그 기울기가 곧 카메라 기울기다.
//     비스듬히 본 가로선은 높이에 따라 기울기가 달라지므로, 여러 높이에 걸쳐 같은 기울기일 때만 센다.
const TAU = Math.sin(1.5 / D), R0 = -15, RSTEP = 0.25, RN = 121, HTOL = 0.8, BANDS = 16;
function rollScores(L) {
  const V = new Float64Array(RN), H = new Float64Array(RN);
  // 세로선 후보만 따로 (화면 세로에서 35° 안)
  const vert = L.filter((l) => Math.abs(l.ux) < 0.574);
  for (let k = 0; k < RN; k++) {
    const r = R0 + k * RSTEP;
    let best = 0;
    for (let p = -24; p <= 24; p += 3) {
      const g = gravityOf(r, p);
      let s = 0;
      for (const l of vert) {
        const dx = g[0] - l.mx * g[2], dy = g[1] - l.my * g[2], dl = Math.hypot(dx, dy) || 1, e = Math.abs(l.ux * dy - l.uy * dx) / dl;
        if (e < TAU) s += l.len * (1 - (e / TAU) ** 2);
      }
      if (s > best) best = s;
    }
    V[k] = best;
  }
  const hor = [];
  for (const l of L) { let a = Math.atan2(l.uy, l.ux) * D; if (a > 90) a -= 180; else if (a <= -90) a += 180; if (Math.abs(a) < 25) hor.push({ a, y: l.my, len: l.len }); }
  const band = new Float64Array(BANDS);
  for (let k = 0; k < RN; k++) {
    const r = R0 + k * RSTEP;
    band.fill(0);
    let s = 0;
    for (const h of hor) {
      const e = Math.abs(h.a + r); // 아래 방향이 r만큼 돌면 가로선은 화면에서 −r만큼 기운다
      if (e >= HTOL) continue;
      const w = h.len * (1 - (e / HTOL) ** 2);
      s += w; band[Math.max(0, Math.min(BANDS - 1, Math.floor(((h.y + 0.7) / 1.4) * BANDS)))] += w;
    }
    let lo = -1, hi = -1, nb = 0;
    for (let b = 0; b < BANDS; b++) if (band[b] > s * 0.04) { if (lo < 0) lo = b; hi = b; nb++; }
    H[k] = nb >= 3 && hi - lo >= 3 ? s : 0;
  }
  return { V, H, hor };
}
// 가로선 무리를 비스듬히 보고 있는가: 그러면 높이에 따라 기울기가 차례로 달라진다(먼 한 점으로 모이므로).
// 그런 무리는 '나란한 선'이 아니어서 기울기 단서로 쓸 수 없다. 봉우리에 든 선들의 기울기가 높이를 따라 한쪽으로 0.6° 넘게 변하면 그렇게 본다.
function oblique(hor, roll) {
  let sw = 0, sy = 0, sa = 0, syy = 0, sya = 0, y0 = Infinity, y1 = -Infinity;
  for (const h of hor) {
    if (Math.abs(h.a + roll) > HTOL) continue;
    sw += h.len; sy += h.len * h.y; sa += h.len * h.a; syy += h.len * h.y * h.y; sya += h.len * h.y * h.a;
    if (h.y < y0) y0 = h.y; if (h.y > y1) y1 = h.y;
  }
  const varY = syy / sw - (sy / sw) ** 2;
  if (!(sw > 0) || varY < 1e-4) return false;
  const slope = (sya / sw - (sy / sw) * (sa / sw)) / varY; // 높이 1(초점 거리 단위)마다 기울기가 몇 도 달라지나
  return Math.abs(slope) * (y1 - y0) > 0.6;
}
export function searchRoll(L) {
  const { V, H, hor } = rollScores(L);
  let best = 0, kb = -1;
  const peak = () => { best = 0; kb = -1; for (let k = 0; k < RN; k++) if (V[k] + H[k] > best) { best = V[k] + H[k]; kb = k; } };
  peak();
  if (kb >= 0 && H[kb] > 0 && oblique(hor, R0 + kb * RSTEP)) { H.fill(0); peak(); }
  if (kb < 0) return { roll: 0, score: 0, conf: 0, V: 0, H: 0, n: L.length };
  // 얼마나 뚜렷한가: 2.5° 넘게 다른 답 가운데 가장 좋은 것과 견준다. 비슷하면 선들이 기울기를 가려 주지 못하는 것이다.
  let alt = 0;
  for (let k = 0; k < RN; k++) if (Math.abs(k - kb) * RSTEP >= 2.5 && V[k] + H[k] > alt) alt = V[k] + H[k];
  // 봉우리 둘레의 무게중심으로 0.25°보다 잘게 읽는다
  let sw = 0, sr = 0;
  for (let k = Math.max(0, kb - 3); k <= Math.min(RN - 1, kb + 3); k++) { const w = Math.max(0, V[k] + H[k] - best * 0.5); sw += w; sr += w * (R0 + k * RSTEP); }
  return { roll: sw > 0 ? sr / sw : R0 + kb * RSTEP, score: best, conf: 1 - alt / best, V: V[kb], H: H[kb], n: L.length };
}

// 장면 여러 장(각 {gray, w, h, box})에서 카메라가 옆으로 기운 각도를 잰다. box: 사람이 있는 자리 [x0, y0, x1, y1](0~1) — 팔다리를 기둥으로 잘못 보지 않게 그 안의 선은 뺀다.
// 삼각대에 고정한 촬영이면 장면마다 같은 답이 나와야 하므로, 장면별 답이 흩어지면 믿지 않는다.
export const MIN_CONF = 0.33, MIN_SUPPORT = 1.0, MAX_SPREAD = 1.0;
export function estimateTilt(frames, fk = FK) {
  const per = [], pool = [];
  for (const f of frames) {
    let segs = findSegments(f.gray, f.w, f.h);
    if (f.box) {
      const [x0, y0, x1, y1] = f.box, px = (x1 - x0) * 0.15, py = (y1 - y0) * 0.06;
      segs = segs.filter((s) => { const mx = (s.x1 + s.x2) / 2 / f.w, my = (s.y1 + s.y2) / 2 / f.h; return !(mx > x0 - px && mx < x1 + px && my > y0 - py && my < y1 + py); });
    }
    const L = toLines(segs, f.w, f.h, fk);
    pool.push(...L);
    if (L.length >= 3) per.push(searchRoll(L));
  }
  if (pool.length < 6 || per.length < 3) return { ok: false, why: 'few', n: pool.length, frames: per.length };
  const all = searchRoll(pool);
  // support: 장면 한 장에서 답을 뒷받침한 선 길이의 합 (화면 긴 변 = 1)
  const res = {
    roll: all.roll, conf: all.conf, support: all.score / frames.length, V: all.V / frames.length, H: all.H / frames.length, n: Math.round(pool.length / frames.length), frames: per.length,
    spread: median(per.filter((x) => x.score > 0).map((x) => Math.abs(x.roll - all.roll))),
  };
  // 가로선만으로 '많이 기울었다'고 나오면 믿지 않는다: 비스듬히 본 코트 선이 나란해 보여 속는 경우가 있었다. 세로선이 함께 받쳐 줄 때만 받아들인다.
  const lone = Math.abs(res.roll) >= 1.5 && res.V < 0.3;
  res.ok = res.conf >= MIN_CONF && res.support >= MIN_SUPPORT && res.spread <= MAX_SPREAD && !lone;
  res.why = res.ok ? '' : !lone && res.conf >= MIN_CONF && res.support >= MIN_SUPPORT ? 'moving' : 'weak';
  return res;
}

// 영상·카메라 화면 한 장을 밝기 그림으로 (긴 변 640)
let gcv = null, gctx = null;
export function grayOf(source, sw, sh, maxSide = 640) {
  const k = Math.min(1, maxSide / Math.max(sw, sh)), w = Math.max(8, Math.round(sw * k)), h = Math.max(8, Math.round(sh * k));
  if (!gcv) { gcv = document.createElement('canvas'); gctx = gcv.getContext('2d', { willReadFrequently: true }); }
  if (gcv.width !== w || gcv.height !== h) { gcv.width = w; gcv.height = h; }
  gctx.drawImage(source, 0, 0, w, h);
  const d = gctx.getImageData(0, 0, w, h).data, gray = new Float32Array(w * h);
  for (let i = 0, j = 0; j < gray.length; i += 4, j++) gray[j] = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
  return { gray, w, h };
}
