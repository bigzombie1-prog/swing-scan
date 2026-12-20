// 공 찾기. 화면과 무관한 순수 계산이라 브라우저와 시험 도구(node)가 같은 코드를 쓴다.
// ① 장면마다 "작고, 움직이고, 공 색에 가까운 점"을 후보로 뽑는다(findBall)
// ② 후보를 시간 순으로 이어 궤적을 만든다(buildTracks)
// ③ 스윙마다 들어오는 공의 궤적에서 바운드와 타점을 찾는다(ballEvents). 타구음·바운드 소리가 있으면 시각을 소리로 좁힌다.

export const BALL_W = 640;      // 공을 찾을 때 쓰는 화면의 긴 변(픽셀). 1280 영상의 6픽셀 공이 3픽셀로 남는 크기
export const BALL_K = 6;        // 장면마다 남기는 후보 수
const DIFF = 16;                // 밝기가 이만큼 넘게 바뀐 점만 '움직인 점'으로 본다
const MAX_AREA = 140, MAX_SIDE = 34;
export const MAX_BLOBS = 60;

export function ballSize(srcW, srcH) {
  const k = BALL_W / Math.max(srcW, srcH);
  return [Math.max(2, Math.round(srcW * k)), Math.max(2, Math.round(srcH * k))];
}
export function newBallFinder(w, h) {
  const n = w * h;
  return { w, h, g0: new Uint8Array(n), g1: new Uint8Array(n), g2: new Uint8Array(n), cl: new Uint8Array(n), mask: new Uint8Array(n), seen: 0, stack: new Int32Array(n) };
}

// 사람 몸 둘레(관절을 이은 선에서 가까운 곳)는 공 후보에서 뺀다. 팔다리와 옷자락이 '작고 움직이는 점'으로 가장 많이 잡히기 때문이다.
// lm: 관절 좌표(0~1). 돌려주는 값: [x1, y1, x2, y2, 반지름] 묶음(픽셀 단위)
const LIMBS = [[11, 12, 1.2], [11, 23, 1.5], [12, 24, 1.5], [23, 24, 1.2], [11, 24, 1.3], [12, 23, 1.3], [11, 13, 1], [13, 15, 1], [12, 14, 1], [14, 16, 1], [23, 25, 1.2], [25, 27, 1], [24, 26, 1.2], [26, 28, 1], [27, 31, 1], [28, 32, 1], [0, 0, 1.6], [15, 19, 1], [16, 20, 1]];
export function bodyCaps(lm, w, h) {
  if (!lm) return null;
  const X = (i) => lm[i * 4] * w, Y = (i) => lm[i * 4 + 1] * h;
  const body = Math.max(20, Math.abs((Y(27) + Y(28)) / 2 - (Y(11) + Y(12)) / 2)); // 어깨~발목 길이(픽셀)
  const r0 = body * 0.11, out = [];
  for (const [a, b, k] of LIMBS) out.push(X(a), Y(a), X(b), Y(b), r0 * k);
  return out;
}
function inBody(caps, x, y) {
  for (let i = 0; i < caps.length; i += 5) {
    const ax = caps[i], ay = caps[i + 1], bx = caps[i + 2] - ax, by = caps[i + 3] - ay, r = caps[i + 4];
    const l2 = bx * bx + by * by;
    let k = l2 ? ((x - ax) * bx + (y - ay) * by) / l2 : 0;
    k = k < 0 ? 0 : k > 1 ? 1 : k;
    const dx = x - ax - bx * k, dy = y - ay - by * k;
    if (dx * dx + dy * dy < r * r) return true;
  }
  return false;
}

