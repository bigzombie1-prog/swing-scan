// 동작별 설정: 화면에 보일 항목, 채점 기준, 코칭 문구, 훈련 추천.
// 채점 기준은 standards.js(공개 영상 측정값), 초보자 실수 점검은 mistakes.js에 있다.

export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
// lo에서 0점, hi에서 만점
export const ramp = (x, lo, hi) => (Number.isFinite(x) ? clamp((x - lo) / (hi - lo), 0, 1) : 0);
// a~b 사이 만점, 바깥으로 fall만큼 벗어나면 0점
export const band = (x, a, b, fall) =>
  !Number.isFinite(x) ? 0 : x < a ? clamp(1 - (a - x) / fall, 0, 1) : x > b ? clamp(1 - (x - b) / fall, 0, 1) : 1;

const deg = (v) => (Number.isFinite(v) ? `${Math.round(v)}°` : '–');
const sdeg = (v) => (Number.isFinite(v) ? `${v >= 0 ? '+' : ''}${Math.round(v)}°` : '–');
const pct = (v) => (Number.isFinite(v) ? `${Math.round(v * 100)}%` : '–');
const ox = (v) => (v >= 1 ? 'O' : v >= 0.5 ? '△' : 'X');
const side = (hand, opposite) => ((hand === 'R') !== opposite ? '오른쪽' : '왼쪽');

const speedCheck = {
  key: 'speed', label: () => '속도 꾸준함 (최고 대비)', reveal: 'impact', weight: 20,
  value: (s) => s.speedRatio, text: pct, score: (v, st) => ramp(v, st && st.speed ? st.speed[0] : 0.5, st && st.speed ? st.speed[1] : 0.95), goal: (st) => `${Math.round((st && st.speed ? st.speed[1] : 0.95) * 100)}% 이상`,
  short: '속도 꾸준함',
  tip: () => '가장 빠른 스윙만큼 끝까지 가속해 보세요', cue: () => '끝까지 빠르게',
  cause: '스윙마다 손목 속도가 크게 다릅니다. 같은 공을 같은 세기로 치려 했다면 힘을 쓰는 타이밍이 매번 다르다는 뜻일 수 있습니다. 초보자 영상에서는 속도가 ±17~30%씩 흔들렸고 선수는 ±15%, 코치는 ±6%였습니다.',
  drills: ['힘 70%로 같은 리듬 10개 연속 (하나·둘·셋 소리 내며)', '임팩트 뒤 30cm를 더 밀고 나간다는 느낌으로 가속'],
};

// 스윙 힘: 손목이 가장 빨랐을 때의 속도 그 자체(m/s). 검증 영상 117편에서 수준을 가장 잘 갈랐다(포핸드 순위 상관 0.61).
const mps = (v) => (Number.isFinite(v) ? `${v.toFixed(1)}m/s` : '–');
const powerCheck = {
  key: 'power', label: () => '스윙 힘 (손목 속도)', reveal: 'impact', weight: 30,
  value: (s) => s.peakSpeed, text: mps, score: (v, st) => ramp(v, st.power[0], st.power[1]), goal: (st) => `${st.power[1].toFixed(1)}m/s 이상`,
  short: '스윙 힘',
  tip: () => '팔 힘이 아니라 다리와 몸통 회전으로 라켓을 빠르게', cue: () => '몸통으로 더 빠르게',
  cause: '손목 속도가 이 단계 목표에 못 미칩니다. 다리·몸통 회전이 팔로 이어지지 않거나 스윙을 아끼는 것이 흔한 원인입니다(영상만으로 어느 쪽인지는 가리지 못합니다). 뒤에서 찍은 영상에서 포핸드 손목 속도는 초급 3.5 · 중급 4.0 · 상급 4.5 · 선수 4.6m/s였습니다.',
  drills: ['공 없이 「휙」 소리가 임팩트 지점에서 나도록 빈 스윙 15회', '가벼운 공을 몸통 회전으로 멀리 던지기 10회'],
};

