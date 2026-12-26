// 세로 1080×1920 한 장에 점수판(위)과 뼈대 영상(아래)을 그린다. 화면 표시와 영상 내보내기가 같은 그림을 쓴다.
import { stateAt, indexAt } from './metrics.js';
import { LEVELS } from './standards.js';

export const W = 1080, H = 1920, PANEL_H = 820;
const C = {
  bg: '#0b1d1e', panel: '#15302f', pill: '#17302f', line: '#27504d', gold: '#d9b45a', text: '#f2f4f0', muted: '#8ea3a0',
  dim: '#4d6663', good: '#7ed58f', warn: '#f0b23a', bad: '#f05a78', blue: '#8fb4ff', bar: '#54706f', ink: '#10201f',
};
const FONT = `Pretendard, "Noto Sans KR", "Malgun Gothic", "Apple SD Gothic Neo", sans-serif`;
const colorOf = (k) => C[k] || C.muted;

function T(ctx, str, x, y, size, color, weight = 500, align = 'left') {
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(str, x, y);
}
function box(ctx, x, y, w, h, r, fill, stroke, lw = 3) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
}

const PHASES = ['준비', '테이크백', '임팩트', '피니시'];
const BONES = [[11, 12, 1], [11, 23, 1], [12, 24, 1], [23, 24, 1], [11, 13], [13, 15], [12, 14], [14, 16], [23, 25], [25, 27], [24, 26], [26, 28]];

function flowOf(an) {
  if (an._flow) return an._flow;
  const { S, cfg } = an, f = new Float64Array(S.n);
  let m = 1e-6, sm = 1e-6;
  for (let i = 0; i < S.n; i++) {
    f[i] = cfg.flow(S, i);
    if (Number.isFinite(f[i])) m = Math.max(m, Math.abs(f[i]));
    if (Number.isFinite(S.speed[i])) sm = Math.max(sm, S.speed[i]);
  }
  an._flow = { f, m, sm };
  return an._flow;
}