// px: RGBA(또는 RGB) 바이트, step: 한 점의 바이트 수(4 또는 3), caps: bodyCaps()가 준 몸 둘레(없으면 null).
// 돌려주는 값: [x, y, r, s] × 후보 수 (x·y는 0~1, r은 반지름을 긴 변으로 나눈 값, s는 점수)
export function findBall(F, px, step = 4, caps = null) {
  const { w, h } = F, n = w * h;
  const g = F.g2; F.g2 = F.g1; F.g1 = F.g0; F.g0 = g; // 버퍼를 돌려 쓴다: g0 = 이번 장면
  const cl = F.cl, mask = F.mask, a = F.g1, b = F.g2;
  for (let i = 0, p = 0; i < n; i++, p += step) {
    const r = px[p], gg = px[p + 1], bl = px[p + 2];
    g[i] = (r * 77 + gg * 150 + bl * 29) >> 8;
    // 공 색(노랑~연두)에 가까운 정도: 빨강·초록이 함께 높고 파랑이 낮다. 코트 초록(빨강 낮음)·흰 선(파랑 높음)은 0에 가깝다
    const c = (r < gg ? r : gg) - bl;
    cl[i] = c <= 0 || gg < 80 ? 0 : c >= 64 ? 255 : c * 4;
  }
  F.seen++;
  if (F.seen < 3) return [];
  // 앞의 두 장면 모두와 달라진 점 = 지금 그 자리에 새로 온 것
  let cnt = 0;
  for (let i = 0; i < n; i++) {
    const d1 = g[i] - a[i], d2 = g[i] - b[i];
    const m = (d1 > DIFF || d1 < -DIFF) && (d2 > DIFF || d2 < -DIFF) ? 1 : 0;
    mask[i] = m; cnt += m;
  }
  F.moved = cnt / n; F.blobs = 0;
  if (cnt > n * 0.25) return []; // 화면 전체가 바뀜(카메라가 움직였거나 장면이 바뀜)
  const out = [], st = F.stack;
  for (let i0 = 0; i0 < n; i0++) {
    if (mask[i0] !== 1) continue;
    let sp = 0, area = 0, sx = 0, sy = 0, sc = 0, sg = 0, x0 = w, x1 = 0, y0 = h, y1 = 0;
    st[sp++] = i0; mask[i0] = 2;
    while (sp) {
      const i = st[--sp], x = i % w, y = (i - x) / w;
      area++; sx += x; sy += y; sc += cl[i]; sg += g[i];
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= w) continue;
          const j = yy * w + xx;
          if (mask[j] === 1) { mask[j] = 2; st[sp++] = j; }
        }
      }
    }
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
    if (area < 2 || area > MAX_AREA || bw > MAX_SIDE || bh > MAX_SIDE) continue;
    F.blobs++;
    const fill = area / (bw * bh);
    if (fill < 0.28) continue;
    if (caps && inBody(caps, sx / area, sy / area)) continue;
    const col = sc / area / 255, bright = sg / area / 255;
    // 점수: 공 색에 가까울수록, 밝을수록, 덩어리가 꽉 찰수록 높다. 색이 전혀 안 보여도(빠르게 번진 공) 0.25는 준다
    const s = 0.25 + 0.5 * col + 0.15 * bright + 0.1 * fill;
    out.push([sx / area / w, sy / area / h, Math.sqrt(area / Math.PI) / BALL_W, s]);
  }
  // 카메라가 흔들리면 배경 무늬가 온통 '작고 움직이는 점'이 된다. 고정해서 찍은 영상은 장면마다 이런 덩어리가 45개를 넘지 않았고,
  // 손에 들고 찍은 영상은 50~1200개였다. 이런 장면에서는 공을 찾지 않는다(배경이 공·바운드로 잘못 잡힌다).
  F.hot = F.blobs > MAX_BLOBS ? (F.hot || 0) + 1 : 0; // 한 장면만 튄 것은 넘어간다(두 장면 연달아, 또는 아주 많을 때만)
  F.shaky = F.hot >= 2 || F.blobs > MAX_BLOBS * 2.5;
  if (F.shaky) return [];
  out.sort((p, q) => q[3] - p[3]);
  return out.slice(0, BALL_K);
}

