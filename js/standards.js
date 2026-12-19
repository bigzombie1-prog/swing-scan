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
export const PASS = 85;
// 만점 선을 잡은 방법
//  선수   = 선수 스윙들의 가운데 값(중앙값)
//  코치   = 코치 스윙을 잰 값이 믿을 만하면 그 값(아래쪽 1/4 지점), 아니면 선수의 아래쪽 1/4 지점
//  상급자 = 선수의 아래쪽 1/10 지점(선수가 가장 덜 돌았을 때 수준). 깨끗한 상급자 표본을 구하지 못해 추정값이다.
//  입문·초급·중급 = 초보자 영상 8편에서 잰 어깨 회전(영상별 47~91°)과 서브 어깨 기울기(1~9°)를 바탕으로,
//                   그 범위의 아래·가운데·위를 상급자 선까지 고르게 이은 추정값이다.
export const STANDARDS = {
  forehand: {
    intro: { turn: [30, 60], twist: [-6, 3], elbow: [95, 170] },
    nov: { turn: [35, 75], twist: [-4, 5], elbow: [100, 165] },
    mid: { turn: [40, 90], twist: [-2, 8], elbow: [105, 160] },
    adv: { turn: [40, 102], twist: [0, 10], elbow: [105, 160] },
    coach: { turn: [40, 115], twist: [0, 14], elbow: [105, 160] },
    pro: { turn: [40, 122], twist: [0, 17], elbow: [105, 160] },
  },
  backhand: {
    intro: { turn: [30, 62], twist: [-6, 3], elbow: [90, 180] },
    nov: { turn: [35, 78], twist: [-4, 5], elbow: [95, 178] },
    mid: { turn: [40, 93], twist: [-2, 7], elbow: [100, 175] },
    adv: { turn: [40, 106], twist: [0, 9], elbow: [100, 175] },
    coach: { turn: [40, 118], twist: [0, 12], elbow: [100, 175] },
    pro: { turn: [40, 126], twist: [0, 15], elbow: [100, 175] },
  },
  serve: {
    intro: { tilt: [0, 6], knee: [176, 158], elbow: [105, 125] },
    nov: { tilt: [2, 9], knee: [174, 148], elbow: [110, 130] },
    mid: { tilt: [4, 13], knee: [172, 138], elbow: [115, 135] },
    adv: { tilt: [5, 17], knee: [170, 130], elbow: [120, 140] },
    coach: { tilt: [5, 21], knee: [170, 120], elbow: [120, 145] },
    pro: { tilt: [5, 26], knee: [170, 111], elbow: [120, 150] },
  },
};
// 칸마다 근거가 얼마나 단단한지. kind: measured(직접 잰 값) · partial(일부만 잰 값) · estimated(선수 값에서 낮춰 잡은 추정)
export const BASIS = {
  forehand: {
    pro: { kind: 'measured', n: 57, text: '선수 연습 영상의 포핸드 57개를 잰 값' },
    coach: { kind: 'partial', n: 5, text: '어깨 회전은 코치 포핸드 5개를 잰 값, 꼬임은 선수 분포의 아래쪽 1/4 지점' },
    adv: { kind: 'estimated', n: 0, text: '선수 분포의 아래쪽 1/10 지점으로 잡은 추정값' },
    mid: { kind: 'estimated', n: 0, text: '초보자 영상과 상급자 선 사이를 이은 추정값' },
    nov: { kind: 'estimated', n: 0, text: '초보자 영상 8편(스윙 253개)의 가운데 수준으로 잡은 추정값' },
    intro: { kind: 'estimated', n: 0, text: '초보자 영상 8편(스윙 253개)의 아래쪽 수준으로 잡은 추정값' },
  },
  backhand: {
    pro: { kind: 'partial', n: 9, text: '선수 백핸드 9개를 잰 값(표본이 적음)' },
    coach: { kind: 'estimated', n: 0, text: '선수 값을 포핸드와 같은 비율로 낮춘 추정값' },
    adv: { kind: 'estimated', n: 0, text: '선수 값을 포핸드와 같은 비율로 낮춘 추정값' },
    mid: { kind: 'estimated', n: 0, text: '초보자 영상과 상급자 선 사이를 이은 추정값' },
    nov: { kind: 'estimated', n: 0, text: '초보자 영상 8편(스윙 253개)의 가운데 수준으로 잡은 추정값' },
    intro: { kind: 'estimated', n: 0, text: '초보자 영상 8편(스윙 253개)의 아래쪽 수준으로 잡은 추정값' },
  },
  serve: {
    pro: { kind: 'measured', n: 10, text: '선수 서브 10개를 잰 값(느린 화면)' },
    coach: { kind: 'estimated', n: 0, text: '선수 분포의 아래쪽 1/4 지점으로 잡은 추정값' },
    adv: { kind: 'estimated', n: 0, text: '선수 값에서 한 단계 더 낮춘 추정값' },
    mid: { kind: 'estimated', n: 0, text: '초보자 영상과 상급자 선 사이를 이은 추정값' },
    nov: { kind: 'estimated', n: 0, text: '초보자 영상 8편(스윙 253개)의 가운데 수준으로 잡은 추정값' },
    intro: { kind: 'estimated', n: 0, text: '초보자 영상 8편(스윙 253개)의 아래쪽 수준으로 잡은 추정값' },
  },
};
export const BASIS_NAME = { measured: '측정', partial: '일부 측정', estimated: '추정' };
export const SOURCES = [
  '공개된 투어 선수 연습·느린 화면 영상 7편(포핸드 57 · 백핸드 9 · 서브 10개)',
  '코치 시범 촬영분 1편(포핸드 5개)',
  '공개된 초보자 영상 8편(스윙 253개): 입문·초급·중급 선을 잡는 데 씀',
];
