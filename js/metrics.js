// 관절 좌표 → 각도·속도 → 스윙 자동 구분 → 채점. 화면과 무관한 순수 계산.
import { STROKES, GOOD, colorOf, clamp } from './strokes.js';
import { STANDARDS, LEVELS, LADDER, passOf } from './standards.js';
import { findMistakes } from './mistakes.js';
import { advisable } from './theory.js';
import { judgeSwing } from './shotmodel.js';

const D = 180 / Math.PI;

export function newFrames() {
  return { t: [], lm: [], w: [] };
}

// 저장용으로 한 덩어리로 묶기 / 풀기
export function packFrames(fr) {
  const n = fr.t.length;
  const t = new Float64Array(fr.t);
  const lm = new Float32Array(n * 132).fill(NaN);
  const w = new Float32Array(n * 99).fill(NaN);
  for (let i = 0; i < n; i++) {
    if (fr.lm[i]) { lm.set(fr.lm[i], i * 132); w.set(fr.w[i], i * 99); }
  }
  return { n, t, lm, w };
}
export function unpackFrames(p) {
  const fr = newFrames();
  for (let i = 0; i < p.n; i++) {
    fr.t.push(p.t[i]);
    if (Number.isNaN(p.lm[i * 132])) { fr.lm.push(null); fr.w.push(null); }
    else { fr.lm.push(p.lm.slice(i * 132, i * 132 + 132)); fr.w.push(p.w.slice(i * 99, i * 99 + 99)); }
  }
  return fr;
}

const arr = (n) => new Float64Array(n).fill(NaN);

function fillGaps(a, maxGap) {
  const n = a.length;
  let last = -1;
  for (let i = 0; i < n; i++) {
    if (Number.isNaN(a[i])) continue;
    if (last >= 0 && i - last > 1 && i - last <= maxGap) {
      for (let k = last + 1; k < i; k++) a[k] = a[last] + ((a[i] - a[last]) * (k - last)) / (i - last);
    }
    last = i;
  }
  return a;
}

function smooth(a, sigma) {
  if (sigma < 0.3) return a;
  const n = a.length, r = Math.max(1, Math.ceil(sigma * 2.5)), out = arr(n);
  const k = [];
  for (let j = -r; j <= r; j++) k.push(Math.exp(-(j * j) / (2 * sigma * sigma)));
  for (let i = 0; i < n; i++) {
    if (Number.isNaN(a[i])) continue;
    let s = 0, ws = 0;
    for (let j = -r; j <= r; j++) {
      const v = a[i + j];
      if (v === undefined || Number.isNaN(v)) continue;
      s += v * k[j + r]; ws += k[j + r];
    }
    out[i] = s / ws;
  }
  return out;
}

// 실시간 촬영용: 장면 간격이 고르지 않아도(장면을 건너뛰어도) 같은 '시간 폭'으로 다듬는다. sig는 초.
function smoothT(a, t, sig) {
  const n = a.length, out = arr(n), r = sig * 3, k2 = 2 * sig * sig; // 30장 영상에서 장면 수 기준 평활과 같은 폭이 되게 3σ
  let lo = 0;
  for (let i = 0; i < n; i++) {
    if (Number.isNaN(a[i])) continue;
    while (t[i] - t[lo] > r) lo++;
    let s = 0, ws = 0;
    for (let j = lo; j < n && t[j] - t[i] <= r; j++) {
      const v = a[j];
      if (Number.isNaN(v)) continue;
      const d = t[j] - t[i], w = Math.exp(-(d * d) / k2);
      s += v * w; ws += w;
    }
    out[i] = s / ws;
  }
  return out;
}
// 장면이 듬성듬성하면 짧은 속도 봉우리가 깎여 낮게 재진다. 그 둘레의 장면 간격에 맞춰 되돌려 준다.
// 30장 검증 영상 24편(스윙 420개)에서 장면을 솎아 재 보니 최고 속도가 20장에서 5%, 15장에서 10%, 12장에서 13% 낮았고
// 낮아지는 정도가 장면 간격에 비례했다(비율 = 1 − 2.7 × (간격 − 1/30초)). 이 식으로 되돌리면 12~20장 모두 1% 안으로 맞는다(다른 24편으로 확인).
export const RT_GAIN = { c: 2.7, base: 1 / 30, max: 1 / 10 };
function rtGain(speed, t, ok) {
  // 간격은 '몸을 찾은 장면'끼리 잰다. 빠른 팔 동작에서 인식을 놓친 장면은 없는 장면과 같기 때문이다.
  const n = t.length, dt = arr(n), nxt = new Int32Array(n);
  for (let i = n - 1, nx = -1; i >= 0; i--) { nxt[i] = nx; if (ok[i]) nx = i; }
  for (let i = 0, pv = -1; i < n; i++) {
    if (pv >= 0 && nxt[i] >= 0) dt[i] = ok[i] ? (t[nxt[i]] - t[pv]) / 2 : t[nxt[i]] - t[pv];
    if (ok[i]) pv = i;
  }
  const d = smoothT(dt, t, 0.12);
  for (let i = 0; i < n; i++) {
    if (!(d[i] > RT_GAIN.base)) continue;
    speed[i] /= 1 - RT_GAIN.c * (Math.min(d[i], RT_GAIN.max) - RT_GAIN.base);
  }
  return speed;
}

function angle3(w, a, b, c) {
  const ax = w[a * 3] - w[b * 3], ay = w[a * 3 + 1] - w[b * 3 + 1], az = w[a * 3 + 2] - w[b * 3 + 2];
  const cx = w[c * 3] - w[b * 3], cy = w[c * 3 + 1] - w[b * 3 + 1], cz = w[c * 3 + 2] - w[b * 3 + 2];
  const d = (ax * cx + ay * cy + az * cz) / (Math.hypot(ax, ay, az) * Math.hypot(cx, cy, cz) + 1e-9);
  return Math.acos(clamp(d, -1, 1)) * D;
}

// 가장 오래 머무는 어깨 방향 = 준비 자세(네트를 보는 방향). 카메라가 정면이면 0°, 뒤에서 찍으면 ±180° 근처.
export function neutralOf(fr) {
  const bins = new Float64Array(72);
  for (const w of fr.w) if (w) { const a = Math.atan2(w[38] - w[35], w[33] - w[36]) * D; bins[Math.floor(((a + 180) % 360) / 5) % 72]++; }
  let bi = 0, bv = -1;
  for (let i = 0; i < 72; i++) { let v = 0; for (let j = -2; j <= 2; j++) v += bins[(i + j + 72) % 72]; if (v > bv) { bv = v; bi = i; } }
  return bi * 5 + 2.5 - 180;
}
const wrapDiff = (a) => ((((a + 180) % 360) + 360) % 360) - 180;

// 장면마다 쓸 기준 방향. 보는 시점에 상관없이 재려고, 카메라가 아니라 '그 사람이 준비 자세로 서 있던 방향'을 0°로 삼는다.
// 영상 전체에서 한 번 구하고, 스윙 앞뒤 몇 초의 준비 자세가 그와 크게 다르면(카메라가 바뀌었거나 자리를 옮겼으면) 그 구간 값을 쓴다.
export function neutralSeries(fr, win = 5) {
  const n = fr.t.length, out = new Float32Array(n);
  const g = neutralOf(fr);
  out.fill(g);
  if (n < 60 || fr.t[n - 1] - fr.t[0] < win * 2.5) return { global: g, series: out, shifted: 0 };
  let shifted = 0, i = 0;
  for (let c = fr.t[0] + 0.5; c < fr.t[n - 1] + 1; c += 1) {
    const a = Math.max(0, indexAt(fr.t, c - win)), b = indexAt(fr.t, c + win);
    let cnt = 0; for (let k = a; k <= b; k++) if (fr.w[k]) cnt++;
    let v = g;
    if (cnt >= 60) { const l = neutralOf({ w: fr.w.slice(a, b + 1) }); if (Math.abs(wrapDiff(l - g)) > 25) v = l; }
    for (; i < n && fr.t[i] < c + 0.5; i++) { out[i] = v; if (v !== g) shifted++; }
  }
  return { global: g, series: out, shifted: shifted / n };
}
// 기준 방향으로 본 촬영 위치
export function viewOf(neutral) {
  const a = Math.abs(neutral);
  return a <= 30 ? '정면' : a >= 150 ? '뒤' : a >= 60 && a <= 120 ? '옆' : a < 60 ? '비스듬한 앞' : '비스듬한 뒤';
}