// 저장용: 장면마다 후보 BALL_K개 × 4값으로 묶기 / 풀기
export function packBall(list) {
  const out = new Float32Array(list.length * BALL_K * 4).fill(NaN);
  list.forEach((c, i) => { if (c) c.forEach((v, k) => { if (k < BALL_K) out.set(v, (i * BALL_K + k) * 4); }); });
  return out;
}
export function unpackBall(a, n) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const c = [];
    for (let k = 0; k < BALL_K; k++) { const o = (i * BALL_K + k) * 4; if (!Number.isNaN(a[o])) c.push([a[o], a[o + 1], a[o + 2], a[o + 3]]); }
    out.push(c);
  }
  return out;
}

// ───────── 궤적 ─────────
// 후보를 시간 순으로 잇는다. asp: 화면 가로÷세로(거리를 세로 길이 기준으로 재려고). 좌표는 x*asp, y (세로 = 1).
export function buildTracks(t, cands, asp = 16 / 9) {
  const live = [], done = [];
  const GAP = 0.22;       // 이만큼 안 보이면 궤적을 끝낸다
  const VMAX = 4.5;       // 한 궤적 안에서 허용하는 가장 빠른 움직임(1초에 화면 세로의 4.5배)
  for (let f = 0; f < t.length; f++) {
    const c = cands[f];
    for (let k = live.length - 1; k >= 0; k--) if (t[f] - live[k].t[live[k].t.length - 1] > GAP) done.push(live.splice(k, 1)[0]);
    if (!c || !c.length) continue;
    const used = new Uint8Array(c.length);
    // 긴 궤적부터 자기 후보를 고른다
    live.sort((p, q) => q.t.length - p.t.length);
    for (const tr of live) {
      const m = tr.t.length, dt = t[f] - tr.t[m - 1];
      if (!(dt > 0)) continue;
      let px = tr.x[m - 1], py = tr.y[m - 1], gate;
      if (m >= 2) {
        const d0 = tr.t[m - 1] - tr.t[m - 2];
        const vx = (tr.x[m - 1] - tr.x[m - 2]) / d0, vy = (tr.y[m - 1] - tr.y[m - 2]) / d0;
        px += vx * dt; py += vy * dt;
        // 바운드·타구로 꺾일 수 있으므로 예측 자리 둘레를 넉넉히 본다
        gate = 0.02 + 0.6 * Math.hypot(vx, vy) * dt;
      } else gate = VMAX * dt;
      gate = Math.min(gate, VMAX * dt);
      let best = -1, bd = Infinity;
      for (let i = 0; i < c.length; i++) {
        if (used[i]) continue;
        const d = Math.hypot(c[i][0] * asp - px, c[i][1] - py);
        if (d > gate) continue;
        // 자리를 지키는 점(멈춘 공·조명 깜빡임)에 궤적이 끌려가지 않게, 움직이던 궤적은 거의 안 움직인 후보를 꺼린다
        const dd = d / (0.2 + c[i][3]);
        if (dd < bd) { bd = dd; best = i; }
      }
      if (best >= 0) { used[best] = 1; tr.t.push(t[f]); tr.f.push(f); tr.x.push(c[best][0] * asp); tr.y.push(c[best][1]); tr.r.push(c[best][2]); tr.s.push(c[best][3]); }
    }
    for (let i = 0; i < c.length; i++) if (!used[i]) live.push({ t: [t[f]], f: [f], x: [c[i][0] * asp], y: [c[i][1]], r: [c[i][2]], s: [c[i][3]] });
  }
  done.push(...live);
  // 끊긴 궤적 잇기: 한 궤적이 끝난 뒤 0.35초 안에, 그 궤적이 가던 방향의 자리에서 새 궤적이 시작하면 같은 공으로 본다
  // (공이 광고판·사람 앞을 지나며 잠깐 안 보이는 일이 흔하다)
  done.sort((p, q) => p.t[0] - q.t[0]);
  for (let a = 0; a < done.length; a++) {
    const A = done[a];
    if (!A || A.t.length < 3) continue;
    for (let again = true; again;) {
      again = false;
      const m = A.t.length, d0 = A.t[m - 1] - A.t[m - 3];
      const vx = (A.x[m - 1] - A.x[m - 3]) / d0, vy = (A.y[m - 1] - A.y[m - 3]) / d0, sp = Math.hypot(vx, vy);
      if (sp < 0.15) break;
      let best = -1, bd = Infinity;
      for (let b = a + 1; b < done.length; b++) {
        const Bt = done[b];
        if (!Bt || Bt.t.length < 2) continue;
        const gap = Bt.t[0] - A.t[m - 1];
        if (gap > 0.35) break;
        if (gap <= 0) continue;
        const d = Math.hypot(Bt.x[0] - (A.x[m - 1] + vx * gap), Bt.y[0] - (A.y[m - 1] + vy * gap));
        if (d < 0.03 + 0.5 * sp * gap && d < bd) { bd = d; best = b; }
      }
      if (best >= 0) { const Bt = done[best]; for (const key of ['t', 'f', 'x', 'y', 'r', 's']) A[key].push(...Bt[key]); done[best] = null; again = true; }
    }
  }
  // 공다운 궤적만 남긴다: 4장 넘게 이어지고, 실제로 움직였고(제자리 깜빡임 제외), 점수가 어느 정도 되는 것
  const out = [];
  for (const tr of done) {
    if (!tr) continue;
    const m = tr.t.length;
    if (m < 4) continue;
    let path = 0, x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, sc = 0;
    for (let i = 0; i < m; i++) {
      if (i) path += Math.hypot(tr.x[i] - tr.x[i - 1], tr.y[i] - tr.y[i - 1]);
      if (tr.x[i] < x0) x0 = tr.x[i]; if (tr.x[i] > x1) x1 = tr.x[i]; if (tr.y[i] < y0) y0 = tr.y[i]; if (tr.y[i] > y1) y1 = tr.y[i];
      sc += tr.s[i];
    }
    const span = Math.hypot(x1 - x0, y1 - y0);
    if (span < 0.05) continue;
    // 갈팡질팡하는 궤적(사람 팔다리에 붙은 점)은 간 길이에 견줘 벌어진 폭이 작다
    if (span < path * 0.35) continue;
    tr.score = sc / m; tr.span = span; tr.asp = asp;
    out.push(tr);
  }
  return out.sort((p, q) => p.t[0] - q.t[0]);
}

