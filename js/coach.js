// 음성 코치: 실시간 촬영 중 스윙이 끝날 때마다 한 문장으로 말해 준다 (이어폰으로 듣는 용도).
// 브라우저에 들어 있는 음성 합성을 쓰므로 인터넷이 없어도 되고, 소리는 기기 밖으로 나가지 않는다.

import { STROKES } from './strokes.js';
import { advisable } from './theory.js';

const synth = typeof window !== 'undefined' ? window.speechSynthesis : null;
export const voiceSupported = !!synth && typeof SpeechSynthesisUtterance !== 'undefined';
export const spoken = []; // 말한 문장 기록 (화면 표시·시험용)

let voice = null;
function pickVoice() {
  if (!voiceSupported) return;
  const list = synth.getVoices();
  voice = list.find((v) => /^ko/i.test(v.lang) && v.localService) || list.find((v) => /^ko/i.test(v.lang)) || null;
}
if (voiceSupported) { pickVoice(); synth.addEventListener?.('voiceschanged', pickVoice); }
export const hasKorean = () => !!voice;

// 새 문장이 오면 하던 말을 끊고 새 문장을 말한다 (지난 스윙 이야기보다 방금 스윙이 중요하다)
export function speak(text) {
  if (!text) return;
  spoken.push({ at: Date.now(), text });
  if (!voiceSupported) return;
  try {
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'ko-KR'; if (voice) u.voice = voice;
    u.rate = 1.5; u.pitch = 1; u.volume = 1;
    setTimeout(() => synth.speak(u), 60); // 끊은 직후 바로 말하면 묻히는 브라우저가 있다
  } catch (e) { /* 소리가 안 나도 분석은 계속한다 */ }
}
export function hush() { if (voiceSupported) try { synth.cancel(); } catch (e) { /* 무시 */ } }

// 준비 타이밍: 어깨 회전을 거의 끝낸(80%) 때부터 임팩트까지 남은 시간.
// 공개 영상에서 잰 값은 보통 0.5~0.8초, 아래쪽 10%가 0.25~0.35초였다. 공을 아직 보지 않으므로 "절대 0.3초 미만"이거나
// "내 평소(그때까지 가운데 값)의 60%에 못 미치면서 0.45초 미만"일 때만 늦었다고 본다.
const LATE_ABS = 0.3, LATE_REL = 0.6, LATE_CAP = 0.45;
export const BOUNCE_U = 0.1, BOUNCE_LATE = 0.1;
const leadOf = (s) => (s && s.stroke !== 'serve' && !s.lowConf && s.foot && Number.isFinite(s.foot.lead) && !(s.vis && s.vis.turn < 0.5) && !(s.take < 35) ? s.foot.lead : NaN);
export function prepState(s, an) {
  const lead = leadOf(s);
  if (!Number.isFinite(lead) || an.cfg.key === 'serve') return null;
  const prior = an.swings.filter((x) => x.tI < s.tI).map(leadOf).filter(Number.isFinite).sort((a, b) => a - b);
  const usual = prior.length >= 3 ? prior[prior.length >> 1] : NaN;
  // 공의 바운드가 보였으면 그것이 기준이다: 공이 튈 때까지 어깨 회전을 끝냈는가.
  // 영상이 바운드를 0.1초 안으로 짚었을 때만 쓰고, 회전이 바운드보다 0.1초 넘게 늦게 끝났을 때 늦었다고 본다.
  // (바운드가 또렷이 보인 스윙 24개: 상급·선수는 16개 중 15개가 이 기준을 지켰고, 초·중급은 8개 중 4개가 늦었다)
  const b = s.ball && s.ball.bounce;
  if (b && (b.u || 0) <= BOUNCE_U && Number.isFinite(b.before)) return { lead, usual, late: lead < b.before - BOUNCE_LATE, by: 'bounce', bounce: b.before, margin: lead - b.before };
  const late = lead < LATE_ABS || (Number.isFinite(usual) && lead < usual * LATE_REL && lead < LATE_CAP);
  return { lead, usual, late };
}

