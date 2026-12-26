// 초보자가 흔히 하는 실수 점검.
// 초보자 공개 영상 8편(스윙 253개)을 선수·코치 영상과 같은 방식으로 재서, 수치로 차이가 확인된 4가지만 넣었다.
// 판정선은 초보자 값과 선수 값 사이에 잡았다. 다시 재는 도구: research/tools/beginner.mjs, begserve.mjs
const fin = Number.isFinite;
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : NaN; };
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN);

const armOnly = (swings) => {
  // 150°를 넘는 값은 카메라 방향 탓에 잘못 잰 것으로 보고 뺀다 (선수도 상위 10%가 133°)
  const t = swings.filter((s) => !(s.vis && s.vis.turn < 0.5)).map((s) => s.take).filter((v) => fin(v) && v <= 150);
  const low = t.filter((v) => v < 95).length;
  return {
    key: 'armOnly', title: '몸을 안 돌리고 팔로만 친다',
    found: t.length < 2 ? null : low / t.length >= 0.5,
    mine: t.length < 2 ? '잴 수 있는 스윙이 부족합니다' : `어깨 회전 가운데 값 ${Math.round(median(t))}° · ${t.length}개 중 ${low}개가 95° 미만`,
    ref: '초보자 47~91° · 선수·코치 117~121°',
    why: '테이크백 때 어깨와 골반이 네트 쪽을 본 채 팔만 뒤로 갑니다. 공의 힘은 다리·골반·몸통 회전에서 나오는데 그 부분이 빠져 공이 약하고 팔에 무리가 갑니다. 초보자 영상에서 가장 흔했던 실수입니다.',
    drills: ['라켓 없이 양손을 모아 골반과 어깨를 함께 옆으로 돌렸다가 치는 빈 스윙 10회', '반대쪽 어깨가 턱 밑에 올 때까지 돌린 뒤 1초 멈췄다 스윙'],
    tip: '팔보다 몸통을 먼저 · 반대쪽 어깨가 턱 밑에 오게',
  };
};
const finishCut = (all) => {
  const swings = all.filter((s) => !(s.vis && s.vis.finish < 0.5)); // 손이 가려져 피니시를 못 본 스윙은 세지 않는다
  const done = swings.filter((s) => s.finish >= 1).length, rate = done / swings.length;
  return {
    key: 'finishCut', title: '치고 나서 스윙을 끊는다',
    found: swings.length < 2 ? null : rate < 0.65,
    mine: `피니시까지 간 스윙 ${swings.length}개 중 ${done}개 (${Math.round(rate * 100)}%)`,
    ref: '초보자 13~60% · 선수 81% · 코치 100%',
    why: '임팩트 뒤 라켓이 어깨 위까지 올라가지 않고 몸 앞에서 멈춥니다. 끝까지 휘두르지 않으면 임팩트 전에 이미 속도를 줄이게 되어 공이 짧아지거나 방향이 흔들립니다.',
    drills: ['치고 → 라켓을 반대쪽 어깨에 걸치고 1초 멈춤 20회', '수건 스윙: 수건이 반대쪽 어깨를 감도록'],
    tip: '치고 나서 라켓을 어깨에 걸칠 때까지 끝까지',
  };
};
const uneven = (swings, cv) => ({
  key: 'uneven', title: '스윙마다 세기가 들쭉날쭉하다',
  found: swings.length < 3 ? null : cv >= 0.17,
  mine: swings.length < 3 ? '스윙 3개 이상이 필요합니다' : `손목 최고 속도 흔들림 ±${Math.round(cv * 100)}%`,
  ref: '초보자 ±17~30% · 선수 ±15% · 코치 ±6%',
  why: '어떤 공은 세게, 어떤 공은 툭 대기만 합니다. 같은 리듬으로 치지 못하면 공이 맞는 자리와 길이가 매번 달라집니다. (일부러 강약을 섞어 친 연습이라면 무시하세요.)',
  drills: ['힘 70%로 "하나·둘·셋" 소리 내며 10개 연속 치기', '가장 잘 맞은 스윙의 빠르기를 기억해 그대로 5개 반복'],
  tip: '힘 70%로 같은 리듬 · 하나·둘·셋',
});
const flatShoulder = (swings) => {
  const t = swings.map((s) => s.tiltMax).filter(fin), m = mean(t);
  return {
    key: 'flatShoulder', title: '어깨를 기울이지 않고 정면을 본 채 친다',
    found: t.length < 1 ? null : m < 12,
    mine: t.length < 1 ? '잴 수 있는 서브가 부족합니다' : `트로피 자세 어깨 기울기 평균 ${Math.round(m)}°`,
    ref: '영상별 가운데 값: 초보자 23° · 중급자 26° · 상급자·선수 29~30°',
    why: '공을 올릴 때 양어깨가 수평이고 몸이 네트를 향합니다. 어깨를 기울여야 아래에서 위로 올려 치는 동작이 됩니다. 수평이면 밀어 넣는 서브가 됩니다.',
    drills: ['공을 올린 손을 끝까지 하늘로 뻗어 3초 멈추기 10회 (올린 쪽 어깨가 더 높게)', '거울 앞에서 어깨선이 기울어졌는지 확인'],
    tip: '공 올린 손을 끝까지 뻗어 어깨를 기울이기',
  };
};

export const MISTAKE_NOTE = '초보자 공개 영상 8편(스윙 253개)을 선수·코치 영상과 같은 방식으로 재서, 수치로 차이가 난 실수만 점검합니다. 그립·토스·공 맞는 자리·발놀림은 관절 위치로는 잴 수 없어 여기서 점검하지 않습니다.';

export function findMistakes(strokeKey, swings, cv) {
  if (!swings.length) return [];
  return strokeKey === 'serve' ? [flatShoulder(swings)] : [armOnly(swings), finishCut(swings), uneven(swings, cv)];
}