const lerp = (a, b, k) => a + (b - a) * k;
function trackAt(tr, time) {
  const m = tr.t.length;
  if (time < tr.t[0] - 0.06 || time > tr.t[m - 1] + 0.06) return null;
  let i = 0;
  while (i < m - 2 && tr.t[i + 1] < time) i++;
  const k = Math.max(-0.5, Math.min(1.5, (time - tr.t[i]) / (tr.t[i + 1] - tr.t[i] || 1)));
  return [lerp(tr.x[i], tr.x[i + 1], k), lerp(tr.y[i], tr.y[i + 1], k)];
}

// 궤적 한 줄에서 바운드를 찾는다. 돌려주는 값: { t, x, y, kink } 목록
// 뒤에서 찍으면 공이 카메라 쪽으로 다가오므로, 튄 뒤에도 화면에서는 계속 내려가는 일이 많다(실외 영상 6편에서 대부분).
// 그래서 "내려가다 올라감"이 아니라 "내려가던 빠르기가 갑자기 줄어듦"을 찾는다. 날아가는 공은 중력 때문에 화면에서 점점 빨리 내려갈 뿐,
// 갑자기 느려지는 것은 바닥에 튈 때(와 라켓에 맞을 때)뿐이다.
export const BNC = { va: 0.12, drop: 0.25, frac: 0.45, straight: 0.7, run: 0.03 };
// 궤적의 a~b번째 점이 얼마나 곧게 갔나: [곧은 정도(벌어진 거리 ÷ 간 길이), 벌어진 거리].
// 사람(맞은편 상대)에 붙어 제자리에서 떠는 점은 곧은 정도가 낮다. 진짜 공은 튀기 전에도 뒤에도 곧게 간다.
function runOf(tr, a, b) {
  a = Math.max(0, a); b = Math.min(tr.t.length - 1, b);
  let path = 0; for (let i = a + 1; i <= b; i++) path += Math.hypot(tr.x[i] - tr.x[i - 1], tr.y[i] - tr.y[i - 1]);
  const net = Math.hypot(tr.x[b] - tr.x[a], tr.y[b] - tr.y[a]);
  return [path > 0 ? net / path : 0, net];
}
const goodRun = (tr, a, b) => { const [st, net] = runOf(tr, a, b); return st >= BNC.straight && net >= BNC.run; };
function bouncesOf(tr) {
  const m = tr.t.length, out = [];
  const kinkAt = (i) => {
    if (i < 2 || i > m - 3) return null;
    const da = tr.t[i] - tr.t[i - 2], db = tr.t[i + 2] - tr.t[i];
    if (da > 0.25 || db > 0.25) return null; // 띄엄띄엄 보인 자리는 빠르기를 믿을 수 없다(끊긴 자리는 gapBounce가 맡는다)
    const va = (tr.y[i] - tr.y[i - 2]) / da, vb = (tr.y[i + 2] - tr.y[i]) / db;
    if (!(va > BNC.va && va - vb > Math.max(BNC.drop, BNC.frac * va))) return null;
    return { va, vb, k: va - vb };
  };
  for (let i = 2; i < m - 2; i++) {
    if (!goodRun(tr, i - 4, i) || !goodRun(tr, i, i + 4)) continue;
    // ① 내려가다 올라간 꺾임(옆에서 보였거나 높이 튄 공): 그 둘레에서 가장 낮은 점
    const ua = (tr.y[i] - tr.y[i - 2]) / (tr.t[i] - tr.t[i - 2]), ub = (tr.y[i + 2] - tr.y[i]) / (tr.t[i + 2] - tr.t[i]);
    if (ua > 0.12 && ub < -0.08 && tr.y[i] >= tr.y[i - 1] && tr.y[i] >= tr.y[i + 1]) {
      const w1 = (tr.y[i - 1] - tr.y[i - 2]) / (tr.t[i - 1] - tr.t[i - 2] || 1), w2 = (tr.y[i + 2] - tr.y[i + 1]) / (tr.t[i + 2] - tr.t[i + 1] || 1);
      let tu = tr.t[i];
      if (w1 > 0 && w2 < 0) { const tc = (tr.y[i + 1] - tr.y[i - 1] + w1 * tr.t[i - 1] - w2 * tr.t[i + 1]) / (w1 - w2); if (tc > tr.t[i - 1] && tc < tr.t[i + 1]) tu = tc; }
      out.push({ t: tu, x: tr.x[i], y: tr.y[i], kink: ua - ub, up: true, i });
      continue;
    }
    // ② 내려가던 빠르기가 갑자기 줄어든 꺾임
    const q = kinkAt(i);
    if (!q) continue;
    // 둘레에서 가장 크게 꺾인 점 하나만
    const p = kinkAt(i - 1), n = kinkAt(i + 1);
    if ((p && p.k > q.k) || (n && n.k >= q.k)) continue;
    // 꺾임이 한 장면의 튐(잘못 이은 점) 때문이 아니어야 한다: 앞쪽 두 구간이 모두 내려가고 있었어야 한다
    const v1 = (tr.y[i - 1] - tr.y[i - 2]) / (tr.t[i - 1] - tr.t[i - 2] || 1), v0 = (tr.y[i] - tr.y[i - 1]) / (tr.t[i] - tr.t[i - 1] || 1);
    const v2 = (tr.y[i + 2] - tr.y[i + 1]) / (tr.t[i + 2] - tr.t[i + 1] || 1), v3 = (tr.y[i + 1] - tr.y[i]) / (tr.t[i + 1] - tr.t[i] || 1);
    if (!(v1 > 0 && v0 > 0) || !(v2 < q.va - BNC.drop * 0.6 && v3 < q.va - BNC.drop * 0.6)) continue;
    // 내려오던 직선과 튄 뒤의 직선이 만나는 때를 바운드 시각으로 삼는다 (장면 사이까지)
    let tb = tr.t[i];
    if (v1 > v2) {
      const tc = (tr.y[i + 1] - tr.y[i - 1] + v1 * tr.t[i - 1] - v2 * tr.t[i + 1]) / (v1 - v2);
      if (tc > tr.t[i - 1] && tc < tr.t[i + 1]) tb = tc;
    }
    if (!out.some((o) => Math.abs(o.t - tb) < 0.1)) out.push({ t: tb, x: tr.x[i], y: tr.y[i], kink: q.k, up: false, i });
  }
  return out;
}

