// 수준 판정: 스윙 하나하나의 몸 움직임(임팩트 0.7초 전~0.6초 뒤, 관절 13개)을 수준이 알려진 공개 영상의 스윙과 견줘
// '중급보다 위인가'의 확률을 내고, 영상 안 스윙들의 평균으로 「고급 이상 / 그 아래 / 판정 보류」를 정한다.
// 학습: 앱이 찾은 스윙 7,956개(영상 357편). 시험: 처음 보는 채널 영상 155편(research/level/PREREG3.md, CHECKLIST.md).
// 값 정의의 기준: research/level/l11_feat.py (newfeats). 모델을 안 불러 두면 judgeLevel은 null을 돌려주고 화면에는 아무것도 나오지 않는다.
import { makeWindow, features, predict, JOINTS } from './shotmodel.js';
const N = 27, DT = 0.05, fin = Number.isFinite;
// 13개 관절 순서: 코, 왼어깨, 오른어깨, 왼팔꿈치, 오른팔꿈치, 왼손목, 오른손목, 왼엉덩이, 오른엉덩이, 왼무릎, 오른무릎, 왼발목, 오른발목
const [NS, LS, RS, LE, RE, LW, RW, LH, RH, LK, RK, LA, RA] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
export function newFeats(W) {
  const P = (q) => { const a = []; for (let j = 0; j < N; j++) a.push([W.x[j * 13 + q], W.y[j * 13 + q]]); return a; };
  const p = Array.from({ length: 13 }, (_, q) => P(q));
  const ser = (fn) => { const a = []; for (let j = 0; j < N; j++) a.push(fn(j)); return a; };
  const ang = (a, b, c) => ser((j) => {
    const ux = p[a][j][0] - p[b][j][0], uy = p[a][j][1] - p[b][j][1], vx = p[c][j][0] - p[b][j][0], vy = p[c][j][1] - p[b][j][1];
    const cs = (ux * vx + uy * vy) / (Math.hypot(ux, uy) * Math.hypot(vx, vy) + 1e-9);
    return Number.isNaN(cs) ? NaN : Math.acos(Math.min(1, Math.max(-1, cs))) * 180 / Math.PI;
  });
  const spd = (q) => { const d = []; for (let j = 0; j < N - 1; j++) d.push(Math.hypot(p[q][j + 1][0] - p[q][j][0], p[q][j + 1][1] - p[q][j][1]) / DT); d.push(d[N - 2]); return d; };
  const mid = (a, b, ax) => (j) => (p[a][j][ax] + p[b][j][ax]) / 2;
  const msx = mid(LS, RS, 0), msy = mid(LS, RS, 1), mhx = mid(LH, RH, 0), mhy = mid(LH, RH, 1);
  const S = [
    spd(RW), spd(LW), spd(RE), spd(RS), spd(RH),
    ang(RS, RE, RW), ang(RE, RS, RH), ang(LS, LE, LW), ang(LE, LS, LH), ang(RH, RK, RA), ang(LH, LK, LA),
    ser((j) => Math.atan2(msx(j) - mhx(j), -(msy(j) - mhy(j))) * 180 / Math.PI),
    ser((j) => Math.atan2(p[RS][j][1] - p[LS][j][1], p[RS][j][0] - p[LS][j][0]) * 180 / Math.PI),
    ser((j) => (p[RS][j][0] - p[LS][j][0]) / (Math.abs(p[RH][j][0] - p[LH][j][0]) + 0.15)),
    ser((j) => p[RH][j][0] - p[LH][j][0]), ser((j) => p[RW][j][0] - p[RS][j][0]), ser((j) => p[RW][j][1] - p[RS][j][1]), ser((j) => p[RW][j][1] - mhy(j)),
    ser((j) => Math.hypot(p[RW][j][0] - p[LW][j][0], p[RW][j][1] - p[LW][j][1])), ser((j) => Math.abs(p[RA][j][0] - p[LA][j][0])), ser((j) => p[NS][j][1] - mhy(j)), ser(mhx), ser(mhy),
  ];
  const out = [];
  for (const s of S) {
    for (let j = 0; j < N; j += 3) out.push(s[j]);
    const v = s.filter(fin);
    if (!v.length) { out.push(NaN, NaN, NaN, 0); } else {
      const mn = Math.min(...v), mx = Math.max(...v); let b = 0, bv = -Infinity; s.forEach((x, i) => { const u = fin(x) ? x : -1e9; if (u > bv) { bv = u; b = i; } });
      out.push(mn, mx, mx - mn, b * DT);
    }
    const d = []; for (let j = 0; j < N - 1; j++) { const x = Math.abs(s[j + 1] - s[j]); if (fin(x)) d.push(x); }
    out.push(d.length ? d.reduce((a, b) => a + b, 0) / d.length : NaN);
  }
  return out.map(Math.fround);
}