export function indexAt(t, time) {
  let lo = 0, hi = t.length - 1;
  if (hi < 0) return -1;
  while (lo < hi) {
    const m = (lo + hi + 1) >> 1;
    if (t[m] <= time) lo = m; else hi = m - 1;
  }
  return lo;
}

function range(t, a, b) {
  const i0 = Math.max(0, indexAt(t, a)), i1 = Math.max(i0, indexAt(t, b));
  return [i0, i1];
}
function argBest(a, i0, i1, sign = 1) {
  let bi = -1, bv = -Infinity;
  for (let i = i0; i <= i1; i++) if (!Number.isNaN(a[i]) && a[i] * sign > bv) { bv = a[i] * sign; bi = i; }
  return bi;
}
function percentile(vals, p) {
  const v = Array.from(vals).filter(Number.isFinite).sort((x, y) => x - y);
  if (!v.length) return NaN;
  return v[Math.min(v.length - 1, Math.floor(p * v.length))];
}
const mean = (v) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : NaN);

function derivative(a, t) {
  const n = a.length, out = arr(n);
  for (let i = 1; i < n - 1; i++) {
    const dt = t[i + 1] - t[i - 1];
    if (dt > 0 && !Number.isNaN(a[i + 1]) && !Number.isNaN(a[i - 1])) out[i] = (a[i + 1] - a[i - 1]) / dt;
  }
  return out;
}

function pointSpeed(w3, t, fps, sm) {
  // w3: [x[],y[],z[]] 평활화된 위치 → 속력(m/s)
  const n = t.length, out = arr(n);
  for (let i = 1; i < n - 1; i++) {
    const dt = t[i + 1] - t[i - 1];
    if (!(dt > 0)) continue;
    const dx = w3[0][i + 1] - w3[0][i - 1], dy = w3[1][i + 1] - w3[1][i - 1], dz = w3[2][i + 1] - w3[2][i - 1];
    out[i] = Math.hypot(dx, dy, dz) / dt;
  }
  return sm ? sm(out, 0.04) : smooth(out, fps * 0.04);
}

function buildSeries(fr, hand, sign, neutral = 0, rt = false) {
  // neutral: 준비 자세가 카메라 정면에서 벗어난 각도. 빼 주면 비스듬히·뒤에서 찍은 영상도 같은 기준으로 잴 수 있다.
  const nAt = typeof neutral === 'number' ? () => neutral : (i) => neutral[i];
  const wrap = (a, i) => ((((a - nAt(i) + 180) % 360) + 360) % 360) - 180;
  const n = fr.t.length, t = fr.t;
  const dur = n > 1 ? t[n - 1] - t[0] : 0;
  const fps = dur > 0 ? (n - 1) / dur : 30;
  const R = hand === 'R';
  const dS = R ? 12 : 11, nS = R ? 11 : 12, dE = R ? 14 : 13, dW = R ? 16 : 15, dH = R ? 24 : 23, nH = R ? 23 : 24;
  const handSign = (R ? 1 : -1) * sign;

  const rotS = arr(n), rotH = arr(n), elbow = arr(n), knee = arr(n), tilt = arr(n), wristH = arr(n), vis = arr(n);
  // 항목별 '보임' 점수: 그 항목을 재는 데 쓰는 관절 중 가장 안 보이는 것 (몸에 가려지면 낮아진다)
  const vWrist = arr(n), vArm = arr(n), vTorso = arr(n), vLegs = arr(n);
  const wr = [arr(n), arr(n), arr(n)], el = [arr(n), arr(n), arr(n)];
  for (let i = 0; i < n; i++) {
    const w = fr.w[i], lm = fr.lm[i];
    if (!w) continue;
    // 정면을 볼 때 0°, 오른쪽 어깨가 카메라에서 멀어지면 +
    rotS[i] = wrap(Math.atan2(w[12 * 3 + 2] - w[11 * 3 + 2], w[11 * 3] - w[12 * 3]) * D, i);
    rotH[i] = wrap(Math.atan2(w[24 * 3 + 2] - w[23 * 3 + 2], w[23 * 3] - w[24 * 3]) * D, i);
    elbow[i] = angle3(w, dS, dE, dW);
    knee[i] = Math.min(angle3(w, 23, 25, 27), angle3(w, 24, 26, 28));
    // 치는 쪽 어깨가 반대쪽보다 얼마나 낮은가 (y는 아래로 +)
    tilt[i] = Math.atan2(w[dS * 3 + 1] - w[nS * 3 + 1], Math.hypot(w[dS * 3] - w[nS * 3], w[dS * 3 + 2] - w[nS * 3 + 2])) * D;
    wristH[i] = w[0 * 3 + 1] - w[dW * 3 + 1];
    for (let k = 0; k < 3; k++) { wr[k][i] = w[dW * 3 + k]; el[k][i] = w[dE * 3 + k]; }
    vis[i] = (lm[dS * 4 + 3] + lm[nS * 4 + 3] + lm[dH * 4 + 3] + lm[nH * 4 + 3] + lm[dE * 4 + 3] + lm[dW * 4 + 3]) / 6;
    vWrist[i] = lm[dW * 4 + 3]; vArm[i] = Math.min(lm[dS * 4 + 3], lm[dE * 4 + 3], lm[dW * 4 + 3]);
    vTorso[i] = Math.min(lm[11 * 4 + 3], lm[12 * 4 + 3], lm[23 * 4 + 3], lm[24 * 4 + 3]);
    vLegs[i] = Math.min(lm[25 * 4 + 3], lm[26 * 4 + 3], lm[27 * 4 + 3], lm[28 * 4 + 3]);
  }
  const gap = Math.max(2, Math.round(fps * 0.3));
  const sm = rt ? (a, sec) => smoothT(a, t, sec) : (a, sec) => smooth(a, fps * sec);
  const prep = (a, sec) => sm(fillGaps(a, gap), sec);
  const S = {
    n, t, fps, dur, hand, handSign, rt,
    turnS: prep(rotS, 0.05).map((v) => v * handSign),
    turnH: prep(rotH, 0.06).map((v) => v * handSign),
    elbow: prep(elbow, 0.03), knee: prep(knee, 0.04), tilt: prep(tilt, 0.05), wristH: prep(wristH, 0.03), vis,
    ids: { dS, nS, dE, dW, dH, nH },
    vWrist, vArm, vTorso, vLegs, nAt,
  };
  const wrS = wr.map((a) => prep(a, 0.05)), elS = el.map((a) => prep(a, 0.05));
  S.speed = pointSpeed(wrS, t, fps, rt && sm);
  S.elbowSpeed = pointSpeed(elS, t, fps, rt && sm);
  if (rt) { const ok = fr.w.map((w) => !!w); rtGain(S.speed, t, ok); rtGain(S.elbowSpeed, t, ok); }
  S.omegaS = sm(derivative(S.turnS, t), 0.03);
  S.omegaH = sm(derivative(S.turnH, t), 0.03);
  return S;
}

