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

// 토스·타점(2026-12-26): 공개 서브 영상 230편에서 수준을 따라간 값. 높이는 몸통 길이(어깨선~골반선)의 몇 배. 판정선은 초보자 가운데 값 근처. 근거: research/level/l51~l53
const tossArm = (swings) => {
  const h = swings.map((s) => s.tossH).filter(fin), k = swings.map((s) => s.tossHold).filter(fin), mh = median(h), mk = median(k);
  const low = mh < 0.85, early = mk < 0.5;
  return {
    key: 'tossArm', title: low ? '토스한 손이 높이 올라가지 않는다' : '토스한 손을 일찍 내린다',
    found: h.length < 1 || k.length < 1 ? null : low || early,
    mine: h.length < 1 || k.length < 1 ? '잴 수 있는 서브가 부족합니다' : `토스한 손 최고 높이 어깨 위 ${mh.toFixed(2)}배 · 임팩트 0.3초 전 ${mk.toFixed(2)}배 (몸통 길이 기준)`,
    ref: '최고 높이: 초보자 0.88 · 중급자 0.96 · 상급자 1.12 · 선수 1.20 / 0.3초 전: 초보자 0.55 · 중급자 0.59 · 상급자 0.83 · 선수 0.95',
    why: '공을 놓은 뒤 토스한 팔이 바로 내려옵니다. 이 팔이 위에 남아 있어야 토스한 쪽 어깨가 높은 기울기가 임팩트 직전까지 유지됩니다. 일찍 내리면 몸이 먼저 열리면서 치는 팔이 뒤에 처져 어깨 부담이 커질 수 있습니다.',
    drills: ['공을 놓은 손으로 공을 끝까지 가리키며 "하나" 세고 치기 10회', '토스만 20회: 놓은 손을 내리지 않고 떨어지는 공을 그 손으로 받기'],
    tip: '공을 놓은 손을 내리지 말고 공을 가리킨 채 치기',
  };
};
const lowContact = (swings) => {
  const v = swings.map((s) => s.overHead).filter(fin), m = median(v);
  return {
    key: 'lowContact', title: '타점이 낮다',
    found: v.length < 1 ? null : m < 0.45,
    mine: v.length < 1 ? '잴 수 있는 서브가 부족합니다' : `임팩트 때 치는 손목이 머리 위로 몸통 길이의 ${m.toFixed(2)}배`,
    ref: '초보자 0.52 · 중급자 0.68 · 상급자 0.73 · 선수 0.86',
    why: '공이 머리 높이 근처까지 떨어진 뒤에 맞습니다. 타점이 낮으면 팔이 굽은 채 맞아 다리와 몸통에서 올라온 힘이 덜 전달되고, 네트를 넘길 각도도 좁아집니다. 토스가 낮거나 스윙이 늦는 것이 원인일 수 있습니다(영상만으로는 가리지 못합니다).',
    drills: ['팔을 거의 편 채 비스듬히 위로 뻗은 라켓 가운데 높이를 확인하고, 토스를 그보다 조금 높이 올리기 20회', '펜스 앞에 서서 뻗은 라켓 끝이 닿는 높이에 표시하고 그 높이에서 맞히는 빈 스윙 10회'],
    tip: '공이 떨어지길 기다리지 말고 팔을 뻗은 높은 곳에서 맞히기',
  };
};

export const MISTAKE_NOTE = '초보자 공개 영상 8편(스윙 253개)을 선수·코치 영상과 같은 방식으로 재서, 수치로 차이가 난 실수만 점검합니다. 서브의 토스와 타점은 공이 아니라 토스한 손과 치는 손목의 높이로 대신 잽니다(공개 서브 영상 230편 기준). 그립·토스 위치·발놀림은 관절 위치로는 잴 수 없어 여기서 점검하지 않습니다.';

export function findMistakes(strokeKey, swings, cv) {
  if (!swings.length) return [];
  return strokeKey === 'serve' ? [flatShoulder(swings), tossArm(swings), lowContact(swings)] : [armOnly(swings), finishCut(swings), uneven(swings, cv)];
}
