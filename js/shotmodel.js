// 스윙 후보가 진짜 샷인지, 서브인지 가르는 작은 나무 묶음 모델. 눈으로 라벨을 붙인 공개 영상 샷으로 학습했다.
export const JOINTS = [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];
const Q = Object.fromEntries(JOINTS.map((j, q) => [j, q]));
const SWAPQ = [0, 2, 1, 4, 3, 6, 5, 8, 7, 10, 9, 12, 11]; // 좌우 짝 바꾸기(13개 관절 순서 기준)
const N = 27, DT = 0.05, GAP = 0.5;
const fin = Number.isFinite;

// 유효한 장면만으로 선형 보간. 범위 밖·앞뒤 유효 장면이 0.5초보다 멀면 빈 값.
function interpGap(tv, yv, tt, out) {
  const m = tv.length;
  for (let i = 0; i < tt.length; i++) {
    const x = tt[i];
    if (m < 2 || x < tv[0] || x > tv[m - 1]) { out[i] = NaN; continue; }
    let lo = 0, hi = m; // 왼쪽 삽입 자리
    while (lo < hi) { const mid = (lo + hi) >> 1; if (tv[mid] < x) lo = mid + 1; else hi = mid; }
    const j = lo, a = Math.max(j - 1, 0), b = Math.min(j, m - 1);
    if (tv[b] - tv[a] > GAP) { out[i] = NaN; continue; }
    out[i] = tv[b] === tv[a] ? yv[b] : yv[a] + (yv[b] - yv[a]) * (x - tv[a]) / (tv[b] - tv[a]);
  }
}
const med = (a) => { const v = a.filter(fin).sort((p, q) => p - q); const n = v.length; return n ? (n % 2 ? v[(n - 1) / 2] : (v[n / 2 - 1] + v[n / 2]) / 2) : NaN; };
const nmean2 = (a, b) => fin(a) ? (fin(b) ? (a + b) / 2 : a) : (fin(b) ? b : NaN);

// t: 장면 시각 배열, xy(k): k번째 장면의 13개 관절 [x0,y0,...](0~1, 없으면 null/NaN), w·h: 화면 크기, c: 스윙 시각, hand: 'R'|'L'
// 반환: 정규화된 창 {x: Float64Array(27*13), y: ...} 또는 null
export function makeWindow(t, xy, w, h, c, hand) {
  const tt = new Float64Array(N); for (let j = 0; j < N; j++) tt[j] = c + (-0.7 + DT * j);
  const lo = tt[0] - GAP - 0.01, hi = tt[N - 1] + GAP + 0.01;
  const idx = []; for (let k = 0; k < t.length; k++) if (t[k] >= lo && t[k] <= hi) idx.push(k);
  // 범위 밖 가장 가까운 장면도 하나씩 넣어 보간 끝을 원본과 같게 한다
  if (idx.length) { if (idx[0] > 0) idx.unshift(idx[0] - 1); if (idx[idx.length - 1] < t.length - 1) idx.push(idx[idx.length - 1] + 1); }
  const X = new Float64Array(N * 13), Y = new Float64Array(N * 13), col = new Float64Array(N);
  for (let q = 0; q < 13; q++) for (let ax = 0; ax < 2; ax++) {
    const tv = [], yv = [], sc = ax ? h : w;
    for (const k of idx) { const f = xy(k); const v = f ? f[q * 2 + ax] : NaN; if (v != null && fin(v)) { tv.push(t[k]); yv.push(Math.fround(Math.fround(v) * sc)); } }
    interpGap(tv, yv, tt, col);
    const dst = ax ? Y : X; for (let j = 0; j < N; j++) dst[j * 13 + q] = Math.fround(col[j]);
  }
  const hx = [], hy = [], tor = []; let okH = 0, okS = 0;
  for (let j = 0; j < N; j++) {
    const o = j * 13;
    const ax_ = nmean2(X[o + Q[23]], X[o + Q[24]]), ay = nmean2(Y[o + Q[23]], Y[o + Q[24]]);
    const sx = nmean2(X[o + Q[11]], X[o + Q[12]]), sy = nmean2(Y[o + Q[11]], Y[o + Q[12]]);
    if (fin(ax_) && fin(ay)) okH++; if (fin(sx) && fin(sy)) okS++;
    hx.push(ax_); hy.push(ay); tor.push(Math.hypot(sx - ax_, sy - ay));
  }
  if (okH < 8 || okS < 8) return null;
  const L = med(tor), mx = med(hx), my = med(hy);
  if (!fin(L) || L < 8) return null;
  let full = 0;
  for (let i = 0; i < N * 13; i++) { X[i] = Math.fround((X[i] - mx) / L); Y[i] = Math.fround((Y[i] - my) / L); }
  for (let j = 0; j < N; j++) { const o = j * 13; if ([11, 12, 15, 16, 23, 24].every((k) => fin(X[o + Q[k]]))) full++; }
  if (full / N < 0.5) return null;
  if (hand === 'L') {
    const X2 = new Float64Array(N * 13), Y2 = new Float64Array(N * 13);
    for (let j = 0; j < N; j++) for (let q = 0; q < 13; q++) { X2[j * 13 + q] = -X[j * 13 + SWAPQ[q]]; Y2[j * 13 + q] = Y[j * 13 + SWAPQ[q]]; }
    return { x: X2, y: Y2 };
  }
  return { x: X, y: Y };
}