// 스윙마다 공을 찾는다.
// swings: analyze()가 낸 스윙(tI, tHit, iI, foot.lead ...), fr: 장면(t, lm), tracks: buildTracks 결과
// hand: 'R' | 'L'. 돌려주는 값: 스윙마다 { seen, contact, bounce, lead }
// 궤적의 끝(end=true)·처음 속도 [vx, vy]. 세 점 사이로 잰다
function velAt(tr, end) {
  const m = tr.t.length, a = end ? Math.max(0, m - 3) : 0, b = end ? m - 1 : Math.min(m - 1, 2), d = tr.t[b] - tr.t[a] || 1e-3;
  return [(tr.x[b] - tr.x[a]) / d, (tr.y[b] - tr.y[a]) / d];
}
// 끊긴 자리의 바운드: 내려오던 궤적 A가 끊기고, 조금 뒤 같은 가로 흐름의 자리에서 덜 내려가는(또는 올라가는) 궤적 B가 시작하면
// 그 사이에서 튄 것이다. 공이 코트 바닥과 색이 비슷하면 바닥 가까이에서 잠깐 안 보이는 일이 잦다.
// 시각은 두 직선이 만나는 곳, 모르는 폭(u)은 끊긴 시간의 절반
function gapBounce(A, B) {
  const m = A.t.length, gap = B.t[0] - A.t[m - 1];
  if (gap < 0.02 || gap > 0.5 || m < 3 || B.t.length < 3) return null;
  const [vxa, vya] = velAt(A, true), [vxb, vyb] = velAt(B, false);
  if (vya < 0.1 || vyb > vya - 0.15) return null;
  if (!goodRun(A, m - 5, m - 1) || !goodRun(B, 0, 4)) return null;
  if (Math.abs(B.x[0] - (A.x[m - 1] + vxa * gap)) > 0.06 + 1.0 * Math.abs(vxa) * gap) return null; // 다가오는 공은 화면에서 점점 빨라지므로 넉넉히
  if (B.y[0] < A.y[m - 1] - 0.12 || B.y[0] > A.y[m - 1] + vya * gap + 0.05) return null; // 튄 뒤 자리는 끊긴 자리 높이 언저리여야 한다
  let t = (B.y[0] - A.y[m - 1] + vya * A.t[m - 1] - vyb * B.t[0]) / (vya - vyb);
  t = Math.min(B.t[0], Math.max(A.t[m - 1], t));
  return { t, x: A.x[m - 1] + vxa * (t - A.t[m - 1]), y: A.y[m - 1] + vya * (t - A.t[m - 1]), kink: vya - vyb, u: Math.max(0.03, gap / 2), gap: true };
}

