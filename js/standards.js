// 채점 기준표. 공개 영상을 이 프로그램과 같은 계산(같은 관절 인식 모델, 같은 각도 공식)으로 재서 잡았다.
// 영상 자체는 프로그램에 들어 있지 않고 수치만 들어 있다. 다시 재는 도구는 research/tools/aggregate.mjs.
// 값의 뜻: [0점이 되는 값, 만점이 되는 값]. 팔꿈치(포핸드·백핸드)만 [만점 구간 아래, 위].
export const LEVELS = {
  adv: { name: '상급자', desc: '동호인 상급(NTRP 4.5 안팎)' },
  coach: { name: '코치', desc: '코치 시범 동작' },
  pro: { name: '선수', desc: '투어 선수' },
};
// 만점 선을 잡은 방법
//  선수   = 선수 스윙들의 가운데 값(중앙값)
//  코치   = 코치 스윙을 잰 값이 믿을 만하면 그 값(아래쪽 1/4 지점), 아니면 선수의 아래쪽 1/4 지점
//  상급자 = 선수의 아래쪽 1/10 지점(선수가 가장 덜 돌았을 때 수준). 깨끗한 상급자 표본을 구하지 못해 추정값이다.
export const STANDARDS = {
  forehand: {
    adv: { turn: [40, 102], twist: [0, 10], elbow: [105, 160] },
    coach: { turn: [40, 115], twist: [0, 14], elbow: [105, 160] },
    pro: { turn: [40, 122], twist: [0, 17], elbow: [105, 160] },
  },
  backhand: {
    adv: { turn: [40, 106], twist: [0, 9], elbow: [100, 175] },
    coach: { turn: [40, 118], twist: [0, 12], elbow: [100, 175] },
    pro: { turn: [40, 126], twist: [0, 15], elbow: [100, 175] },
  },
  serve: {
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
  },
  backhand: {
    pro: { kind: 'partial', n: 9, text: '선수 백핸드 9개를 잰 값(표본이 적음)' },
    coach: { kind: 'estimated', n: 0, text: '선수 값을 포핸드와 같은 비율로 낮춘 추정값' },
    adv: { kind: 'estimated', n: 0, text: '선수 값을 포핸드와 같은 비율로 낮춘 추정값' },
  },
  serve: {
    pro: { kind: 'measured', n: 10, text: '선수 서브 10개를 잰 값(느린 화면)' },
    coach: { kind: 'estimated', n: 0, text: '선수 분포의 아래쪽 1/4 지점으로 잡은 추정값' },
    adv: { kind: 'estimated', n: 0, text: '선수 값에서 한 단계 더 낮춘 추정값' },
  },
};
export const BASIS_NAME = { measured: '측정', partial: '일부 측정', estimated: '추정' };
export const SOURCES = [
  '공개된 투어 선수 연습·느린 화면 영상 7편(포핸드 57 · 백핸드 9 · 서브 10개)',
  '코치 시범 촬영분 1편(포핸드 5개)',
];