const groundCommon = (isBackhand) => ({
  camera: '정면 촬영',
  flowTitle: '어깨 회전 흐름',
  flowHint: '뒤로 ↓  앞으로 ↑',
  flow: (S, i) => -S.turnS[i],
  live: [
    { n: 1, label: '어깨 회전', text: (S, i) => deg(Math.abs(S.turnS[i])) },
    { n: 2, label: '골반 회전', text: (S, i) => deg(Math.abs(S.turnH[i])) },
    { n: 3, label: '꼬임', text: (S, i, phase) => (phase === 1 || phase === 2 ? sdeg(S.turnS[i] - S.turnH[i]) : '–') },
    { n: 4, label: '팔꿈치', text: (S, i) => deg(S.elbow[i]), blue: true },
  ],
  stats: [
    { label: '테이크백 어깨', text: (s) => deg(s.take) },
    { label: '임팩트 팔꿈치', text: (s) => deg(s.elbowImpact) },
    { label: '최고 손목 속도', text: (s) => (Number.isFinite(s.peakSpeed) ? `${s.peakSpeed.toFixed(1)} m/s` : '–') },
  ],
  checks: [
    {
      key: 'turn', label: () => '어깨 회전 (테이크백)', reveal: 'take', weight: isBackhand ? 25 : 15, short: '어깨 회전',
      value: (s) => s.take, text: deg, score: (v, st) => ramp(v, st.turn[0], st.turn[1]), goal: (st) => `${st.turn[1]}° 이상`,
      tip: () => '테이크백 때 골반과 어깨를 함께 더 돌려 등이 보이게', cue: () => '몸통 더 돌려요',
      cause: '준비 때 몸통이 덜 돌아갑니다. 라켓만 뒤로 빼면 몸통 회전이 빠져 팔로만 치게 됩니다. 초보자 영상에서 가장 흔했던 실수로, 초보자는 47~91°, 선수·코치는 117~121°를 돌렸습니다.',
      drills: ['반대 손으로 라켓 목을 잡고 골반·어깨를 한 덩어리로 돌리는 유닛 턴 20회', '턱이 앞 어깨에 닿을 때까지 돌린 뒤 1초 멈췄다 스윙'],
    },
    {
      // 채점하지 않고 참고로만 보여 준다(weight 0). 공개 영상 108편에서 이 값은 수준과 거의 무관했고(순위 상관 0.13), 점수에서 빼도
      // 점수가 수준을 가르는 정도가 그대로였다(0.498 → 0.497). 선수도 테이크백 때는 골반과 어깨가 거의 함께 돌아 값이 측정 오차(±10°) 안에 있다.
      // '골반이 어깨보다 먼저 도는가'도 재 봤지만 카메라 한 대로는 가려지지 않았다(상관 -0.03).
      key: 'twist', label: () => '골반-어깨 꼬임 (참고)', reveal: 'take', weight: 0, seen: isBackhand ? 10 : 15, short: '골반-어깨 꼬임',
      value: (s) => s.twist, text: sdeg, score: (v, st) => ramp(v, st.twist[0], st.twist[1]), goal: (st) => `${sdeg(st.twist[1])} 이상`,
      tip: () => '테이크백은 골반과 어깨가 함께, 스윙은 골반이 먼저',
      cause: '테이크백 때 어깨가 골반보다 더 돌아간 각도입니다. 꼬임은 준비 때가 아니라 앞으로 스윙하는 도중 골반이 먼저 돌면서 가장 커지고, 카메라 한 대로는 오차가 커서 점수에 넣지 않습니다.',
      drills: ['옆으로 서서 골반과 어깨를 함께 돌려 준비한 뒤, 골반부터 풀며 빈 스윙 15회', '메디신볼을 옆으로 던지기: 골반 먼저, 어깨는 늦게'],
    },
    {
      // 채점하지 않고 참고로만 보여 준다(weight 0, 2026-12-20 사용자 결정). 알맞은 각도는 그립·치는 방식에 따라 달라 정답이 실증되지 않았다(theory.js).
      // 배점을 빼도 통과선 90점에서 단계가 맞는 정도는 그대로였다(검증 74편 51% → 50%). 근거: research/tools/elbow_ladder.mjs
      key: 'elbow', label: () => '임팩트 팔꿈치 각도 (참고)', reveal: 'impact', weight: 0, seen: 5, short: '임팩트 팔꿈치',
      value: (s) => s.elbowImpact, text: deg,
      score: (v, st) => band(v, st.elbow[0], st.elbow[1], 35), goal: (st) => `${st.elbow[0]}~${st.elbow[1]}°`,
      // 알맞은 각도는 그립·치는 방식에 따라 달라 정답이 실증되지 않았다(theory.js: fit weak). 숙제·음성으로 내지 않고 참고로만 보여 준다.
      tip: (s) => (s.elbowImpact < (isBackhand ? 115 : 100) ? '임팩트 때 팔이 많이 접혀요. 타점이 몸에 너무 가깝지 않은지 확인해 보세요' : '팔꿈치 각도는 그립에 따라 달라요. 매번 비슷한지만 보세요'),
      cue: () => '타점 거리 확인',
      cause: '임팩트 때 팔꿈치 각도가 이 단계 영상들의 범위를 벗어났습니다. 다만 알맞은 각도는 그립과 치는 방식에 따라 달라 정답이 없습니다. 크게 접힌 채 맞는다면 타점이 몸에 가깝거나 늦은 것일 수 있습니다.',
      drills: ['앞발 옆에 공을 놓고 그 지점에서 멈추는 임팩트 정지 연습', '벽에서 한 팔 길이만큼 떨어져 타점 거리 익히기'],
    },
    { ...speedCheck, weight: isBackhand ? 25 : 20 },
    { ...powerCheck, weight: isBackhand ? 20 : 30 },
    isBackhand
      ? {
          key: 'finish', label: () => '피니시 손이 어깨 위', reveal: 'finish', weight: 15, short: '피니시',
          value: (s) => s.finish, text: ox, score: (v) => v, goal: () => 'O',
          tip: () => '피니시를 어깨 높이 위까지 끝까지', cue: () => '끝까지 휘둘러요',
          cause: '임팩트 직후 스윙이 멈춥니다. 끝까지 휘두르지 않으면 임팩트 전에 이미 속도를 줄이게 됩니다. 초보자 영상에서는 피니시까지 간 스윙이 13~60%뿐이었고 선수는 81%였습니다.',
          drills: ['피니시 자세에서 2초 멈추기 10회', '낮은 곳에서 높은 곳으로 쓸어 올리는 빈 스윙'],
        }
      : {
          key: 'finish', label: (hand) => `피니시 ${side(hand, true)} 어깨 위`, reveal: 'finish', weight: 15, short: '피니시',
          value: (s) => s.finish, text: ox, score: (v) => v, goal: () => 'O',
          tip: (s, hand) => `피니시를 ${side(hand, true)} 어깨 위까지 끝까지`, cue: () => '끝까지 휘둘러요',
          cause: '임팩트 직후 스윙을 멈추거나 허리 높이에서 끝납니다. 끝까지 휘두르지 않으면 임팩트 전에 이미 속도를 줄이게 됩니다. 초보자 영상에서는 피니시까지 간 스윙이 13~60%뿐이었고 선수는 81%였습니다.',
          drills: ['피니시에서 라켓 끝이 반대쪽 어깨 뒤를 가리킬 때까지 멈추기 10회', '수건 스윙: 수건이 반대쪽 어깨를 감도록'],
        },
  ],
});