// 이 스윙이 포핸드인가 백핸드인가. S는 포핸드 기준으로 만든 시계열이어야 한다.
// 두 가지 단서를 합친다: ① 임팩트 전 몸이 어느 쪽으로 더 감겼나 ② 임팩트 직전 어깨가 어느 쪽으로 도는가(카메라 방향과 무관)
function classifyGround(fr, S, iI) {
  const { t } = S, tI = t[iI], { dS, nS, dW } = S.ids;
  const cl = (v) => Math.max(-1, Math.min(1, v));
  const [a0, a1] = range(t, tI - 1.2, tI - 0.08);
  let pos = -Infinity, neg = -Infinity;
  for (let i = a0; i <= a1; i++) { const v = S.turnS[i]; if (Number.isNaN(v)) continue; if (v > pos) pos = v; if (-v > neg) neg = -v; }
  const [b0, b1] = range(t, tI - 0.2, tI);
  let om = 0, oc = 0;
  for (let i = b0; i <= b1; i++) if (!Number.isNaN(S.omegaS[i])) { om += S.omegaS[i]; oc++; }
  om = oc ? om / oc : 0;
  const [c0, c1] = range(t, tI - 0.55, tI - 0.2);
  let side = 0, sc = 0;
  for (let i = c0; i <= c1; i++) {
    const w = fr.w[i];
    if (!w) continue;
    const ax = w[dS * 3] - w[nS * 3], az = w[dS * 3 + 2] - w[nS * 3 + 2], al = Math.hypot(ax, az) || 1;
    const mx = (w[dS * 3] + w[nS * 3]) / 2, mz = (w[dS * 3 + 2] + w[nS * 3 + 2]) / 2;
    side += ((w[dW * 3] - mx) * ax + (w[dW * 3 + 2] - mz) * az) / al; sc++;
  }
  side = sc ? side / sc : 0;
  const v1 = Number.isFinite(pos) ? cl((pos - neg) / 40) : 0, v2 = cl(-om / 200), v3 = cl((side - 0.05) / 0.15);
  // ③은 뒤에서 찍은 영상에서 백핸드도 포핸드 쪽으로 나와(선수 영상 백핸드 36개 중 34개) 판정에는 쓰지 않고 기록만 한다
  const vote = v1 + v2;
  return { stroke: vote >= 0 ? 'forehand' : 'backhand', vote, cues: [v1, v2, v3], sure: Math.abs(vote) >= 1 };
}

const REL_K = 0.45; // 둘레 12초 안 최고 속도(상위 0.5%)의 이 비율보다 느리면 스윙 후보에서 뺀다. 0.55였을 때는 포핸드보다 느리게 치는 백핸드가 문턱에 걸려 들락날락했다
const UNCOIL_MIN = 30; // 임팩트 앞뒤 0.3초 사이에 어깨가 이만큼(°)은 앞으로 돌아와야 스윙으로 센다
const SWING_NEAR = 0.4, SWING_GAP = 1.0; // 스윙 후보를 잡는 간격(초)과, 스윙으로 세는 것들 사이의 최소 간격(초)
const GROW_MAX = 0.7, GROW_DT = 0.8; // 스윙 앞뒤 0.8초 사이에 화면 속 몸통 길이가 이 비율(자연로그, 0.7 ≈ 2배) 넘게 달라지면 카메라로 걸어오거나 멀어지는 중이다
const END_GUARD = 2.5; // 앱으로 찍은 기록은 끝내기를 누르러 걸어오는 마지막 몇 초를 스윙으로 세지 않는다
const SERVE_REACH = 0.2, SERVE_GAP = 2.5; // 서브: 임팩트 때 치는 손목이 어깨선보다 몸통 길이의 0.2배 넘게 위에 있어야 하고, 2.5초 안에는 한 번만 센다
const MOVE_MIN_SPEED = 2.0, MOVE_MIN_ARC = 0.6; // 스윙으로 세는 최소 손목 속도(m/s)와 이동 길이(m). 근거는 analyze 안 주석
function findPeaks(v, t, minH, minGap, tailGuard) {
  const n = v.length, cand = [];
  const tEnd = t[n - 1] - tailGuard;
  for (let i = 1; i < n - 1; i++) {
    if (Number.isNaN(v[i]) || t[i] > tEnd) continue;
    if (v[i] >= minH && v[i] >= (v[i - 1] || 0) && v[i] > (v[i + 1] || 0)) cand.push(i);
  }
  cand.sort((a, b) => v[b] - v[a]);
  const keep = [];
  for (const i of cand) if (keep.every((k) => Math.abs(t[k] - t[i]) >= minGap)) keep.push(i);
  return keep.sort((a, b) => a - b);
}

function dist(w, a, b) {
  return Math.hypot(w[a * 3] - w[b * 3], w[a * 3 + 1] - w[b * 3 + 1], w[a * 3 + 2] - w[b * 3 + 2]);
}

// 서브의 토스·타점 값(조언용, 채점에는 넣지 않는다). 높이는 화면에서 잰 몸통 길이(어깨선~골반선)의 몇 배인지로 잰다.
//  tossH: 임팩트 1.6~0.15초 전에 토스한 손이 어깨선 위로 가장 높이 올라간 높이 · tossHold: 임팩트 0.3초 전에도 그 손이 어깨선 위에 남아 있는 높이
//  overHead: 임팩트 때 치는 손목이 머리(코)보다 얼마나 위에 있나. 근거: research/level/l51~l53
function serveExtra(fr, tI, dW) {
  const t = fr.t, n = t.length, to = dW === 16 ? 15 : 16, y = (a, k) => a[k * 4 + 1], shY = (a) => (y(a, 11) + y(a, 12)) / 2;
  const rng = (a, b) => { const o = []; for (let i = Math.max(0, indexAt(t, a)); i < n && t[i] <= b; i++) if (t[i] >= a && fr.lm[i]) o.push(i); return o; };
  const T = percentile(rng(tI - 2, tI + 0.3).map((i) => (y(fr.lm[i], 23) + y(fr.lm[i], 24)) / 2 - shY(fr.lm[i])), 0.75);
  if (!(T > 0.01)) return { tossH: NaN, tossHold: NaN, overHead: NaN };
  const mx = (I, f) => (I.length ? Math.max(...I.map(f)) : NaN), hold = rng(tI - 0.36, tI - 0.24).map((i) => (shY(fr.lm[i]) - y(fr.lm[i], to)) / T);
  return { tossH: mx(rng(tI - 1.6, tI - 0.15), (i) => (shY(fr.lm[i]) - y(fr.lm[i], to)) / T), tossHold: hold.length ? percentile(hold, 0.5) : NaN, overHead: mx(rng(tI - 0.08, tI + 0.08), (i) => (y(fr.lm[i], 0) - y(fr.lm[i], dW)) / T) };
}