let MODEL = null;
export function setLevelModel(m) { MODEL = m && Array.isArray(m.seeds) ? m : null; }
export const levelModelReady = () => !!MODEL;
// 스윙 하나의 세 경계 확률 [초보보다 위, 중급보다 위, 고급보다 위] (씨앗 5개 평균)
export function levelProbs(W) {
  const x = features(W).slice(0, 78).concat(newFeats(W)); const pr = [0, 0, 0];
  for (const sd of MODEL.seeds) for (let b = 0; b < 3; b++) pr[b] += predict(sd[b], x) / MODEL.seeds.length;
  return pr;
}

// 판정 규칙(시험 전에 정해 둔 값): 스윙 8개 이상, 평균이 0.5에서 0.1 넘게 떨어져 있을 때만 판정한다.
export const MIN_SWINGS = 8, BAND = 0.1;
// 시험 결과(화면 문구에 쓰는 숫자): 처음 보는 영상 155편 중 판정을 낸 79편에서 73편이 맞았다. 「고급 이상」 42편 중 40편, 「그 아래」 37편 중 33편.
export const TRIAL = { videos: 155, judged: 79, right: 73, high: [42, 40], low: [37, 33] };

// fr: 장면 기록, an: analyze 결과, ctx: { hand, handBy, stroke }
// 반환: null(모델 없음·서브·화면 비율 모름) 또는 { state: 'high'|'low'|'hold', n, value, why: [{ key, text }] }
export function judgeLevel(fr, an, ctx = {}) {
  const asp = fr.asp ?? fr.ballAsp;
  if (!MODEL || !an || !(asp > 0) || ctx.stroke === 'serve') return null;
  // 스윙 시각: 샷 거르기 모델을 거치기 전의 후보(시험 때와 같은 조건). 없으면 채점한 스윙.
  const ts = an.levelT && an.levelT.length ? an.levelT : an.swings.map((s) => s.tI);
  const key = `${ctx.hand}|${asp.toFixed(4)}|${ts.map((t) => t.toFixed(3)).join(',')}`;
  let pr = fr._lvKey === key ? fr._lvPr : null;
  if (!pr) {
    const xy = (k) => { const a = fr.lm[k]; if (!a) return null; const o = new Array(26); for (let q = 0; q < 13; q++) { o[q * 2] = a[JOINTS[q] * 4]; o[q * 2 + 1] = a[JOINTS[q] * 4 + 1]; } return o; };
    pr = [];
    for (const t of ts) { const W = makeWindow(fr.t, xy, 1000 * asp, 1000, t, ctx.hand || 'R'); if (W) pr.push(levelProbs(W)); }
    fr._lvKey = key; fr._lvPr = pr;
  }
  const n = pr.length, value = n ? pr.reduce((a, p) => a + p[1], 0) / n : NaN;
  // 채점한 스윙(치는 동작이 아닌 움직임·서브를 뺀 것)도 8개는 되어야 한다. 후보만 많고 실제 스윙이 적으면 판정하지 않는다.
  const use = Math.min(n, an.swings.length), why = [];
  if (use < MIN_SWINGS) why.push({ key: 'few', text: use ? `스윙이 ${use}개뿐입니다. ${MIN_SWINGS}개 이상 이어서 찍으면 판정합니다.` : '판정에 쓸 수 있는 스윙이 없습니다. 전신이 보이게 찍어 주세요.' });
  if (ctx.handBy === 'none') why.push({ key: 'hand', text: '치는 손을 확인하지 못했습니다. 손이 반대면 판정이 흔들리므로, 위에서 손을 정해 주시면 다시 판정합니다.' });
  // 앱이 '비스듬한 앞'이라 본 영상도 보류: 눈으로 정면인 13편 중 3편을 앱이 비스듬한 앞으로 봄(l21_view, 2026-12-25)
  if (an.quality && (an.quality.view === '정면' || an.quality.view === '비스듬한 앞')) why.push({ key: 'view', text: '앞쪽에서 찍은 영상입니다. 앞에서 찍은 영상은 시험에서 판정이 잘 맞지 않았습니다. 뒤나 비스듬한 뒤에서 찍어 주세요.' });
  if (an.slowMo) why.push({ key: 'slow', text: '느린 화면(슬로 모션)이나 시범 동작으로 보입니다. 제 속도로 친 영상만 판정합니다.' });
  if (n >= MIN_SWINGS && Math.abs(value - 0.5) < BAND) why.push({ key: 'near', text: '두 수준의 경계에 가깝습니다. 이 구간은 틀릴 때가 많아 판정을 내지 않습니다.' });
  return { state: why.length ? 'hold' : value >= 0.5 ? 'high' : 'low', n, value, why };
}