function drawPanel(ctx, st) {
  const { an, time, live, target } = st;
  const { cfg, S, swings } = an;
  const cur = stateAt(an, time);
  const { s, i } = cur;
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, W, PANEL_H);

  // 머리줄
  // 섞인 영상에서는 지금 스윙이 포핸드인지 백핸드인지를 제목으로 보여 준다
  T(ctx, cfg.mixed && s && s.stroke ? s.stroke.toUpperCase() : cfg.title, 44, 92, 66, C.text, 800);
  const total = live ? Math.max(target || 0, swings.length) : swings.length;
  const numTxt = live && st.waitBody ? '전신 확인 중' : live && !s ? '스윙 대기 중' : live && !target ? `스윙 ${s ? s.n : 0}개째` : `스윙 ${s ? s.n : 0} / ${total}`;
  T(ctx, `${an.quality && an.quality.view ? `${an.quality.view}에서 촬영` : cfg.camera} · ${numTxt} · ${LEVELS[an.level].name} 기준`, 46, 134, 25, C.muted, 500);
  if (cur.scored) {
    T(ctx, String(s.score), 600, 104, 96, C.gold, 800, 'right');
    T(ctx, '/100', 606, 104, 28, C.gold, 600);
    if (s.lowConf) T(ctx, '신뢰도 낮음', 600, 138, 22, C.warn, 600, 'right');
  } else {
    T(ctx, '· ·', 600, 92, 60, C.dim, 800, 'right');
    T(ctx, '/100', 606, 104, 28, C.dim, 600);
  }
  const sp = S.n ? S.speed[i] : NaN;
  T(ctx, Number.isFinite(sp) ? sp.toFixed(1) : '0.0', 900, 104, 96, C.text, 800, 'right');
  T(ctx, 'm/s', 910, 104, 30, C.muted, 600);
  T(ctx, '손목 속도 (추정)', 1036, 138, 22, C.gold, 600, 'right');

  // 단계
  PHASES.forEach((p, k) => {
    const on = !!s && cur.phase === k;
    box(ctx, 44 + k * 134, 160, 126, 46, 9, on ? C.gold : C.pill);
    T(ctx, p, 44 + k * 134 + 63, 192, 25, on ? C.ink : C.muted, on ? 700 : 500, 'center');
  });

  // 스윙 칸
  const page = cur.k >= 0 ? Math.floor(cur.k / 6) : 0;
  for (let j = 0; j < 6; j++) {
    const idx = page * 6 + j, sw = swings[idx], x = 44 + j * 90;
    const here = idx === cur.k;
    box(ctx, x, 222, 84, 82, 9, C.pill, here ? C.gold : null);
    if (!sw && idx >= total) continue;
    T(ctx, String(idx + 1), x + 9, 247, 19, C.muted, 500);
    if (sw && time >= sw.tScore) {
      T(ctx, String(sw.score), x + 74, 284, 36, C.text, 700, 'right');
      sw.checks.forEach((c, q) => { ctx.fillStyle = colorOf(c.color); ctx.fillRect(x + 10 + q * 13, 292, 10, 5); });
    } else T(ctx, '–', x + 74, 282, 26, C.dim, 500, 'right');
  }

  // 흐름 그래프
  T(ctx, cfg.flowTitle, 46, 340, 25, C.text, 700);
  T(ctx, cfg.flowHint, 582, 340, 20, C.muted, 500, 'right');
  const gx = 44, gy = 352, gw = 540, gh = 190;
  box(ctx, gx, gy, gw, gh, 6, C.panel);
  ctx.strokeStyle = C.line; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(gx, gy + gh / 2); ctx.lineTo(gx + gw, gy + gh / 2); ctx.stroke();
  if (S.n > 2) {
    const { f, m, sm } = flowOf(an);
    const tA = live ? Math.max(S.t[0], time - 14) : S.t[0];
    const tB = live ? Math.max(time, tA + 14) : S.t[S.n - 1];
    const X = (t) => gx + ((t - tA) / (tB - tA)) * gw;
    const Y = (v) => gy + gh / 2 - (v / m) * (gh / 2 - 18);
    const path = (tEnd, color, lw) => {
      ctx.beginPath();
      let pen = false;
      for (let px = 0; px <= gw; px += 2) {
        const t = tA + (px / gw) * (tB - tA);
        if (t > tEnd) break;
        const v = f[indexAt(S.t, t)];
        if (!Number.isFinite(v)) { pen = false; continue; }
        if (pen) ctx.lineTo(gx + px, Y(v)); else { ctx.moveTo(gx + px, Y(v)); pen = true; }
      }
      ctx.strokeStyle = color; ctx.lineWidth = lw; ctx.lineJoin = 'round'; ctx.stroke();
    };
    ctx.save(); ctx.beginPath(); ctx.rect(gx, gy, gw, gh); ctx.clip();
    if (!live) path(tB, 'rgba(160,190,186,0.28)', 3);
    path(time, C.gold, 4);
    const cx = X(Math.min(time, tB));
    ctx.strokeStyle = C.text; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(cx, gy); ctx.lineTo(cx, gy + gh); ctx.stroke();
    const fv = f[i];
    if (Number.isFinite(fv)) { ctx.fillStyle = C.gold; ctx.beginPath(); ctx.arc(cx, Y(fv), 8, 0, 7); ctx.fill(); }
    ctx.fillStyle = C.bad;
    for (const sw of swings) {
      if (sw.tI > time || sw.tI < tA) continue;
      const mx = X(sw.tI);
      ctx.beginPath(); ctx.moveTo(mx - 7, gy + gh - 16); ctx.lineTo(mx + 7, gy + gh - 16); ctx.lineTo(mx, gy + gh - 5); ctx.fill();
    }
    ctx.restore();
    // 속도 막대
    ctx.fillStyle = C.gold;
    for (let px = 0; px <= gw; px += 4) {
      const t = tA + (px / gw) * (tB - tA);
      if (t > time) break;
      const v = S.speed[indexAt(S.t, t)];
      if (Number.isFinite(v)) { const h = Math.max(1, (v / sm) * 34); ctx.fillRect(gx + px, 590 - h, 3, h); }
    }
  }
  T(ctx, 'm/s', 44, 612, 16, C.muted, 500);

  // 한 줄 코칭
  if (cur.scored) {
    box(ctx, 44, 620, 548, 70, 10, colorOf(s.tip.color));
    let size = 26;
    ctx.font = `700 ${size}px ${FONT}`;
    while (ctx.measureText(s.tip.text).width > 520 && size > 16) { size -= 1; ctx.font = `700 ${size}px ${FONT}`; }
    T(ctx, s.tip.text, 318, 664, size, C.ink, 700, 'center');
  } else {
    box(ctx, 44, 620, 548, 70, 10, C.panel);
    T(ctx, s ? '스윙 분석 중···' : live && st.waitBody ? '머리부터 발까지 보이게 서 주세요' : live ? '스윙을 기다리는 중···' : '준비', 318, 664, 24, C.muted, 500, 'center');
  }

  // 스윙 수치
  T(ctx, s ? `스윙 ${s.n} 수치` : '스윙 수치', 46, 730, 23, C.text, 700);
  cfg.stats.forEach((d, k) => {
    const x = 46 + k * 199;
    T(ctx, d.label, x, 762, 19, C.muted, 500);
    const shown = s && time >= (k === 0 ? s.checks[0].at : s.checks[2].at);
    T(ctx, shown ? d.text(s) : '· · ·', x, 798, 31, C.text, 700);
  });

  // 실시간 수치
  T(ctx, 'LIVE', 630, 340, 25, C.gold, 700);
  cfg.live.forEach((r, k) => {
    const y = 384 + k * 42;
    ctx.fillStyle = r.blue ? C.blue : C.gold;
    ctx.beginPath(); ctx.arc(645, y - 9, 15, 0, 7); ctx.fill();
    T(ctx, String(r.n), 645, y - 1, 20, C.ink, 700, 'center');
    T(ctx, r.label, 672, y, 27, C.text, 500);
    T(ctx, S.n ? r.text(S, i, cur.phase) : '–', 1036, y, 30, r.blue ? C.blue : C.gold, 700, 'right');
  });

  // 체크
  T(ctx, s ? `스윙 ${s.n} 체크` : '스윙 체크', 630, 566, 24, C.text, 700);
  T(ctx, '채점', 1036, 566, 19, C.muted, 500, 'right');
  const rows = s ? s.checks : cfg.checks.map((c) => ({ label: c.label(an.hand), at: Infinity }));
  rows.forEach((c, k) => {
    const y = 604 + k * (rows.length > 5 ? 30 : 34), on = time >= c.at;
    ctx.fillStyle = on ? colorOf(c.color) : C.dim;
    ctx.fillRect(630, y - 16, 16, 16);
    T(ctx, c.label, 658, y, 22, on ? C.text : C.dim, 500);
    T(ctx, on ? c.text : '대기', 1036, y, 22, on ? colorOf(c.color) : C.dim, 700, 'right');
  });
  T(ctx, 'SWING SCAN', 1036, 800, 20, C.gold, 700, 'right');
}