const forehand = { key: 'forehand', title: 'FOREHAND', name: '포핸드', sign: 1, ...groundCommon(false) };
const backhand = { key: 'backhand', title: 'BACKHAND', name: '백핸드', sign: -1, ...groundCommon(true) };

// 포핸드·백핸드가 섞인 영상: 스윙마다 어느 쪽인지 가려서 그 동작의 기준으로 채점한다. 표시 틀은 포핸드 것을 쓴다.
const auto = (() => {
  const g = groundCommon(false);
  const fin = g.checks[g.checks.length - 1];
  g.checks[g.checks.length - 1] = { ...fin, label: () => '피니시 어깨 위', tip: () => '피니시를 어깨 위까지 끝까지' };
  return { key: 'auto', title: 'STROKE', name: '포·백 자동', sign: 1, mixed: true, ...g };
})();

const serve = {
  key: 'serve', title: 'SERVE', name: '서브', sign: 1,
  camera: '정면·측면 촬영',
  flowTitle: '손 높이 흐름',
  flowHint: '아래 ↓  위 ↑',
  flow: (S, i) => S.wristH[i],
  live: [
    { n: 1, label: '어깨 기울기', text: (S, i) => deg(S.tilt[i]) },
    { n: 2, label: '무릎 각도', text: (S, i) => deg(S.knee[i]) },
    { n: 3, label: '손 높이', text: (S, i) => (Number.isFinite(S.wristH[i]) ? `${Math.round(S.wristH[i] * 100)}cm` : '–') },
    { n: 4, label: '팔꿈치', text: (S, i) => deg(S.elbow[i]), blue: true },
  ],
  stats: [
    { label: '최저 무릎 각도', text: (s) => deg(s.kneeMin) },
    { label: '타점 높이(머리 위)', text: (s) => (Number.isFinite(s.contactH) ? `${Math.round(s.contactH * 100)}cm` : '–') },
    { label: '최고 손목 속도', text: (s) => (Number.isFinite(s.peakSpeed) ? `${s.peakSpeed.toFixed(1)} m/s` : '–') },
  ],
  checks: [
    {
      key: 'tilt', label: () => '트로피 자세 어깨 기울기', reveal: 'take', weight: 20, short: '어깨 기울기',
      value: (s) => s.tiltMax, text: deg, score: (v, st) => ramp(v, st.tilt[0], st.tilt[1]), goal: (st) => `${st.tilt[1]}° 이상`,
      tip: () => '토스한 쪽 어깨를 더 높게, 치는 쪽 어깨는 낮게', cue: () => '토스 어깨 높게',
      cause: '두 어깨가 수평인 채로 올라가 위로 치는 각도가 나오지 않습니다. 영상별 가운데 값은 초보자 23°, 중급자 26°, 상급자와 선수 29~30°였습니다.',
      drills: ['토스 손을 끝까지 뻗고 3초 멈추는 트로피 자세 10회', '거울 앞에서 어깨선이 기울어졌는지 확인'],
    },
    {
      key: 'knee', label: () => '무릎 굽힘 (최저)', reveal: 'take', weight: 30, short: '무릎 굽힘',
      value: (s) => s.kneeMin, text: deg, score: (v, st) => ramp(180 - v, 180 - st.knee[0], 180 - st.knee[1]), goal: (st) => `${st.knee[1]}° 이하`,
      // 문헌 권고는 '15° 넘게 굽힘'(무릎 각 165° 이하)까지다. 그보다 깊은 목표는 우리 측정값이라, 이미 그만큼 굽혔으면 깊이가 아니라 밀어 올리기를 말한다.
      tip: (s) => (s.kneeMin > 165 ? '무릎을 더 굽혔다가 위로 차고 올라가세요' : '굽힌 무릎을 펴는 힘으로 위로 차고 올라가세요'), cue: (s) => (s.kneeMin > 165 ? '무릎 더 굽혀요' : '다리로 차고 올라가요'),
      cause: '무릎 굽힘이 이 단계 목표보다 얕습니다. 다리로 밀어 올리는 힘이 빠지면 어깨와 팔이 그 몫을 메우게 됩니다.',
      drills: ['토스 없이 무릎 굽혔다 점프하며 스윙 15회', '메디신볼 위로 던지기 10회'],
    },
    {
      key: 'elbow', label: () => '임팩트 팔 뻗기', reveal: 'impact', weight: 5, short: '임팩트 팔 뻗기',
      value: (s) => s.elbowImpact, text: deg, score: (v, st) => ramp(v, st.elbow[0], st.elbow[1]), goal: (st) => `${st.elbow[1]}° 이상`,
      tip: () => '팔을 거의 다 편 높은 곳에서 맞히세요 (완전히 잠그지는 않아요)', cue: () => '팔 펴서 맞혀요',
      cause: '임팩트 때 팔꿈치가 많이 굽어 있습니다. 토스 높이나 위치, 스윙 타이밍이 원인일 수 있습니다(영상만으로는 가리지 못합니다).',
      drills: ['토스만 20회: 뻗은 라켓 끝 높이까지 올리기', '빈 스윙으로 팔이 거의 펴지는 지점에서 멈추기 10회: 팔은 머리 바로 위가 아니라 어깨에서 비스듬히 위로'],
    },
    { ...speedCheck, weight: 10 }, // 서브 배점(2026-12-26): 수준을 잘 가르는 무릎 굽힘·스윙 힘 30, 어깨 기울기 20, 속도 꾸준함 10. 근거: research/level/l56_serve_std2.mjs
    { ...powerCheck, weight: 30, tip: () => '다리로 밀어 올리고 몸통을 넘기며 라켓을 빠르게', cause: '손목 속도가 이 단계 목표에 못 미칩니다. 다리와 몸통에서 올라오는 힘이 팔로 이어지지 않는 것이 흔한 원인입니다(영상만으로 단정하지는 못합니다). 서브 손목 속도는 초급 4.4 · 중급 4.5 · 상급 5.3 · 선수 5.4m/s였습니다.', drills: ['무릎을 굽혔다 펴며 위로 던지는 공 던지기 15회', '토스 없이 「휙」 소리가 머리 위에서 나도록 빈 스윙 15회'] },
    {
      key: 'finish', label: (hand) => `피니시 ${side(hand, true)} 골반 쪽`, reveal: 'finish', weight: 5, short: '피니시',
      value: (s) => s.finish, text: ox, score: (v) => v, goal: () => 'O',
      tip: (s, hand) => `피니시를 ${side(hand, true)} 골반 옆까지 내려 주세요`, cue: () => '끝까지 내려요',
      cause: '임팩트 뒤 팔을 일찍 멈춥니다. 멈추는 거리가 짧을수록 어깨가 버텨야 하는 힘이 커집니다.',
      drills: ['임팩트 후 라켓이 반대쪽 다리 옆을 지나가게 빈 스윙 15회', '공 던지기로 팔 끝까지 휘두르는 느낌 익히기'],
    },
  ],
};

export const STROKES = { auto, forehand, backhand, serve };
export const GOOD = 0.8;
export const WARN = 0.5;
export const colorOf = (score) => (score >= GOOD ? 'good' : score >= WARN ? 'warn' : 'bad');