// 요약값 79개. up = 27(전체) 또는 21(임팩트 +0.3초까지)
export function features(W, up = 27) {
  const n = up, ii = Math.min(14, n - 1), f = [];
  const gx = (j, k) => W.x[j * 13 + Q[k]], gy = (j, k) => W.y[j * 13 + Q[k]];
  const c = (k) => Math.min(k, n - 1);
  const RW = 16, LW = 15, RE = 14, RS = 12, LS = 11, NS = 0;
  const sp = [], lsp = [];
  for (let j = 0; j < n - 1; j++) {
    sp.push(Math.hypot(gx(j + 1, RW) - gx(j, RW), gy(j + 1, RW) - gy(j, RW)) / DT);
    lsp.push(Math.hypot(gx(j + 1, LW) - gx(j, LW), gy(j + 1, LW) - gy(j, LW)) / DT);
  }
  const V = (a) => a.filter(fin);
  const nmax = (a) => { const v = V(a); return v.length ? Math.max(...v) : NaN; };
  const nmin = (a) => { const v = V(a); return v.length ? Math.min(...v) : NaN; };
  const nmean = (a) => { const v = V(a); return v.length ? v.reduce((p, q) => p + q, 0) / v.length : NaN; };
  const argmax = (a) => { let b = -1, bv = -Infinity; a.forEach((v, i) => { const u = fin(v) ? v : -1; if (u > bv) { bv = u; b = i; } }); return b; };
  const argmin = (a) => { let b = -1, bv = Infinity; a.forEach((v, i) => { const u = fin(v) ? v : 9; if (u < bv) { bv = u; b = i; } }); return b; };
  const col = (fn) => { const a = []; for (let j = 0; j < n; j++) a.push(fn(j)); return a; };
  f.push(nmax(sp), V(sp).length ? argmax(sp) * DT : NaN, nmean(sp.slice(0, ii)), sp.slice(ii).length ? nmean(sp.slice(ii)) : NaN, nmax(lsp));
  for (const k0 of [0, 6, 10, 12, 14, 16, 20, 26]) { const k = c(k0); f.push(gx(k, RW), gy(k, RW)); }
  for (const k0 of [10, 14, 18]) { const k = c(k0); f.push(gx(k, LW), gy(k, LW), Math.hypot(gx(k, RW) - gx(k, LW), gy(k, RW) - gy(k, LW))); }
  const dd = col((j) => Math.hypot(gx(j, RW) - gx(j, LW), gy(j, RW) - gy(j, LW)));
  f.push(nmin(dd), nmean(dd));
  const rwy = col((j) => gy(j, RW)), lwy = col((j) => gy(j, LW)), rwx = col((j) => gx(j, RW));
  f.push(nmin(rwy), V(rwy).length ? argmin(rwy) * DT : NaN, gy(ii, RW) - gy(ii, NS), nmax(col((j) => gy(j, NS) - gy(j, RW))), nmin(lwy), nmax(col((j) => gy(j, NS) - gy(j, LW))));
  const el = col((j) => {
    const F = Math.fround;
    const ax = F(gx(j, RS) - gx(j, RE)), ay = F(gy(j, RS) - gy(j, RE)), bx = F(gx(j, RW) - gx(j, RE)), by = F(gy(j, RW) - gy(j, RE));
    const dot = F(F(ax * bx) + F(ay * by)), na = F(Math.sqrt(F(F(ax * ax) + F(ay * ay)))), nb = F(Math.sqrt(F(F(bx * bx) + F(by * by))));
    const cs = F(dot / F(F(na * nb) + 1e-9));
    return F(F(Math.acos(Math.min(1, Math.max(-1, cs)))) * F(180 / Math.PI));
  });
  f.push(el[c(12)], el[ii], el[c(16)], nmin(el), nmax(el));
  for (const k0 of [0, 10, 14, 20, 26]) { const k = c(k0); f.push(Math.abs(gx(k, RS) - gx(k, LS)), Math.abs(gx(k, 24) - gx(k, 23)), (gx(k, RS) + gx(k, LS)) / 2, gy(k, NS)); }
  for (const k0 of [0, 14, 26]) { const k = c(k0); f.push((gy(k, 25) + gy(k, 26)) / 2, Math.abs(gx(k, 27) - gx(k, 28)), (gy(k, 27) + gy(k, 28)) / 2); }
  const ptp = (a) => a.every(fin) ? Math.max(...a) - Math.min(...a) : NaN; // 원본(np.ptp)은 빈 값이 하나라도 있으면 빈 값
  f.push(ptp(rwx), ptp(rwy), gx(ii, RW) - gx(c(6), RW), gx(c(20), RW) - gx(ii, RW), gy(ii, RW) - gy(c(6), RW), gy(c(20), RW) - gy(ii, RW));
  let nan = 20 * n; for (let j = 0; j < n; j++) for (let q = 0; q < 13; q++) if (!fin(W.x[j * 13 + q])) nan++;
  f.push(nan / (33 * n));
  return f.map(Math.fround);
}