const bgCv = document.createElement('canvas');
const bgCtx = bgCv.getContext('2d');
function fitRect(sw, sh, dx, dy, dw, dh, cover) {
  const k = cover ? Math.max(dw / sw, dh / sh) : Math.min(dw / sw, dh / sh);
  const w = sw * k, h = sh * k;
  return [dx + (dw - w) / 2, dy + (dh - h) / 2, w, h];
}

export function drawVideo(ctx, st, R = { x: 0, y: PANEL_H, w: W, h: H - PANEL_H }) {
  const { an, fr, time, source, srcW, srcH, mirror } = st;
  const y0 = R.y;
  ctx.fillStyle = '#060d0d';
  ctx.fillRect(R.x, R.y, R.w, R.h);
  if (!source || !srcW) return;
  ctx.save();
  ctx.beginPath(); ctx.rect(R.x, R.y, R.w, R.h); ctx.clip();
  const drawSrc = (r) => {
    if (mirror) { ctx.save(); ctx.translate(r[0] * 2 + r[2], 0); ctx.scale(-1, 1); ctx.drawImage(source, r[0], r[1], r[2], r[3]); ctx.restore(); }
    else ctx.drawImage(source, r[0], r[1], r[2], r[3]);
  };
  const r = fitRect(srcW, srcH, R.x, R.y, R.w, R.h, false);
  try {
    if (r[2] < R.w - 4 || r[3] < R.h - 4) {
      // 작은 그림으로 줄였다 키워 흐린 배경을 만든다 (필터보다 훨씬 가볍다)
      const bw = 40, bh = Math.max(8, Math.round((40 * srcH) / srcW));
      if (bgCv.width !== bw || bgCv.height !== bh) { bgCv.width = bw; bgCv.height = bh; }
      bgCtx.drawImage(source, 0, 0, bw, bh);
      const c = fitRect(srcW, srcH, R.x, R.y, R.w, R.h, true);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bgCv, c[0], c[1], c[2], c[3]);
      ctx.fillStyle = 'rgba(6,13,13,0.58)';
      ctx.fillRect(R.x, R.y, R.w, R.h);
    }
    drawSrc(r);
  } catch (e) { /* 아직 그릴 장면이 없음 */ }

  // 뼈대
  let i = indexAt(fr.t, time);
  if (i >= 0 && i + 1 < fr.t.length && fr.t[i + 1] - time < time - fr.t[i]) i += 1;
  const lm = i >= 0 ? fr.lm[i] : null;
  if (lm && st.skeleton !== false) {
    const px = (j) => (mirror ? r[0] + (1 - lm[j * 4]) * r[2] : r[0] + lm[j * 4] * r[2]);
    const py = (j) => r[1] + lm[j * 4 + 1] * r[3];
    const u = Math.max(3, r[3] / 260);
    ctx.lineCap = 'round';
    for (const [a, b, torso] of BONES) {
      if (lm[a * 4 + 3] < 0.3 || lm[b * 4 + 3] < 0.3) continue;
      ctx.strokeStyle = torso ? 'rgba(232,196,104,0.95)' : 'rgba(255,255,255,0.92)';
      ctx.lineWidth = u;
      ctx.beginPath(); ctx.moveTo(px(a), py(a)); ctx.lineTo(px(b), py(b)); ctx.stroke();
    }
    for (const j of [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]) {
      if (lm[j * 4 + 3] < 0.3) continue;
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(px(j), py(j), u * 0.9, 0, 7); ctx.fill();
    }
    const { dS, dH, dE } = an.S.ids;
    [[dS, '1', C.gold], [dH, '2', C.gold], [dE, '4', C.blue]].forEach(([j, n, col]) => {
      ctx.fillStyle = col; ctx.beginPath(); ctx.arc(px(j), py(j), u * 2.4, 0, 7); ctx.fill();
      T(ctx, n, px(j), py(j) + u * 1.3, u * 3.4, C.ink, 800, 'center');
    });
  }
  // 공 궤적: 지금 보고 있는 스윙으로 들어온 공이 지나온 자리(노란 점)와 바운드 자리(빨간 고리). 임팩트 조금 뒤까지 보여 준다
  if (an && an.swings && st.ballTrail !== false) {
    for (const s of an.swings) {
      const e = s.ball, tr = e && e.path;
      if (!tr || time < tr.t[0] || time > e.tI + 0.35) continue;
      const bx = (x) => (mirror ? r[0] + (1 - x / tr.asp) * r[2] : r[0] + (x / tr.asp) * r[2]), by = (y) => r[1] + y * r[3];
      const u = Math.max(2.5, r[3] / 300);
      for (let k = 0; k < tr.t.length && tr.t[k] <= Math.min(time, e.tI) + 0.001; k++) {
        ctx.fillStyle = e.bounce && tr.t[k] > e.bounce.t ? 'rgba(120,220,255,0.95)' : 'rgba(255,226,74,0.95)';
        ctx.beginPath(); ctx.arc(bx(tr.x[k]), by(tr.y[k]), u, 0, 7); ctx.fill();
      }
      if (e.bounce && time >= e.bounce.t) {
        ctx.strokeStyle = '#ff5a4d'; ctx.lineWidth = u * 0.9;
        ctx.beginPath(); ctx.arc(bx(e.bounce.x), by(e.bounce.y), u * 3.6, 0, 7); ctx.stroke();
      }
    }
  }
  if (st.caption) {
    ctx.fillStyle = 'rgba(8,24,24,0.82)';
    ctx.fillRect(110, y0 + 18, W - 220, 78);
    T(ctx, st.caption, W / 2, y0 + 70, 38, C.text, 700, 'center');
  }
  ctx.restore();
}