function measureSwing(fr, S, cfg, iI) {
  const { t } = S, tI = t[iI], { dS, nS, dW, nH } = S.ids;
  const s = { iI, tI, peakSpeed: S.speed[iI] };
  // 실시간 촬영은 장면이 듬성듬성해(50~70ms) 임팩트 시각을 장면 사이까지 좁힌다: 속도 봉우리와 양옆 두 점을 지나는 포물선의 꼭짓점.
  // 장면을 솎은 시험에서 30장 기준과의 차이가 ±25ms에서 ±17ms로 줄었다. 30장 파일에서는 실제 타구음과 견줘 나아지지 않아 쓰지 않는다.
  s.tHit = tI;
  if (S.rt && iI > 0 && iI < S.n - 1) {
    const x0 = t[iI - 1] - tI, x2 = t[iI + 1] - tI, y0 = S.speed[iI - 1], y1 = S.speed[iI], y2 = S.speed[iI + 1];
    if (x0 < 0 && x2 > 0 && Number.isFinite(y0) && Number.isFinite(y2)) {
      const a = ((y2 - y1) / x2 - (y0 - y1) / x0) / (x2 - x0), b = (y2 - y1) / x2 - a * x2;
      if (a < 0) s.tHit = tI + clamp(-b / (2 * a), x0, x2);
    }
  }
  const [a0, a1] = range(t, tI - 1.2, tI - 0.08);
  let iT;
  if (cfg.key === 'serve') {
    iT = argBest(S.tilt, a0, a1);
    if (iT < 0) iT = a0;
    s.tiltMax = S.tilt[iT];
    const ik = argBest(S.knee, a0, a1, -1);
    s.kneeMin = ik >= 0 ? S.knee[ik] : NaN;
    const [e0, e1] = range(t, tI - 0.07, tI + 0.07);
    const ie = argBest(S.elbow, e0, e1);
    s.elbowImpact = ie >= 0 ? S.elbow[ie] : NaN;
    s.contactH = S.wristH[iI];
    Object.assign(s, serveExtra(fr, tI, dW));
  } else {
    iT = argBest(S.turnS, a0, a1);
    if (iT < 0) iT = a0;
    s.take = S.turnS[iT];
    s.twist = wrapDiff(S.turnS[iT] - S.turnH[iT]);
    s.elbowImpact = S.elbow[iI];
  }
  s.iT = iT; s.tTake = t[iT];
  // 임팩트를 지나며 몸이 풀리는가: 0.3초 전보다 0.3초 뒤에 어깨가 얼마나 앞으로 돌아와 있나(+가 풀림). 라켓을 뒤로 빼는 중이면 음수다.
  if (cfg.key !== 'serve') { const ia = Math.max(0, indexAt(t, tI - 0.3)), ib = Math.min(S.n - 1, indexAt(t, tI + 0.3)); s.uncoil = S.turnS[ia] - S.turnS[ib]; }
  // 항목별로 그 순간 관절이 보였는가 (0~1, 구간 중앙값). 0.5 미만이면 그 항목은 채점하지 않는다.
  const visOf = (arr, ta, tb) => { const [v0, v1] = range(t, ta, tb); const v = []; for (let i = v0; i <= v1; i++) if (Number.isFinite(arr[i])) v.push(arr[i]); return v.length ? percentile(v, 0.5) : 0; };
  s.vis = cfg.key === 'serve'
    ? { tilt: visOf(S.vTorso, s.tTake - 0.07, s.tTake + 0.07), knee: visOf(S.vLegs, tI - 0.8, tI - 0.1), elbow: visOf(S.vArm, tI - 0.05, tI + 0.05), speed: visOf(S.vWrist, tI - 0.08, tI + 0.08) }
    : { turn: visOf(S.vTorso, s.tTake - 0.07, s.tTake + 0.07), elbow: visOf(S.vArm, tI - 0.05, tI + 0.05), speed: visOf(S.vWrist, tI - 0.08, tI + 0.08) };
  s.vis.power = s.vis.speed;
  if (cfg.key !== 'serve') {
    s.vis.twist = s.vis.turn;
    // 풋워크·준비 측정 (채점에는 넣지 않는다)
    const w = fr.w[iI];
    if (w) {
      const [k0, k1] = range(t, tI - 0.6, tI);
      const ik = argBest(S.knee, k0, k1, -1);
      let i80 = iT;
      const [l0] = range(t, tI - 2.5, tI);
      for (let i = iT; i >= l0; i--) { if (!(S.turnS[i] >= s.take * 0.8)) break; i80 = i; }
      // 발 선이 준비 자세 방향에서 돈 각도: 0° = 두 발이 옆으로 나란히(오픈), 90° = 앞뒤로(클로즈)
      const raw = Math.atan2(w[28 * 3 + 2] - w[27 * 3 + 2], w[27 * 3] - w[28 * 3]) * D;
      let st = Math.abs(((((raw - S.nAt(iI) + 180) % 360) + 360) % 360) - 180);
      if (st > 90) st = 180 - st;
      s.foot = { width: dist(w, 27, 28) / (dist(w, 11, 12) || NaN), knee: ik >= 0 ? S.knee[ik] : NaN, lead: tI - t[i80], stance: st, vis: visOf(S.vLegs, tI - 0.1, tI + 0.1) };
    }
  }
  // 준비가 끝나는 때: 테이크백 정점 이전에 손이 움직이기 시작한 순간
  const [p0] = range(t, tI - 1.8, tI);
  let iP = iT;
  for (let i = iT; i >= p0; i--) { iP = i; if (!(S.speed[i] > 0.9)) break; }
  s.tPrep = Math.min(t[iP], s.tTake);

  // 피니시 판정
  const [f0, f1] = range(t, tI + 0.06, tI + 0.9);
  let fin = 0;
  for (let i = f0; i <= f1; i++) {
    const w = fr.w[i];
    if (!w) continue;
    const sw = dist(w, dS, nS);
    let v = 0;
    if (cfg.key === 'forehand') {
      const up = w[nS * 3 + 1] - w[dW * 3 + 1]; // 손이 반대쪽 어깨보다 얼마나 위인가
      const near = dist(w, dW, nS);
      if (up > -0.06 && near < sw * 1.15) v = 1;
      else if (up > -0.2 && near < sw * 1.6) v = 0.5;
    } else if (cfg.key === 'backhand') {
      const up = w[dS * 3 + 1] - w[dW * 3 + 1];
      if (up > -0.03) v = 1; else if (up > -0.2) v = 0.5;
    } else {
      const near = dist(w, dW, nH);
      const low = w[dW * 3 + 1] - w[dS * 3 + 1]; // 손이 어깨 아래로 내려왔는가
      if (near < 0.4 && low > 0.25) v = 1; else if (low > 0.2) v = 0.5;
    }
    if (v > fin) fin = v;
  }
  s.finish = fin;
  // 피니시까지 갔으면 본 것이고, 못 간 것으로 나왔을 때만 손이 가려져 있었는지 따진다
  s.vis.finish = fin >= 1 ? 1 : visOf(S.vWrist, tI + 0.06, tI + 0.6);
  s.tScore = Math.min(tI + 0.55, t[S.n - 1]);

  // 힘 전달 순서: 임팩트 전 각 부위 속도가 최고가 되는 시각 (임팩트 기준 ms, 음수 = 먼저)
  const [k0, k1] = range(t, tI - 0.6, tI + 0.06);
  const ms = (i) => (i >= 0 ? Math.round((t[i] - tI) * 1000) : NaN);
  s.chain = [
    { key: 'hip', label: '골반', ms: ms(argBest(S.omegaH, k0, k1, -1)) },
    { key: 'shoulder', label: '어깨', ms: ms(argBest(S.omegaS, k0, k1, -1)) },
    { key: 'elbow', label: '팔꿈치', ms: ms(argBest(S.elbowSpeed, k0, k1)) },
    { key: 'wrist', label: '손목', ms: 0 },
  ];
  let ordered = true;
  for (let i = 1; i < s.chain.length; i++) if (!(s.chain[i].ms >= s.chain[i - 1].ms - 40)) ordered = false;
  s.chainOk = ordered;

  // 신뢰도: 이 스윙 구간에서 관절이 얼마나 또렷하게 잡혔나
  const [c0, c1] = range(t, tI - 1.0, tI + 0.6);
  let vs = 0, cnt = 0;
  for (let i = c0; i <= c1; i++) { cnt++; if (!Number.isNaN(S.vis[i])) vs += S.vis[i]; }
  s.conf = cnt ? vs / cnt : 0;
  return s;
}