// 나무 묶음 확률
export function predict(model, x) {
  let s = model.baseline;
  for (const tr of model.trees) {
    let i = 0;
    while (!tr.leaf[i]) { const v = x[tr.f[i]]; i = Number.isNaN(v) ? (tr.m[i] ? tr.l[i] : tr.r[i]) : (v <= tr.t[i] ? tr.l[i] : tr.r[i]); }
    s += tr.v[i];
  }
  return 1 / (1 + Math.exp(-s));
}

// 모델은 앱이 켜질 때 한 번 불러 둔다. 안 불러 두면 judgeSwing은 null을 돌려주고 분석은 예전과 똑같이 돈다.
let MODELS = null;
export function setShotModels(m) { MODELS = m && m.shot && m.serve ? m : null; }
export const shotModelsReady = () => !!MODELS;
// lm: 장면별 Float32Array(33*4) 또는 null. asp: 화면 가로/세로. 반환 {shot, serve}(확률) 또는 null(계산 못 함)
export function judgeSwing(t, lm, asp, tI, hand) {
  if (!MODELS || !(asp > 0)) return null;
  const xy = (k) => { const a = lm[k]; if (!a) return null; const o = new Array(26); for (let q = 0; q < 13; q++) { o[q * 2] = a[JOINTS[q] * 4]; o[q * 2 + 1] = a[JOINTS[q] * 4 + 1]; } return o; };
  const W = makeWindow(t, xy, 1000 * asp, 1000, tI, hand);
  if (!W) return null;
  const x = features(W, 21);
  return { shot: predict(MODELS.shot, x), serve: predict(MODELS.serve, x), cut: MODELS.shot.threshold };
}