export function drawScan(ctx, st) {
  drawPanel(ctx, st);
  drawVideo(ctx, st);
}

export function drawResult(ctx, an) {
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, W, H);
  const { cfg, swings, summary } = an;
  if (!summary) {
    T(ctx, '스윙을 찾지 못했습니다', W / 2, 760, 54, C.text, 700, 'center');
    T(ctx, '전신이 보이게, 2~4m 거리에서 정면으로 찍어 주세요', W / 2, 840, 30, C.muted, 500, 'center');
    T(ctx, '오른손·왼손, 동작 종류 설정도 확인해 보세요', W / 2, 890, 30, C.muted, 500, 'center');
    T(ctx, 'SWING SCAN', W / 2, 1750, 28, C.gold, 700, 'center');
    return;
  }
  const nB = swings.filter((x) => x.stroke === 'backhand').length;
  T(ctx, cfg.mixed ? `포핸드 ${swings.length - nB} · 백핸드 ${nB}개 결과` : `${cfg.title} 스윙 ${swings.length}개 결과`, W / 2, 196, 50, C.text, 700, 'center');
  T(ctx, `평균 ${summary.avg}점`, W / 2, 284, 68, C.gold, 800, 'center');
  const shown = swings.slice(0, 12), n = shown.length;
  const area = 790, gap = n > 8 ? 14 : 24, bw = Math.min(112, (area - gap * (n - 1)) / n);
  const x0 = (W - (bw * n + gap * (n - 1))) / 2, base = 820;
  shown.forEach((s, k) => {
    const h = Math.max(50, ((s.score - 35) / 65) * 400), x = x0 + k * (bw + gap);
    box(ctx, x, base - h, bw, h, 8, k === summary.bestIdx ? C.gold : C.bar);
    T(ctx, String(s.score), x + bw / 2, base - h - 16, n > 8 ? 28 : 36, C.text, 700, 'center');
    T(ctx, `${s.n}회`, x + bw / 2, base + 44, n > 8 ? 22 : 27, C.muted, 500, 'center');
  });
  const mkFound = (summary.mistakes || []).find((x) => x.found); // 채점 항목은 다 좋아도 실수 점검에서 잡힌 것이 있으면 그것을 적는다
  const weakTxt = summary.weak.length ? `가장 아쉬운 점: ${summary.weak[0].short}` : mkFound ? `고칠 점: ${mkFound.title}` : '큰 약점 없음';
  T(ctx, `최고 ${summary.bestIdx + 1}회차 ${summary.best}점 · ${weakTxt}`, W / 2, 958, 30, C.text, 500, 'center');
  // 스윙이 3개보다 적으면 단계를 정하지 못해 가장 낮은 단계 기준으로 채점된다. 높은 점수가 실력으로 읽히지 않게 그 사실을 적는다.
  T(ctx, an.ladder && an.ladder.auto && an.swings.length < 3 ? `스윙 3개부터 단계를 정합니다 · 지금은 ${LEVELS[an.level].name} 기준` : `${LEVELS[an.level].name} 기준 채점`, W / 2, 1004, 24, C.muted, 500, 'center');
  T(ctx, '다음 훈련 숙제', 140, 1082, 34, C.gold, 700);
  summary.homework.forEach((hw, k) => {
    let size = 32;
    const str = `${'①②③'[k]} ${hw}`;
    ctx.font = `500 ${size}px ${FONT}`;
    while (ctx.measureText(str).width > 800 && size > 20) { size -= 1; ctx.font = `500 ${size}px ${FONT}`; }
    T(ctx, str, 140, 1148 + k * 66, size, C.text, 500);
  });
  box(ctx, 140, 1400, 800, 110, 14, C.gold);
  T(ctx, '숫자로 보고, 연습으로 고친다', W / 2, 1470, 40, C.ink, 800, 'center');
  T(ctx, '카메라 1대 추정치 · 정밀 장비와 오차가 있을 수 있습니다', W / 2, 1596, 24, C.muted, 500, 'center');
  T(ctx, 'SWING SCAN', W / 2, 1750, 28, C.gold, 700, 'center');
  T(ctx, new Date().toLocaleDateString('ko-KR'), W / 2, 1796, 24, C.text, 500, 'center');
}