// 소리와 합치기: 영상이 "이 언저리에서 튀었다"고 본 자리(±u)에서만 약한 소리를 찾아 바운드 시각을 소리 칸(2.7ms)까지 좁힌다.
// 소리만으로는 바운드를 가릴 수 없지만(옆 코트·발소리와 구별 안 됨), 영상이 0.1초 안으로 짚어 주면 그 안의 소리는 믿을 만하다.
// lag: 이 기기에서 소리가 영상보다 늦게 적히는 정도(타구음−영상 임팩트의 가운데 값). 없으면 0
export const BSND = { db: 15, rise: 4, pad: 0.04, umax: 0.1 };
export function fuseSound(ev, snd, lag = 0) {
  if (!snd || !snd.env || snd.env.length < 200) return ev;
  const { env, hop, t0 } = snd, n = env.length;
  const smp = []; for (let i = 0; i < n; i += 7) smp.push(env[i]);
  smp.sort(); const floor = Math.max(smp[smp.length >> 1], 1e-6);
  const L = Number.isFinite(lag) ? lag : 0;
  for (const e of ev) {
    const b = e && e.bounce;
    if (!b || (b.u || 0.05) > BSND.umax) continue; // 영상이 0.1초 안으로 짚지 못한 자리는 소리로 좁히지 않는다(아무 소리나 걸린다)
    const u = (b.u || 0.05) + BSND.pad;
    const a = Math.max(1, Math.round((b.tv + L - u - t0) / hop)), z = Math.min(n - 2, Math.round((b.tv + L + u - t0) / hop));
    let best = -1;
    for (let i = a; i <= z; i++) if (best < 0 || env[i] > env[best]) best = i;
    if (best < 0) continue;
    const p0 = Math.max(0, best - Math.round(0.06 / hop)), p1 = Math.max(0, best - Math.round(0.012 / hop));
    let sum = 0; for (let k = p0; k < p1; k++) sum += env[k];
    const before = p1 > p0 ? sum / (p1 - p0) : floor;
    const db = 20 * Math.log10(env[best] / floor), rise = env[best] / (before + floor * 0.5);
    if (db < BSND.db || rise < BSND.rise || best === a || best === z) continue; // 창 가장자리의 꼭짓점은 창 밖 소리의 자락일 수 있다
    let on = best; while (on > a && env[on - 1] >= env[best] * 0.5) on--;
    b.t = t0 + on * hop - L; b.src = 'video+sound'; b.db = db;
    if (Number.isFinite(e.tI)) b.before = e.tI - b.t;
  }
  return ev;
}

