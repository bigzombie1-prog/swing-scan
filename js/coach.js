// 음성 코치: 실시간 촬영 중 스윙이 끝날 때마다 한 문장으로 말해 준다 (이어폰으로 듣는 용도).
// 브라우저에 들어 있는 음성 합성을 쓰므로 인터넷이 없어도 되고, 소리는 기기 밖으로 나가지 않는다.

import { STROKES } from './strokes.js';
import { LEVELS } from './standards.js';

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
    u.rate = 1.15; u.pitch = 1; u.volume = 1;
    setTimeout(() => synth.speak(u), 60); // 끊은 직후 바로 말하면 묻히는 브라우저가 있다
  } catch (e) { /* 소리가 안 나도 분석은 계속한다 */ }
}
export function hush() { if (voiceSupported) try { synth.cancel(); } catch (e) { /* 무시 */ } }

const NAME = { forehand: '포핸드', backhand: '백핸드', serve: '서브' };
const plain = (t) => t.replace(/\s*→\s*/g, '. ').replace(/\s*·\s*/g, ', ');

// 스윙 하나에 대한 한 문장. prev: 같은 동작의 바로 앞 스윙(없으면 null), an: 그 시점의 분석 결과
// 자세 항목(어깨 회전·꼬임·팔꿈치·피니시)을 먼저 말하고, 자세가 다 좋을 때만 속도를 말한다.
// 속도 점수는 "그날 가장 빠른 스윙"과 견준 값이라 치는 도중에는 계속 바뀌기 때문이다.
export function coachLine(s, prev, an) {
  if (!s || s.lowConf || !Number.isFinite(s.score)) return null;
  // 몸이 거의 돌지 않은 움직임(준비 동작·공 줍기)은 스윙으로 잡혔더라도 말하지 않는다. 측정한 초보자 스윙도 47° 이상은 돌았다.
  if (s.stroke !== 'serve' && an.cfg.key !== 'serve' && Number.isFinite(s.take) && s.take < 35) return null;
  const mixed = !!an.cfg.mixed, cfg = mixed ? STROKES[s.stroke] : an.cfg;
  const head = `${mixed && NAME[s.stroke] ? NAME[s.stroke] + ' ' : ''}${s.score}점.`;
  const weak = s.checks.filter((c) => !c.hidden && c.score < 0.8 && c.key !== 'speed').sort((x, y) => (1 - y.score) * y.weight - (1 - x.score) * x.weight)[0];
  if (!weak) return s.checks.some((c) => c.key === 'speed' && !c.hidden && c.score < 0.8) ? `${head} 자세 좋아요. 끝까지 더 빠르게.` : `${head} 좋아요, 그대로.`;
  const before = prev ? prev.checks.find((c) => c.key === weak.key) : null;
  if (before && before.score < 0.8 && weak.score > before.score + 0.1) return `${head} 좋아지고 있어요. ${weak.short || '그 부분'} 조금만 더.`;
  const def = cfg.checks.find((c) => c.key === weak.key);
  return `${head} ${plain(def.tip(s, an.hand))}`;
}

// 촬영을 마칠 때의 한마디
export function closingLine(an) {
  if (!an || !an.summary || !an.swings.length) return '수고했어요.';
  const hw = an.summary.homework && an.summary.homework[0];
  return `수고했어요. ${an.swings.length}개, ${LEVELS[an.level] ? LEVELS[an.level].name + ' 기준 ' : ''}평균 ${an.summary.avg}점.${hw ? ' 다음엔 ' + plain(hw) + '.' : ''}`;
}