function quality(fr, S, extra) {
  const n = S.n;
  let det = 0, crop = 0;
  const heights = [], visAll = [];
  for (let i = 0; i < n; i++) {
    const lm = fr.lm[i];
    if (!lm) continue;
    det++;
    visAll.push(S.vis[i]);
    const top = lm[0 * 4 + 1], bot = Math.max(lm[27 * 4 + 1], lm[28 * 4 + 1]);
    heights.push(bot - top);
    if (top < 0.02 || bot > 0.985) crop++;
  }
  const detectRate = n ? det / n : 0;
  const vis = mean(visAll);
  const body = percentile(heights, 0.5);
  const cropRate = det ? crop / det : 0;
  const items = [];
  const add = (ok, title, detail) => items.push({ ok, title, detail });
  add(detectRate >= 0.9 ? 'good' : detectRate >= 0.7 ? 'warn' : 'bad', '사람 인식',
    `전체 장면의 ${Math.round(detectRate * 100)}%에서 몸을 찾았습니다.` + (detectRate < 0.9 ? ' 배경이 복잡하거나 다른 사람이 함께 찍혔는지 확인하세요.' : ''));
  add(vis >= 0.8 ? 'good' : vis >= 0.6 ? 'warn' : 'bad', '관절 또렷함',
    `어깨·골반·팔 관절 신뢰도 ${Math.round((vis || 0) * 100)}%.` + (vis < 0.8 ? ' 팔이 몸에 가려지거나 옷과 배경 색이 비슷하면 낮아집니다.' : ''));
  add(body >= 0.4 && body <= 0.92 ? 'good' : body >= 0.28 ? 'warn' : 'bad', '몸 크기',
    !Number.isFinite(body) ? '몸 크기를 잴 수 없습니다.'
      : body < 0.4 ? `몸이 화면 높이의 ${Math.round(body * 100)}%로 작습니다. 2~4m 거리에서 전신이 꽉 차게 찍으세요.`
      : `몸이 화면 높이의 ${Math.round(body * 100)}%를 차지합니다.`);
  add(cropRate <= 0.1 ? 'good' : cropRate <= 0.35 ? 'warn' : 'bad', '전신이 화면 안에',
    cropRate <= 0.1 ? '머리부터 발까지 화면 안에 들어왔습니다.' : `장면의 ${Math.round(cropRate * 100)}%에서 머리나 발이 잘렸습니다. 한 걸음 뒤에서 찍으세요.`);
  if (S.neutralAuto) {
    const v = viewOf(S.neutral);
    add(v === '정면' || v === '뒤' ? 'good' : 'warn', '촬영 방향',
      `${v}에서 찍은 영상으로 보고, 준비 자세로 서 있던 방향을 기준(0°)으로 회전을 쟀습니다.`
      + (v === '옆' || v.startsWith('비스듬') ? ' 깊이 방향 오차가 커지는 각도라 어깨·골반 회전 값이 ±15° 안팎 흔들릴 수 있습니다.' : '')
      + (S.neutralShifted > 0.05 ? ` 영상의 ${Math.round(S.neutralShifted * 100)}%는 서 있는 방향이 달라져 그 구간 기준을 따로 잡았습니다.` : ''));
  }
  // 카메라 수평: 기울기 센서나 화면 속 직선으로 잰 기울기만큼 좌표를 바로 세웠는가 (level.js)
  const lv = fr.level;
  if (lv) {
    const d1 = (v) => (Math.round(Math.abs(v) * 10) / 10).toFixed(1).replace(/\.0$/, '');
    if (lv.applied) {
      const how = lv.src === 'sensor' ? '휴대폰 기울기 센서' : '화면 속 곧은 선(펜스·기둥·코트 선)으';
      const amt = `옆으로 ${d1(lv.roll)}°`, small = Math.abs(lv.roll) < 1;
      const chk = lv.check ? (lv.check.ok ? ` 화면 속 곧은 선으로 다시 재도 옆으로 ${d1(lv.check.roll)}°로 맞습니다.` : ` 다만 화면 속 곧은 선으로 재면 옆으로 ${d1(lv.check.roll)}°여서 센서 값과 다릅니다.`) : '';
      add(lv.check && !lv.check.ok ? 'warn' : 'good', '카메라 수평',
        `${how}로 재 보니 카메라가 ${small ? `거의 수평입니다(${amt}).` : `${amt} 기울어 있어 그만큼 바로 세워 계산했습니다.`}${chk}`);
    } else {
      add('warn', '카메라 수평', (lv.why === 'moving' ? '카메라가 움직여' : '기준으로 삼을 곧은 선이 부족해')
        + ' 수평을 확인하지 못했습니다. 휴대폰을 똑바로 세워 고정하면 어깨 기울기 값이 정확해집니다.');
    }
  }
  add(S.fps >= 24 ? 'good' : S.fps >= 15 ? 'warn' : 'bad', '초당 장면 수',
    `분석 ${S.fps.toFixed(0)}장/초.` + (S.fps < 24 ? ' 빠른 스윙은 손목 속도가 낮게 나올 수 있습니다.' : ''));
  if (extra && Number.isFinite(extra.brightness)) {
    const b = extra.brightness;
    add(b >= 60 && b <= 215 ? 'good' : b >= 40 ? 'warn' : 'bad', '밝기',
      b < 60 ? '화면이 어둡습니다. 밝은 곳에서 찍으면 관절이 더 정확히 잡힙니다.' : b > 215 ? '화면이 너무 밝습니다(역광·강한 햇빛).' : '밝기가 적당합니다.');
  }
  const pts = { good: 1, warn: 0.6, bad: 0.2 };
  const conf = items.length ? mean(items.map((i) => pts[i.ok])) * clamp(detectRate + 0.1, 0, 1) : 0;
  return { items, conf, detectRate, vis, body, view: S.neutralAuto ? viewOf(S.neutral) : null };
}