// 스윙 하나에 대한 한마디. prev: 같은 동작의 바로 앞 스윙(없으면 null), an: 그 시점의 분석 결과
// 다음 공을 치기 전에 다 들을 수 있게 1초 남짓으로 줄인다: "80점, 어깨 더 돌려요." 샷 이름(포핸드·백핸드·서브)은 말하지 않는다(2026-12-20 사용자 결정).
// 자세 항목(어깨 회전·꼬임·팔꿈치·피니시)을 먼저 보고, 자세가 다 좋을 때만 속도를 말한다.
// 속도 점수는 "그날 가장 빠른 스윙"과 견준 값이라 치는 도중에는 계속 바뀌기 때문이다.
// 말로 짚지 않는 항목. 속도·힘은 그날 최고와 견준 값이라 치는 도중 계속 바뀐다.
// 꼬임(테이크백 때 어깨가 골반보다 더 돈 각도)은 선수도 기준이 +10° 안팎이라 측정 오차(±10°)와 구별되지 않고,
// "골반은 잡아요"라는 말은 '테이크백은 함께 돌고, 스윙은 골반이 먼저'라는 실제 지도와 어긋난다(2026-12-20 사용자 지적). 점수에는 그대로 둔다.
// 이론 근거가 약한 항목(theory.js의 fit: weak, 예: 그라운드 스트로크 팔꿈치 각도)도 말하지 않는다.
const QUIET = new Set(['speed', 'power', 'twist']);
export const silent = (stroke, key) => QUIET.has(key) || !advisable(stroke, key);
// 서브의 토스·타점(2026-12-26): 채점 항목이 아니라 따로 본다. 화면의 실수 점검보다 판정선을 낮춰, 뚜렷할 때만 말한다
// (초당 장수가 적으면 타점이 낮게 재질 수 있어서). 근거: theory.js voice.toss·voice.contact, research/level/l51~l53
export const SERVE_CUE = { tossArm: '토스한 손 더 오래 들어요', lowContact: '더 높은 데서 맞혀요' };
export const serveExtra = (s) => {
  if (!s || s.lowConf) return [];
  const o = [];
  if (s.tossHold < 0.4 || s.tossH < 0.8) o.push('tossArm');
  if (s.overHead < 0.3) o.push('lowContact');
  return o;
};
export function coachLine(s, prev, an) {
  if (!s || s.lowConf || !Number.isFinite(s.score)) return null;
  // 몸이 거의 돌지 않은 움직임(준비 동작·공 줍기)은 스윙으로 잡혔더라도 말하지 않는다. 측정한 초보자 스윙도 47° 이상은 돌았다.
  if (s.stroke !== 'serve' && an.cfg.key !== 'serve' && Number.isFinite(s.take) && s.take < 35) return null;
  const cfg = an.cfg.mixed ? STROKES[s.stroke] : an.cfg;
  const head = `${s.score}점`;
  const say = (msg) => `${head}, ${msg}.`;
  // 준비가 늦으면 자세가 함께 무너지므로 준비를 먼저 말한다. 다만 연달아 늦을 때는 두 번째부터 자세 이야기도 번갈아 한다.
  const prep = prepState(s, an), prepPrev = prev ? prepState(prev, an) : null;
  const mute = (c) => silent(cfg.key, c.key);
  const weak0 = s.checks.some((c) => !c.hidden && c.score < 0.8 && !mute(c));
  if (prep && prep.late && !(prepPrev && prepPrev.late && weak0)) return say(prep.by === 'bounce' ? '바운드 전에 준비' : '준비 더 일찍');
  if (prep && !prep.late && prepPrev && prepPrev.late && !weak0) return say('준비 좋아졌어요');
  // 타점 타이밍(타구음 기준): 소리가 평소보다 일찍 났으면 스윙이 다 나오기 전에 맞은 것(밀린 타점), 늦게 났으면 스윙이 지나간 뒤 맞은 것.
  // 같은 말을 연달아 하지 않게, 바로 앞 스윙에서도 같은 쪽이었으면 자세 이야기로 넘어간다.
  const off = s.timing && s.timing.off, offPrev = prev && prev.timing && prev.timing.off;
  if (off && !(offPrev === off && weak0)) return say(off === 'early' ? '스윙 더 일찍' : '공 더 기다려요');
  const weakOf = (x) => x.checks.filter((c) => !c.hidden && c.score < 0.8 && !mute(c)).sort((p, q) => (1 - q.score) * q.weight - (1 - p.score) * p.weight);
  // 같은 말을 연달아 하지 않는다: 바로 앞 스윙에서도 같은 항목이 가장 약했고 나아지지 않았으면, 이번에는 그다음으로 약한 항목을 말한다.
  const weaks = weakOf(s), prevWeak = prev ? weakOf(prev)[0] : null;
  const same = weaks[0] && prevWeak && prevWeak.key === weaks[0].key && !(weaks[0].score > prevWeak.score + 0.1);
  const weak = same && weaks[1] ? weaks[1] : weaks[0];
  // 서브: 자세 항목이 다 괜찮거나 같은 말을 되풀이할 차례면 토스·타점을 말한다. 바로 앞 서브에서 한 말은 건너뛴다.
  if (cfg.key === 'serve' && (!weak || (same && !weaks[1]))) {
    const ex = serveExtra(s), exPrev = prev ? serveExtra(prev) : [], pick = ex.find((k) => !exPrev.includes(k)) || (weak ? null : ex[0]);
    if (pick) return say(SERVE_CUE[pick]);
  }
  if (!weak) return s.checks.some((c) => (c.key === 'speed' || c.key === 'power') && !c.hidden && c.score < 0.8) ? say('더 빠르게') : say('좋아요');
  const before = prev ? prev.checks.find((c) => c.key === weak.key) : null;
  if (before && before.score < 0.8 && weak.score > before.score + 0.1) return say('좋아졌어요');
  const def = cfg.checks.find((c) => c.key === weak.key);
  return say(def.cue ? def.cue(s, an.hand) : weak.short);
}

// 촬영을 마칠 때의 한마디
export function closingLine(an) {
  if (!an || !an.summary || !an.swings.length) return '수고했어요.';
  const late = an.swings.filter((x) => { const p = prepState(x, an); return p && p.late; }).length;
  const sv = an.cfg.key === 'serve' ? an.swings.map(serveExtra) : [], half = (k) => { const n = sv.filter((x) => x.includes(k)).length; return n >= 2 && n >= an.swings.length * 0.5 ? n : 0; };
  const lowN = half('lowContact'), tossN = half('tossArm');
  return `수고했어요. ${an.swings.length}개, 평균 ${an.summary.avg}점.${late >= 2 && late >= an.swings.length * 0.2 ? ` 준비가 늦은 스윙이 ${late}개 있었어요.` : ''}${lowN ? ` 타점이 낮은 서브가 ${lowN}개 있었어요.` : tossN ? ` 토스한 손을 일찍 내린 서브가 ${tossN}개 있었어요.` : ''}`;
}