export function drawIdle(ctx, title, lines) {
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, W, H);
  T(ctx, 'SWING SCAN', W / 2, 560, 84, C.text, 800, 'center');
  T(ctx, title, W / 2, 640, 36, C.gold, 600, 'center');
  lines.forEach((l, k) => T(ctx, l, W / 2, 800 + k * 62, 30, C.muted, 500, 'center'));
}

// found: 분석 중에 먼저 찾은 스윙 { swings, avg, line } (없으면 진행 표시만)
export function drawProgress(ctx, ratio, label, found) {
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, W, H);
  if (found && found.swings.length) {
    const sw = found.swings, show = sw.slice(-12), per = 6, bw = 150, bh = 120, gap = 16, x0 = (W - (per * bw + (per - 1) * gap)) / 2;
    T(ctx, `먼저 찾은 스윙 ${sw.length}개${found.avg != null ? ` · 평균 ${found.avg}점` : ''}`, W / 2, 300, 40, C.text, 700, 'center');
    if (found.line) T(ctx, `${sw.length}회 · ${found.line}`, W / 2, 380, 44, C.gold, 700, 'center');
    show.forEach((s, i) => {
      const x = x0 + (i % per) * (bw + gap), y = 440 + Math.floor(i / per) * (bh + gap), last = i === show.length - 1;
      box(ctx, x, y, bw, bh, 18, C.panel, last ? C.gold : null);
      T(ctx, `${s.n}회${s.stroke ? (s.stroke === 'backhand' ? ' 백' : s.stroke === 'serve' ? ' 서브' : ' 포') : ''}`, x + bw / 2, y + 40, 26, C.muted, 500, 'center');
      T(ctx, `${s.score}`, x + bw / 2, y + 96, 48, last ? C.gold : C.text, 700, 'center');
    });
    T(ctx, '다 읽으면 점수가 확정됩니다', W / 2, 760, 26, C.muted, 500, 'center');
  }
  T(ctx, label, W / 2, 880, 40, C.text, 700, 'center');
  box(ctx, 190, 940, 700, 22, 11, C.panel);
  if (ratio > 0) box(ctx, 190, 940, Math.max(22, 700 * ratio), 22, 11, C.gold);
  T(ctx, `${Math.round(ratio * 100)}%`, W / 2, 1030, 34, C.gold, 700, 'center');
  T(ctx, '영상은 이 기기 안에서만 분석됩니다', W / 2, 1110, 26, C.muted, 500, 'center');
}