// 단계 판정에 쓰는 점수: 믿을 만한 스윙 점수들의 가운데 값. 평균은 헛스윙·잡음 한두 개에 크게 끌려 내려가서 쓰지 않는다.
export function ladderStat(an) {
  if (!an || an.swings.length < 3) return NaN;
  const good = an.swings.filter((s) => !s.lowConf), v = (good.length >= 3 ? good : an.swings).map((s) => s.score);
  return percentile(v, 0.5);
}
// 전신이 화면 안에 있는가: 코가 위쪽 끝에 닿지 않고, 두 발목이 아래쪽 끝 안에서 또렷이 보이고, 어깨·엉덩이가 좌우로 잘리지 않음
export function fullBody(lm) {
  if (!lm) return false;
  const x = (k) => lm[k * 4], y = (k) => lm[k * 4 + 1], v = (k) => lm[k * 4 + 3];
  if (y(0) < 0.02 || y(27) > 0.985 || y(28) > 0.985 || v(27) < 0.5 || v(28) < 0.5) return false;
  return [11, 12, 23, 24].every((k) => x(k) > 0.01 && x(k) < 0.99);
}
// 전신이 0.6초 이어서 보이면 '자리를 잡았다'고 본다(0.2초 안쪽의 끊김은 봐준다). st = { run, last, at }를 장면마다 갱신하고 정해진 시각을 돌려준다.
export function bodyStep(st, t, lm) {
  if (st.at !== null && st.at !== undefined) return st.at;
  if (fullBody(lm)) { if (st.run === undefined || st.run === null) st.run = t; st.last = t; if (t - st.run >= 0.6) st.at = st.run; }
  else if (st.last === undefined || t - st.last > 0.2) st.run = null;
  return st.at ?? null;
}
export function bodyStart(fr) {
  const st = { run: null, last: undefined, at: null };
  let i = 0;
  for (; i < fr.t.length; i++) if (bodyStep(st, fr.t[i], fr.lm[i]) !== null) break;
  if (st.at === null) return null;
  // 불러온 영상: 자리를 잡은 뒤에도 전신이 계속(80% 이상) 보일 때만 '걸어 들어온 영상'으로 본다.
  // 발이 잘린 채 찍다가 잠깐 전신이 나오는 영상에 이 규칙을 쓰면 진짜 스윙이 빠진다(공개 영상 142편에서 53개, 점수 중앙 76점).
  let full = 0, n = 0;
  for (; i < fr.t.length; i++) if (fr.lm[i]) { n++; if (fullBody(fr.lm[i])) full++; }
  return n && full / n >= 0.8 ? st.at : null;
}
export function analyze(fr, opts = {}) {
  // 단계 자동: 평균 PASS점을 넘긴 단계의 바로 윗 단계(= 아직 못 넘은 가장 낮은 단계) 기준으로 채점한다.
  // rungHint(지난번 단계)부터 위아래로 찾아 계산 횟수를 줄인다.
  if (opts.level === 'auto') {
    const at = (i) => analyze(fr, { ...opts, level: LADDER[i] });
    const ok = (a) => ladderStat(a) >= (opts.pass ?? passOf(opts.stroke)); // opts.pass: 검증 도구가 통과선을 바꿔 가며 잴 때만 쓴다
    let i = Math.max(0, Math.min(LADDER.length - 1, opts.rungHint ?? 0)), an = at(i);
    if (ok(an)) while (i < LADDER.length - 1) { i++; an = at(i); if (!ok(an)) break; }
    else while (i > 0) { const lower = at(i - 1); if (ok(lower)) break; i--; an = lower; }
    an.ladder = { auto: true, idx: i, rung: LADDER[i], below: i > 0 ? LADDER[i - 1] : null, stat: ladderStat(an), cleared: ok(an) };
    return an;
  }
  const cfg = STROKES[opts.stroke || 'forehand'];
  const hand = opts.hand || 'R';
  // 'auto': 어느 쪽에서 찍었든 준비 자세로 서 있던 방향을 0°로 삼는다 (정면·옆·뒤·비스듬히 모두)
  let neutral = opts.neutral || 0, shifted = 0;
  const auto = neutral === 'auto';
  if (auto) {
    if (fr.t.length < 30) neutral = 0;
    else { const ns = neutralSeries(fr); neutral = ns.global; shifted = ns.shifted; var nSeries = ns.series; }
  }
  const rt = !!(opts.causal || opts.live);
  const S = buildSeries(fr, hand, cfg.sign, nSeries || neutral, rt);
  S.neutral = neutral; S.neutralShifted = shifted; S.neutralAuto = auto;
  const level = LEVELS[opts.level] ? opts.level : 'adv';
  const mixed = !!cfg.mixed;
  const std = STANDARDS[mixed ? 'forehand' : cfg.key][level];
  // 섞인 영상에서는 백핸드용 시계열(회전 부호가 반대)을 하나 더 만든다
  const SB = mixed ? buildSeries(fr, hand, -1, nSeries || neutral, rt) : null;
  const out = { cfg, hand, S, level, std, swings: [], summary: null, quality: null };
  if (S.n < 8) { out.quality = quality(fr, S, opts); return out; }

  // 스윙 후보는 낮은 선으로 넉넉히 잡은 뒤, 각 후보를 앞뒤 12초 안에서 가장 빠른 움직임의 45%와 견준다.
  // 영상 전체에서 가장 빠른 스윙과 견주면, 긴 연습에서 나중에 세게 치기 시작할 때 앞쪽의 가벼운 스윙이 통째로 빠진다.
  const top = percentile(S.speed, 0.995);
  // 후보는 0.4초 간격으로 넉넉히 잡고, 1초 안에 겹치는 것은 아래의 검사를 모두 통과한 것들 가운데서 가장 빠른 하나만 남긴다.
  // 예전에는 여기서 바로 1초 안의 가장 빠른 봉우리만 남겼는데, 느린 스윙은 라켓을 뒤로 빼는 움직임이 앞으로 치는 움직임보다 조금 빠르게 재질 때가 있어
  // 뒤로 빼는 쪽이 후보가 되었다가 '몸통 회전 없음'으로 버려지고 진짜 스윙은 통째로 빠졌다(같은 영상을 조건만 바꿔 다시 재면 세는 수가 13~22개로 달라짐).
  const cand = findPeaks(S.speed, S.t, Math.max(1.3, top * 0.3), opts.near ?? SWING_NEAR, opts.live ? 0.7 : 0.15);
  const relK = opts.relK ?? REL_K;
  const peaks = cand.filter((i) => {
    const [w0, w1] = range(S.t, S.t[i] - 12, S.t[i] + 12);
    return S.speed[i] >= Math.max(1.3, percentile(S.speed.subarray ? S.speed.subarray(w0, w1 + 1) : S.speed.slice(w0, w1 + 1), 0.995) * relK);
  });
  // 영상이 편집으로 이어 붙은 자리에서는 사람 위치가 한 장면 만에 크게 튀어 가짜 속도 최고점이 생긴다. 그런 최고점은 스윙으로 세지 않는다.
  const cuts = [];
  for (let i = 1; i < S.n; i++) {
    const a = fr.lm[i - 1], b = fr.lm[i], dt = S.t[i] - S.t[i - 1];
    if (!a || !b || !(dt > 0) || dt > 0.2) continue;
    const d = Math.hypot((b[92] + b[96] - a[92] - a[96]) / 2, (b[93] + b[97] - a[93] - a[97]) / 2);
    if (d / dt > 1.8) cuts.push(S.t[i]); // 엉덩이 중심이 1초에 화면 폭의 1.8배 속도로 움직임 = 사람이 낼 수 없는 속도
  }
  // 겹쳐 넘어가는 편집(크로스페이드)에서는 사람 인식이 잠깐 끊긴다. 0.15초 넘게 끊긴 자리도 같은 취급을 한다.
  let last = -1;
  for (let i = 0; i < S.n; i++) {
    if (!fr.lm[i]) continue;
    if (last >= 0 && S.t[i] - S.t[last] >= (rt ? 0.3 : 0.15)) cuts.push((S.t[i] + S.t[last]) / 2);
    last = i;
  }
  out.cuts = cuts;
  // 인식이 깜빡거리는 자리(앞뒤 0.35초 안에 장면의 15% 이상, 3장 이상을 놓침)도 믿지 않는다
  const flicker = (i) => {
    const [a0, a1] = range(S.t, S.t[i] - 0.35, S.t[i] + 0.35);
    let miss = 0; for (let k = a0; k <= a1; k++) if (!fr.lm[k]) miss++;
    // 실시간 촬영에는 편집 자리가 없고, 빠른 팔 동작에서 인식을 놓치는 일이 흔하다(가벼운 모델로 15% 안팎). 절반 가까이 놓쳤을 때만 버린다.
    return miss >= 3 && miss / (a1 - a0 + 1) >= (rt ? 0.4 : 0.15);
  };
  const cutFree = peaks.filter((i) => !cuts.some((c) => Math.abs(c - S.t[i]) < 0.35) && !flicker(i));
  out.dropped = peaks.length - cutFree.length;
  // 걸어가기·몸 돌리기·공 줍기 같은 움직임은 스윙으로 세지 않는다. 손목이 임팩트 둘레 0.5초 동안 몸 기준으로 간 길이(arc)와
  // 절대 속도로 가른다. 공개 영상 142편의 속도 봉우리 5,031개에서, 둘레 스윙보다 훨씬 느려 버려진 움직임 1,326개는
  // arc 중앙 0.51m(98%가 0.84m 아래)·속도 중앙 1.6m/s였고, 스윙으로 센 2,509개는 arc 중앙 1.23m·속도 중앙 4.0m/s였다.
  // 이 선(2.0m/s, 0.6m)은 느린 움직임의 89%를 거르고 스윙의 5%를 잃는데, 잃는 쪽은 점수 중앙이 32점(전체 81점)인 시범·느린 화면이다.
  // 느린 화면 영상은 속도가 통째로 낮게 나오므로 적용하지 않는다(제 속도 영상은 가장 빠른 스윙이 3.1m/s 아래로 간 적이 없다).
  const arcOf = (i) => {
    const [a0, a1] = range(S.t, S.t[i] - 0.25, S.t[i] + 0.25);
    let a = 0; for (let k = a0; k < a1; k++) if (Number.isFinite(S.speed[k])) a += S.speed[k] * (S.t[k + 1] - S.t[k]);
    return a;
  };
  const fullSpeed = opts.live || opts.causal || Math.max(...cutFree.map((i) => S.speed[i]), 0) >= 3.1;
  const realPeaks = fullSpeed && opts.gate !== false ? cutFree.filter((i) => S.speed[i] >= MOVE_MIN_SPEED && arcOf(i) >= MOVE_MIN_ARC) : cutFree;
  out.notSwing = cutFree.length - realPeaks.length;
  // 전신이 화면에 들어오기 전(카메라를 켜고 자리로 걸어가는 동안)의 움직임은 스윙으로 세지 않는다.
  // 실시간 촬영은 그 시각을 촬영 중에 정해 넘겨주고(fr.startAt), 불러온 영상은 여기서 찾는다.
  // 끝까지 전신이 안 들어오는 영상(발이 잘린 영상 등)은 불러온 영상에 한해 예전처럼 처음부터 센다.
  const startAt = opts.startAt ?? fr.startAt ?? bodyStart(fr);
  out.startAt = startAt;
  const counted = startAt === null ? realPeaks : realPeaks.filter((i) => S.t[i] >= startAt);
  out.early = realPeaks.length - counted.length;
  let swings = counted.map((i) => {
    if (!mixed) return measureSwing(fr, S, cfg, i);
    const c = classifyGround(fr, S, i), bh = c.stroke === 'backhand';
    const s = measureSwing(fr, bh ? SB : S, STROKES[c.stroke], i);
    s.stroke = c.stroke; s.strokeSure = c.sure; s.cues = c.cues;
    return s;
  });
  // 그라운드 스트로크는 몸통 회전이 거의 없는 손짓을 스윙으로 세지 않는다
  if (cfg.key !== 'serve') swings = swings.filter((s) => s.take > 12);
  // 몸이 풀리지 않는 봉우리는 스윙이 아니다(라켓을 뒤로 빼는 움직임, 서서 팔만 움직인 것). 내 폰 영상을 여섯 조건으로 다시 잰 자료에서
  // 진짜 스윙은 모두 47° 넘게 풀렸고(대부분 80~140°), 뒤로 빼는 움직임은 −50~−100°, 제자리 움직임은 ±15° 안이었다.
  if (cfg.key !== 'serve' && opts.uncoil !== false) swings = swings.filter((s) => !(s.uncoil < UNCOIL_MIN));
  // 카메라 쪽으로 걸어오거나 멀어지는 동안의 팔 움직임은 스윙이 아니다. 화면 속 몸통 길이(어깨 가운데~골반 가운데)가 스윙 앞뒤 0.8초 사이에 2배 넘게 달라지면 뺀다.
  // 내 폰 영상을 여섯 조건으로 다시 잰 자료에서 진짜 스윙은 모두 0.15 아래였고, 걸어오며 생긴 가짜는 0.93·1.09였다. 공개 영상 134편의 스윙 3,065개 중 0.7을 넘는 것은 2.2%.
  if (opts.grow !== false) {
    const torsoAt = (tt) => { let best = null, bd = 0.25; for (let i = Math.max(0, indexAt(fr.t, tt - 0.25)); i < fr.t.length && fr.t[i] <= tt + 0.25; i++) { const d = Math.abs(fr.t[i] - tt); if (fr.lm[i] && d <= bd) { bd = d; best = fr.lm[i]; } }
      if (!best) return NaN; const asp = opts.asp ?? fr.asp ?? fr.ballAsp ?? 1, x = (k) => best[k * 4] * asp, y = (k) => best[k * 4 + 1];
      return Math.hypot((x(11) + x(12) - x(23) - x(24)) / 2, (y(11) + y(12) - y(23) - y(24)) / 2); };
    for (const s of swings) s.grow = Math.log(torsoAt(s.tI + GROW_DT) / torsoAt(s.tI - GROW_DT));
    swings = swings.filter((s) => !(Math.abs(s.grow) > GROW_MAX));
  }
  if (opts.causal && !opts.live && opts.endGuard !== false) { const tEnd = fr.t[fr.t.length - 1]; swings = swings.filter((s) => s.tI <= tEnd - END_GUARD); }
  // 서브 한 번에는 손목 속도 봉우리가 셋 생긴다: 라켓을 내려 뒤로 빼는 준비, 임팩트, 치고 난 뒤 팔이 내려오는 마무리. 예전에는 셋을 모두 서브로 셌다(서브 2번이 6번).
  // 임팩트만 손목이 어깨 위에 있다. 갤럭시탭 영상에서 임팩트는 어깨선 위로 몸통 길이의 0.50·0.62배, 준비·마무리는 −0.12배 아래였다.
  if (cfg.key === 'serve') {
    const wi = hand === 'L' ? 15 : 16;
    for (const s of swings) { let best = NaN; for (let k = Math.max(0, indexAt(fr.t, s.tI - 0.13)); k <= Math.min(S.n - 1, indexAt(fr.t, s.tI + 0.13)); k++) { const a = fr.lm[k]; if (!a) continue; const sh = (a[11 * 4 + 1] + a[12 * 4 + 1]) / 2, hp = (a[23 * 4 + 1] + a[24 * 4 + 1]) / 2, v = (sh - a[wi * 4 + 1]) / (hp - sh); if (!(v <= best)) best = v; } s.reach = best; }
    if (opts.reach !== false) swings = swings.filter((s) => { const ok = !(s.reach < SERVE_REACH); return ok; });
  }
  { const keep = []; for (const s of [...swings].sort((a, b) => b.peakSpeed - a.peakSpeed)) if (keep.every((k) => Math.abs(k.tI - s.tI) >= SWING_GAP)) keep.push(s); swings = swings.filter((s) => keep.includes(s)); }
  // 섞어 치는 영상(자동)에서는 학습 모델로 한 번 더 가른다: 샷이 아닌 움직임(걷기·공 줍기·빈 동작)과 서브는 그라운드 채점에서 뺀다.
  // 불러온 영상과 촬영을 끝낸 뒤의 분석에만 쓴다(촬영 중에는 스윙 뒤 0.3초가 아직 없어 판정이 바뀔 수 있다).
  // 화면 비율을 모르거나 모델을 안 불러 둔 경우(검증 도구 등)는 아무것도 하지 않는다.
  out.modelNotShot = 0; out.modelServe = 0;
  out.levelT = swings.map((s) => s.tI); // 수준 판정에 쓰는 스윙 시각: 모델로 거르기 전(수준 모델을 시험한 조건과 같게)
  // 느린 화면 영상(가장 빠른 스윙도 2.8m/s 아래)은 동작의 박자가 달라 모델이 샷을 놓치므로 쓰지 않는다.
  const fastEnough = Math.max(...swings.map((s) => s.peakSpeed), 0) >= 2.8;
  if (mixed && fastEnough && !opts.live && !opts.causal && opts.shotModel !== false) {
    const asp = opts.asp ?? fr.asp ?? fr.ballAsp;
    swings = swings.filter((s) => {
      const j = judgeSwing(fr.t, fr.lm, asp, s.tI, hand);
      if (!j) return true;
      if (j.shot < j.cut) { out.modelNotShot++; return false; }
      if (j.serve >= 0.5) { out.modelServe++; return false; }
      return true;
    });
  }
  // 서브 모드: 학습 모델이 서브가 아니라고 분명히 본 움직임(그라운드 스트로크, 공 줍기 등)은 서브로 세지 않는다. 서브일 확률 0.3 아래만 뺀다(놓치는 쪽을 줄이려고 느슨하게).
  out.modelNotServe = 0;
  if (cfg.key === 'serve' && fastEnough && !opts.live && !opts.causal && opts.shotModel !== false) {
    const asp = opts.asp ?? fr.asp ?? fr.ballAsp;
    swings = swings.filter((s) => { const j = judgeSwing(fr.t, fr.lm, asp, s.tI, hand); if (!j || j.serve >= 0.3) return true; out.modelNotServe++; return false; });
  }
  // 서브는 2.5초 안에 한 번만 센다. 위의 검사를 통과한 것들 가운데서 가장 빠른 하나를 남긴다(검사 전에 고르면 마무리 동작이 뽑혔다가 버려지며 진짜 서브까지 사라진다).
  if (cfg.key === 'serve') { const keep = []; for (const s of [...swings].sort((a, b) => b.peakSpeed - a.peakSpeed)) if (keep.every((k) => Math.abs(k.tI - s.tI) >= SERVE_GAP)) keep.push(s); swings = swings.filter((s) => keep.includes(s)); }

  // 속도는 가장 빠른 스윙과 견준다. 실시간 촬영(causal)에서는 "그 스윙까지" 가장 빨랐던 것과 견준다.
  // 그래야 뒤에 더 빠른 스윙이 나와도, 이미 말해 준 앞 스윙의 점수가 소급해서 깎이지 않는다.
  const best = Math.max(...swings.map((s) => s.peakSpeed), 0);
  // 느린 화면(슬로 모션)이나 천천히 보여 주는 시범 영상은 손목 속도가 실제보다 훨씬 낮게 나온다.
  // 제 속도로 찍은 검증 영상 151편에서는 가장 빠른 스윙이 그라운드 3.1m/s, 서브 3.6m/s 아래로 내려간 적이 없었다.
  // 그보다 느리면 '스윙 힘' 항목을 채점에서 뺀다(가려진 항목과 같은 방식). 실시간 촬영은 제 속도이므로 해당하지 않는다.
  out.slowMo = !opts.causal && !opts.live && swings.length > 0 && best < (cfg.key === 'serve' ? 3.3 : 2.8);
  if (out.slowMo) swings.forEach((s) => { s.vis.power = 0; });
  let run = opts.runBase || 0;
  swings.forEach((s, k) => {
    s.n = k + 1;
    run = Math.max(run, s.peakSpeed);
    const ref = opts.causal ? run : best;
    s.speedRatio = ref > 0 ? s.peakSpeed / ref : NaN;
    const prev = swings[k - 1], next = swings[k + 1];
    s.t0 = prev ? (prev.tI + s.tI) / 2 : S.t[0];
    s.t1 = next ? (s.tI + next.tI) / 2 : S.t[S.n - 1] + 1e-3;
    s.tPrep = Math.max(s.tPrep, s.t0);
    s.tScore = Math.min(s.tScore, s.t1 - 0.02);
    let total = 0, wsum = 0;
    const cfgK = mixed ? STROKES[s.stroke] : cfg, stdK = mixed ? STANDARDS[s.stroke][level] : std;
    // 몸에 가려 안 보인 항목은 채점에서 뺀다. 다만 보인 항목의 배점이 40점에 못 미치면 빼지 않고 '신뢰도 낮음'으로 표시한다.
    const HID = 0.5;
    const seenW = cfgK.checks.reduce((a, c) => a + ((s.vis[c.key] ?? 1) >= HID ? (c.seen ?? c.weight) : 0), 0); // seen: 채점은 안 하지만 '보였는가'를 셀 때는 예전 몫 그대로
    s.blind = seenW < 40;
    s.checks = cfgK.checks.map((c) => {
      const value = c.value(s), score = c.score(value, stdK);
      const hidden = !s.blind && (s.vis[c.key] ?? 1) < HID;
      if (!hidden) { total += score * c.weight; wsum += c.weight; }
      const at = c.reveal === 'take' ? Math.max(s.tTake, s.tI - 0.12) : c.reveal === 'impact' ? s.tI + 0.04 : s.tScore;
      return { key: c.key, label: c.label(hand), short: c.short, value, text: hidden ? '가려짐' : c.text(value), score, hidden, color: hidden || !c.weight ? 'skip' : colorOf(score), at, weight: c.weight };
    });
    s.score = Math.round((total / wsum) * 100);
    // 가장 손해가 큰 항목으로 한 줄 코칭
    let worst = null, loss = 0;
    s.checks.forEach((c, i) => {
      const l = (1 - c.score) * c.weight;
      if (!c.hidden && c.score < GOOD && l > loss) { loss = l; worst = i; }
    });
    if (worst === null) s.tip = { text: '좋아요 · 이 스윙 느낌 그대로', color: 'good', key: null };
    else {
      const c = cfgK.checks[worst];
      s.tip = { text: c.tip(s, hand), color: s.checks[worst].color === 'bad' && s.score < 80 ? 'bad' : 'warn', key: c.key };
    }
    s.lowConf = s.conf < 0.6 || s.blind;
  });
  out.swings = swings;
  out.quality = quality(fr, S, opts);
  out.summary = summarize(out);
  return out;
}

