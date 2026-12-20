// 채점 기준표. 공개 영상을 이 프로그램과 같은 계산(같은 관절 인식 모델, 같은 각도 공식)으로 재서 잡았다.
// 영상 자체는 프로그램에 들어 있지 않고 수치만 들어 있다. 다시 재는 도구는 research/tools/aggregate.mjs.
// 값의 뜻: [0점이 되는 값, 만점이 되는 값]. 팔꿈치(포핸드·백핸드)만 [만점 구간 아래, 위].
export const LEVELS = {
  intro: { name: '입문', desc: '라켓을 잡은 지 얼마 안 된 단계' },
  nov: { name: '초급', desc: '동호인 초급(NTRP 2.5 안팎)' },
  mid: { name: '중급', desc: '동호인 중급(NTRP 3.5 안팎)' },
  adv: { name: '상급자', desc: '동호인 상급(NTRP 4.5 안팎)' },
  coach: { name: '코치', desc: '코치 시범 동작' },
  pro: { name: '선수', desc: '투어 선수' },
};
// 단계 사다리: 아래에서 위로. '자동'일 때는 평균 PASS점을 넘긴 단계의 바로 윗 단계 기준으로 채점한다.
export const LADDER = ['intro', 'nov', 'mid', 'adv', 'coach', 'pro'];
// 꼬임을 채점에서 뺀 뒤(2026-12-20) 점수가 1~3점 올라 85점 그대로면 단계가 평균 한 단계 높게 나왔다(알맞은 단계 54% → 38%).
// 90점으로 올리면 예전과 거의 같다(51%, 높게 나온 영상 24편으로 같음). 근거: research/tools/twist_ladder.mjs
export const PASS = 90;
// 서브에는 꼬임 항목이 없어 점수가 그대로다. 통과선만 90점으로 올리면 낮게 나오는 영상이 10 → 18편으로 늘어(검증 59편) 서브는 85점을 그대로 둔다.
// 근거: research/validate/twist_pass2.mjs
export const PASS_SERVE = 85;
export const passOf = (stroke) => (stroke === 'serve' ? PASS_SERVE : PASS);
// 만점 선을 잡은 방법 (2026-12-20 검증에서 다시 잡음)
//  규칙을 만들 때 쓰지 않은 새 공개 영상 117편(초급·중급·상급·선수)을 주로 뒤에서 찍은 것으로 모아 같은 계산으로 쟀다.
//  영상마다 스윙들의 가운데 값을 구하고, 그 수준 영상들의 아래쪽 40% 지점을 그 단계의 만점 선으로 삼았다
//  (입문 = 초급 영상의 아래쪽 15% 지점, 코치 = 상급과 선수의 중간). 가운데 값과 분위수를 써서 자세가 특이한 몇 사람에게 끌려가지 않는다.
//  speed = 그 영상에서 가장 빨랐던 스윙 대비 비율(꾸준함), power = 손목 최고 속도(m/s).
//  팔꿈치(포핸드·백핸드)는 수준을 가르지 못하고(선수끼리도 편 팔·굽힌 팔이 갈림) 문헌상 권장 각도도 없어 채점에서 뺐다(배점 0, 2026-12-20). 구간은 참고 표시용.
//  배점을 빼도 통과선 90점은 그대로 맞았다(검증 74편, 알맞은 단계 51% → 50%, 91점은 53%지만 92점부터 낮게 나오는 영상이 12 → 26편으로 급증해 여유가 없음). 근거: research/tools/elbow_ladder.mjs
//  다시 재는 도구: research/validate/ (pipeline.py → tune2.mjs → final_eval.mjs)
export const STANDARDS = {
  forehand: {
    intro: { turn: [30, 65], twist: [-10, -3], elbow: [95, 170], speed: [0.35, 0.56], power: [1.6, 3.0] },
    nov: { turn: [35, 75], twist: [-8, 1], elbow: [100, 165], speed: [0.35, 0.65], power: [1.8, 3.2] },
    mid: { turn: [40, 85], twist: [-7, 2], elbow: [105, 160], speed: [0.35, 0.68], power: [2.1, 3.9] },
    adv: { turn: [40, 88], twist: [-6, 4], elbow: [105, 160], speed: [0.35, 0.71], power: [2.4, 4.3] },
    coach: { turn: [40, 89], twist: [-5, 7], elbow: [105, 160], speed: [0.35, 0.76], power: [2.4, 4.4] },
    pro: { turn: [40, 90], twist: [-4, 10], elbow: [105, 160], speed: [0.35, 0.81], power: [2.5, 4.5] },
  },
  backhand: {
    intro: { turn: [30, 68], twist: [-10, -4], elbow: [90, 180], speed: [0.35, 0.47], power: [1.1, 2.0] },
    nov: { turn: [35, 78], twist: [-8, -2], elbow: [95, 178], speed: [0.35, 0.55], power: [1.6, 2.9] },
    mid: { turn: [40, 88], twist: [-7, 0], elbow: [100, 175], speed: [0.35, 0.58], power: [2.0, 3.6] },
    adv: { turn: [40, 92], twist: [-6, 1], elbow: [100, 175], speed: [0.35, 0.65], power: [2.0, 3.6] },
    coach: { turn: [40, 105], twist: [-5, 1.5], elbow: [100, 175], speed: [0.35, 0.69], power: [2.1, 3.8] },
    pro: { turn: [40, 120], twist: [-4, 2], elbow: [100, 175], speed: [0.35, 0.73], power: [2.2, 4.0] },
  },
  serve: {
    intro: { tilt: [0, 20], knee: [176, 137], elbow: [105, 125], speed: [0.35, 0.74], power: [2.1, 3.9] },
    nov: { tilt: [2, 22], knee: [174, 127], elbow: [110, 130], speed: [0.35, 0.80], power: [2.2, 4.1] },
    mid: { tilt: [4, 26], knee: [172, 118], elbow: [115, 135], speed: [0.35, 0.83], power: [2.4, 4.3] },
    adv: { tilt: [5, 31], knee: [170, 102], elbow: [120, 140], speed: [0.35, 0.84], power: [2.8, 5.0] },
    coach: { tilt: [5, 32], knee: [170, 100], elbow: [120, 145], speed: [0.35, 0.85], power: [2.8, 5.1] },
    pro: { tilt: [5, 33], knee: [170, 98], elbow: [120, 150], speed: [0.35, 0.86], power: [2.9, 5.2] },
  },
};
// 칸마다 근거가 얼마나 단단한지. kind: measured(직접 잰 값) · partial(일부만 잰 값) · estimated(추정)
// 수준 표시는 영상 제목·채널 설명을 따랐으므로(직접 확인한 등급이 아님) 한두 단계의 오차가 섞여 있다.
export const BASIS = {
  forehand: {
    pro: { kind: 'measured', n: 123, text: '선수 영상 10편의 포핸드 123개를 잰 값' },
    coach: { kind: 'estimated', n: 0, text: '상급자 선과 선수 선의 중간으로 잡은 추정값' },
    adv: { kind: 'measured', n: 151, text: '상급자(NTRP 4.5 안팎) 영상 16편의 포핸드 151개를 잰 값' },
    mid: { kind: 'measured', n: 149, text: '중급자(NTRP 3.5 안팎) 영상 16편의 포핸드 149개를 잰 값' },
    nov: { kind: 'measured', n: 121, text: '초급자 영상 15편의 포핸드 121개를 잰 값' },
    intro: { kind: 'partial', n: 121, text: '초급자 영상 15편 가운데 아래쪽 수준으로 잡은 값' },
  },
  backhand: {
    pro: { kind: 'measured', n: 107, text: '선수 영상 12편의 백핸드 107개를 잰 값' },
    coach: { kind: 'estimated', n: 0, text: '상급자 선과 선수 선의 중간으로 잡은 추정값' },
    adv: { kind: 'measured', n: 87, text: '상급자(NTRP 4.5 안팎) 영상 12편의 백핸드 87개를 잰 값' },
    mid: { kind: 'measured', n: 101, text: '중급자(NTRP 3.5 안팎) 영상 16편의 백핸드 101개를 잰 값' },
    nov: { kind: 'measured', n: 68, text: '초급자 영상 14편의 백핸드 68개를 잰 값' },
    intro: { kind: 'partial', n: 68, text: '초급자 영상 14편 가운데 아래쪽 수준으로 잡은 값' },
  },
  serve: {
    pro: { kind: 'measured', n: 105, text: '선수 영상 13편의 서브 105개를 잰 값' },
    coach: { kind: 'estimated', n: 0, text: '상급자 선과 선수 선의 중간으로 잡은 추정값' },
    adv: { kind: 'measured', n: 112, text: '상급자(NTRP 4.5 안팎) 영상 12편의 서브 112개를 잰 값' },
    mid: { kind: 'measured', n: 129, text: '중급자(NTRP 3.5 안팎) 영상 16편의 서브 129개를 잰 값' },
    nov: { kind: 'measured', n: 127, text: '초급자 영상 18편의 서브 127개를 잰 값' },
    intro: { kind: 'partial', n: 127, text: '초급자 영상 18편 가운데 아래쪽 수준으로 잡은 값' },
  },
};
export const BASIS_NAME = { measured: '측정', partial: '일부 측정', estimated: '추정' };
export const SOURCES = [
  '공개 영상 117편(초급·중급·상급·선수, 주로 뒤에서 찍은 것)에서 잰 포핸드 544 · 백핸드 363 · 서브 473개: 2026-12-20 검증',
  '처음 규칙을 만들 때 쓴 영상(선수 7편 · 코치 1편 · 초보자 8편)은 검증에 쓰지 않았다',
];
