// 조언 점검 도구. 조언·훈련 문구를 넣거나 고친 뒤 돌린다:  node tools/advice_audit.mjs
// 근거 없는 조언, 다시 쓰면 안 되는 말, 선수 수치와 반대 방향의 기준이 있으면 실패(종료 코드 1)한다. 규칙은 js/theory.js 맨 위.
import { STROKES } from '../js/strokes.js';
import { STANDARDS, LADDER } from '../js/standards.js';
import { findMistakes } from '../js/mistakes.js';
import { THEORY, REFS, BANNED, theoryOf, advisable } from '../js/theory.js';
import { silent, SERVE_CUE } from '../js/coach.js';

const fails = [], notes = [];
const fail = (m) => fails.push(m);
const FITS = ['strong', 'partial', 'weak', 'data'];
const okTheory = (t, where) => {
  if (!t) return fail(`${where}: 이론 근거(theory.js)가 없습니다`);
  if (!t.why || t.why.length < 20) fail(`${where}: '왜 중요한가' 설명이 없습니다`);
  if (!FITS.includes(t.fit)) fail(`${where}: fit 값이 없습니다`);
  if (!t.refs || !t.refs.length) fail(`${where}: 출처가 없습니다`);
  for (const r of t.refs || []) if (!REFS[r]) fail(`${where}: 출처 ${r}가 REFS에 없습니다`);
};
// 문구를 뽑을 때 넣어 볼 스윙 값들 (조건에 따라 문구가 달라지는 항목을 모두 훑는다)
const SAMPLES = [{ elbowImpact: 60, kneeMin: 175 }, { elbowImpact: 140, kneeMin: 140 }, { elbowImpact: 178, kneeMin: 100 }];
const texts = [];
for (const sk of ['forehand', 'backhand', 'serve', 'auto']) {
  const cfg = STROKES[sk], real = sk === 'auto' ? 'forehand' : sk;
  for (const c of cfg.checks) {
    const where = `${cfg.name} · ${c.short}`, t = theoryOf(sk, c.key);
    okTheory(t, where);
    for (const s of SAMPLES) for (const h of ['R', 'L']) { texts.push([where + ' tip', c.tip(s, h)]); if (c.cue) texts.push([where + ' cue', c.cue(s, h)]); }
    texts.push([where + ' cause', c.cause]); c.drills.forEach((d) => texts.push([where + ' 훈련', d]));
    if (!t) continue;
    // 근거가 약한데 점수에 들어가면 이유를 적어 두어야 한다
    if (t.fit === 'weak' && c.weight > 0) { if (!t.scoredAnyway) fail(`${where}: 이론 근거가 약한데 배점 ${c.weight}점이 있습니다(scoredAnyway에 이유를 적거나 배점을 0으로)`); else notes.push(`${where}: 근거 약함 · 배점 ${c.weight}점 유지 (${t.scoredAnyway})`); }
    // 근거가 약한 항목은 숙제·음성으로 나가면 안 된다
    if (t.fit === 'weak' && (advisable(sk, c.key) || !silent(sk, c.key))) fail(`${where}: 이론 근거가 약한 항목이 숙제나 음성으로 나갑니다`);
    // 기준표가 단계가 오를수록 선수 쪽으로 가는가 (조언의 방향 = 선수 수치 방향)
    const std = STANDARDS[real];
    if (std[LADDER[0]][c.key] && (t.dir === 'up' || t.dir === 'down')) {
      const g = LADDER.map((l) => std[l][c.key][1]);
      for (let i = 1; i < g.length; i++) if (t.dir === 'up' ? g[i] < g[i - 1] : g[i] > g[i - 1]) fail(`${where}: 만점 선이 단계가 오를 때 선수 쪽과 반대로 갑니다 (${g.join(' → ')})`);
    }
  }
}
const sw = [{ take: 50, finish: 0, tiltMax: 3, peakSpeed: 3, tossH: 0.7, tossHold: 0.3, overHead: 0.2 }, { take: 60, finish: 0, tiltMax: 4, peakSpeed: 5, tossH: 0.9, tossHold: 0.3, overHead: 0.2 }, { take: 55, finish: 0, tiltMax: 2, peakSpeed: 2, tossH: 0.9, tossHold: 0.3, overHead: 0.2 }];
for (const sk of ['forehand', 'serve']) for (const m of findMistakes(sk, sw, 0.4)) {
  okTheory(THEORY.mistakes[m.key], `흔한 실수 · ${m.title}`);
  texts.push([m.title + ' why', m.why], [m.title + ' tip', m.tip]); m.drills.forEach((d) => texts.push([m.title + ' 훈련', d]));
}
for (const [k, t] of Object.entries(THEORY.voice)) okTheory(t, `음성 · ${k}`);
for (const [k, c] of Object.entries(SERVE_CUE)) texts.push([`음성 · 서브 ${k}`, c]);
for (const [where, txt] of texts) for (const b of BANNED) if (b.re.test(txt || '')) fail(`${where}: 금지 문구 「${txt}」 — ${b.why}`);

console.log(`점검한 문구 ${texts.length}개 · 항목 ${Object.values(STROKES).reduce((a, c) => a + c.checks.length, 0)}개`);
notes.forEach((n) => console.log('  참고:', n));
if (fails.length) { console.log(`실패 ${fails.length}건`); [...new Set(fails)].forEach((f) => console.log('  ✗', f)); process.exit(1); }
console.log('통과: 모든 조언에 이론 근거와 출처가 있고, 금지 문구가 없고, 기준이 선수 쪽으로 갑니다.');