function summarize(an) {
  const { swings, cfg, hand } = an;
  if (!swings.length) return null;
  const scores = swings.map((s) => s.score);
  const avg = Math.round(mean(scores));
  const bestIdx = scores.indexOf(Math.max(...scores));
  const per = cfg.checks.map((c, i) => ({
    key: c.key, short: c.short, label: c.label(hand), cause: c.cause, drills: c.drills,
    avg: mean(swings.filter((s) => !s.checks[i].hidden).map((s) => s.checks[i].score)),
    loss: mean(swings.filter((s) => !s.checks[i].hidden).map((s) => (1 - s.checks[i].score) * c.weight)) || 0,
    hidden: swings.filter((s) => s.checks[i].hidden).length,
    tip: c.tip(swings[bestIdx], hand),
  }));
  const ranked = [...per].sort((a, b) => b.loss - a.loss);
  const weak = ranked.filter((p) => p.avg < 0.9 && p.loss > 0 && advisable(cfg.key, p.key)).slice(0, 2); // 이론 근거가 약한 항목(theory.js)도 숙제로 내지 않는다. // 채점하지 않는 항목(배점 0)은 숙제로 내지 않는다
  const homework = weak.map((p) => p.tip);
  const sp = swings.map((s) => s.peakSpeed);
  const m = mean(sp), sd = Math.sqrt(mean(sp.map((v) => (v - m) ** 2)));
  const cv = m > 0 ? sd / m : 0;
  homework.push(swings.length < 2 ? '같은 동작을 5개 이상 찍어 일관성도 확인하기'
    : cv < 0.17 ? `${swings.length}개 속도가 고름(±${Math.round(cv * 100)}%) · 지금처럼 유지` : '스윙마다 속도 차이가 커요 · 같은 리듬으로');
  // 초보자가 흔히 하는 실수가 보이면 그 처방을 숙제 맨 앞에 둔다
  const mistakes = findMistakes(cfg.key, swings, cv);
  const found = mistakes.filter((x) => x.found);
  if (found.some((x) => x.key === 'uneven')) homework.pop();
  // 같은 내용을 두 번 말하지 않게, 실수 처방이 이미 다루는 항목의 일반 조언은 뺀다
  const covered = { armOnly: 'turn', finishCut: 'finish', uneven: 'speed', flatShoulder: 'tilt', lowContact: 'elbow' };
  for (const x of found) { const p = weak.find((w) => w.key === covered[x.key]); if (p) { const i = homework.indexOf(p.tip); if (i >= 0) homework.splice(i, 1); } }
  homework.unshift(...found.map((x) => x.tip));
  if (!weak.length && !found.length) homework.unshift('큰 약점 없음 · 지금 자세로 반복해 굳히기');
  if (homework.length < 3) homework.splice(homework.length - 1, 0, `가장 좋았던 ${bestIdx + 1}회차 느낌으로 10개 반복`);
  const chainOk = swings.filter((s) => s.chainOk).length;
  // 풋워크·준비 측정 요약: 다리가 보인 스윙만
  const F = swings.map((s) => s.foot).filter((f) => f && f.vis >= 0.5 && Number.isFinite(f.width));
  const md = (k) => percentile(F.map((f) => f[k]), 0.5);
  const foot = F.length ? { n: F.length, width: md('width'), knee: md('knee'), lead: md('lead'), open: F.filter((f) => f.stance < 30).length, semi: F.filter((f) => f.stance >= 30 && f.stance < 60).length, closed: F.filter((f) => f.stance >= 60).length } : null;
  return { foot, avg, best: scores[bestIdx], bestIdx, scores, per, ranked, weak, weakest: ranked[0], homework: [...new Set(homework)].slice(0, 3), speedCv: cv, chainOk, mistakes };
}

// 화면 표시용: 시각 t에서의 스윙·단계
export function stateAt(an, time) {
  const { swings, S } = an;
  const i = clamp(indexAt(S.t, time), 0, Math.max(0, S.n - 1));
  let k = -1;
  for (let j = 0; j < swings.length; j++) if (time >= swings[j].t0) k = j;
  const s = k >= 0 ? swings[k] : null;
  let phase = 0;
  if (s) phase = time < s.tPrep ? 0 : time < s.tI - 0.07 ? 1 : time < s.tI + 0.13 ? 2 : 3;
  return { i, k, s, phase, scored: !!s && time >= s.tScore };
}