export function ballEvents(swings, fr, tracks, hand = 'R') {
  const dW = hand === 'R' ? 16 : 15;
  return swings.map((s) => {
    // 실시간은 최근 구간만 분석하므로 스윙의 장면 번호가 전체 기록과 다를 수 있다. 시각으로 다시 찾는다
    let iI = s.iI;
    if (!(Math.abs(fr.t[iI] - s.tI) < 0.002)) { iI = fr.t.length - 1; while (iI > 0 && fr.t[iI] > s.tI + 0.001) iI--; }
    const lm = fr.lm[iI];
    const out = { seen: false, bounce: null, contact: null };
    if (!lm || !tracks.length) return out;
    const asp = tracks[0].asp, tI = Number.isFinite(s.tHit) ? s.tHit : s.tI;
    const wx = lm[dW * 4] * asp, wy = lm[dW * 4 + 1];
    // 몸 크기: 어깨 가운데에서 발목 가운데까지의 화면 길이
    const sh = (lm[11 * 4 + 1] + lm[12 * 4 + 1]) / 2, an = (lm[27 * 4 + 1] + lm[28 * 4 + 1]) / 2;
    const body = Math.max(0.08, Math.abs(an - sh));
    const cx = (lm[23 * 4] + lm[24 * 4]) / 2 * asp, cy = (lm[23 * 4 + 1] + lm[24 * 4 + 1]) / 2;
    // 들어오는 공: 임팩트 직전에 손 둘레로 다가온 궤적. 라켓 길이만큼 손에서 떨어져 맞으므로 몸 크기의 1.2배까지 본다.
    // 공이 몸·광고판에 가려 임팩트 전에 끊기는 일이 많아, 끊긴 자리에서 가던 대로 이어 간 자리도 함께 본다(0.6초 전까지).
    let inc = null, incD = Infinity;
    for (const tr of tracks) {
      const m = tr.t.length;
      if (tr.t[0] > tI - 0.15 || tr.t[m - 1] < tI - 0.6) continue;
      let k = m - 1; while (k > 0 && tr.t[k] > tI + 0.03) k--;
      if (k < 3 || tr.t[k] < tI - 0.6) continue;
      const d1 = Math.hypot(tr.x[k] - wx, tr.y[k] - wy) / body;
      const d0 = tr.t[k] - tr.t[k - 2], gap = Math.max(0, tI - tr.t[k]);
      const ex = tr.x[k] + (tr.x[k] - tr.x[k - 2]) / d0 * gap, ey = tr.y[k] + (tr.y[k] - tr.y[k - 2]) / d0 * gap;
      const d = Math.min(d1, Math.hypot(ex - wx, ey - wy) / body + gap); // 멀리서 이어 간 것일수록 덜 믿는다
      // 그 전에는 더 멀리 있었어야 한다(다가온 공)
      let far = 0; for (let i = 0; i <= k; i++) { const dd = Math.hypot(tr.x[i] - wx, tr.y[i] - wy) / body; if (dd > far) far = dd; }
      if (d < 1.2 && far > d1 + 0.5 && d < incD) { incD = d; inc = { tr, k }; }
    }
    if (!inc) return out;
    out.seen = true;
    const { tr, k } = inc;
    // 타점: 임팩트 시각의 공 위치를 몸 기준으로. 가로는 몸 가운데에서 치는 손 쪽으로 +, 세로는 엉덩이 높이에서 위로 + (몸 크기 단위)
    const p = trackAt(tr, tI) || [tr.x[k], tr.y[k]];
    // 임팩트 0.12초 안까지 공이 보였을 때만 타점 위치를 낸다. 가로는 몸 가운데에서 치는 손 쪽으로 +
    out.contact = tr.t[k] >= tI - 0.12 ? { side: (p[0] - cx) / body * (wx >= cx ? 1 : -1), up: (cy - p[1]) / body, gap: incD, dt: tr.t[k] - tI } : null;
    out.lost = tI - tr.t[k];
    // 바운드: 임팩트 0.12~1.3초 전의 꺾임 가운데 임팩트에 가장 가까운 것
    // 궤적 안의 꺾임과, 이 궤적이 끊긴 앞·뒤 자리의 바운드를 함께 본다
    const bs = bouncesOf(tr);
    for (const o of tracks) {
      if (o === tr) continue;
      const g = o.t[o.t.length - 1] < tr.t[0] ? gapBounce(o, tr) : o.t[0] > tr.t[k] && o.t[0] < tI ? gapBounce(tr, o) : null;
      if (g) bs.push(g);
    }
    const b = bs.filter((x) => x.t < tI - 0.12 && x.t > tI - 1.3).sort((p1, p2) => p2.t - p1.t)[0];
    out.tI = tI;
    if (b) out.bounce = { t: b.t, tv: b.t, x: b.x, y: b.y, kink: b.kink, u: b.u || 0.05, src: 'video', before: tI - b.t };
    out.len = k + 1; out.from = tr.t[0]; out.path = tr; // path: 화면에 궤적을 그릴 때 쓴다
    return out;
  });
}
