// 조언의 이론 근거.
//
// 규칙 (2026-12-20 사용자 지시: "선수 수치와 비슷한 방향으로 나아가며 이론적인 근거도 함께", "허리와 어깨 회전을 잘못 조언한 일이 다시 없게")
//  1. 조언은 두 가지가 모두 맞을 때만 낸다: ① 생체역학 문헌이 그 방향을 지지한다(이론) ② 우리 측정에서 그 값이 수준을 가른다(자료).
//  2. 문헌이 지지하지 않거나 정답이 없다고 밝힌 항목(fit: 'weak')은 숙제·'지금 고칠 것'·음성으로 내지 않는다. 화면에는 한계를 적어 보여 준다.
//  3. 원인은 영상만으로 알 수 없으면 "~일 수 있습니다"로 쓴다. 단정하지 않는다.
//  4. 새 조언·훈련 문구를 넣거나 고치면 tools/advice_audit.mjs 를 돌린다. 근거가 없거나 금지 문구가 있으면 실패한다.
//  5. 여기 적는 문헌 내용은 전문이나 초록에서 직접 확인한 것만 쓴다(seen: 'full' 전문 · 'abs' 초록).
//
// fit  : strong(이론과 자료가 같은 방향) · partial(방향은 지지하나 수치·측정에 한계) · weak(정답이 실증되지 않음)
// dir  : 선수 쪽으로 가는 방향. up(클수록) · down(작을수록) · band(구간) · flag(했다/안 했다). tools/advice_audit.mjs 가 기준표와 맞는지 본다.

export const REFS = {
  L10: { short: 'Landlinger 등 2010', seen: 'full', full: 'Landlinger J 등. Key factors and timing patterns in the tennis forehand of different skill levels. J Sports Sci Med 2010;9(4):643–651.' },
  R13: { short: 'Reid 등 2013', seen: 'full', full: 'Reid M, Elliott B, Crespo M. Mechanics and learning practices associated with the tennis forehand: a review. J Sports Sci Med 2013;12(2):225–231.' },
  G15: { short: 'Genevois 등 2015', seen: 'full', full: 'Genevois C, Reid M, Rogowski I, Crespo M. Performance factors related to the different tennis backhand groundstrokes: a review. J Sports Sci Med 2015;14:194–202.' },
  K11: { short: 'Kovacs·Ellenbecker 2011', seen: 'full', full: 'Kovacs M, Ellenbecker T. An 8-stage model for evaluating the tennis serve. Sports Health 2011;3(6):504–513.' },
  H06: { short: 'van der Hoeven·Kibler 2006', seen: 'full', full: 'van der Hoeven H, Kibler WB. Shoulder injuries in tennis players. Br J Sports Med 2006;40(5):435–440.' },
  E03: { short: 'Elliott 등 2003', seen: 'abs', full: 'Elliott B, Fleisig G, Nicholls R, Escamilla R. Technique effects on upper limb loading in the tennis serve. J Sci Med Sport 2003;6:76–87.' },
  S11: { short: 'Seeley 등 2011', seen: 'abs', full: 'Seeley MK 등. Tennis forehand kinematics change as post-impact ball speed is altered. Sports Biomech 2011;10(4):415–426.' },
  Gi05: { short: 'Girard 등 2005', seen: 'abs', full: 'Girard O 등. Lower-limb activity during the power serve in tennis: effects of performance level. Med Sci Sports Exerc 2005;37(6):1021–1029.' },
};

export const FIT_NAME = { strong: '이론·자료 일치', partial: '이론 일부 지지', weak: '정답 없음(참고)' };

const speed = {
  fit: 'partial', dir: 'up', refs: ['R13'],
  brief: '숙련자일수록 임팩트 근처 동작이 매번 비슷합니다',
  why: '숙련된 선수는 임팩트 근처의 라켓 움직임이 스윙마다 거의 같습니다. 세기가 고르면 공이 맞는 자리와 길이도 고르게 됩니다.',
  caveat: '같은 공을 같은 세기로 치는 연습일 때만 의미가 있습니다. 일부러 강약을 섞은 연습이라면 이 값은 무시하세요.',
};
const groundPower = {
  fit: 'partial', dir: 'up', refs: ['L10', 'R13', 'S11'],
  brief: '라켓 속도는 다리→골반→몸통→팔 순서로 이어져 만들어집니다',
  why: '라켓 속도는 팔 힘이 아니라 다리에서 시작해 골반, 몸통, 팔로 차례로 이어지는 회전에서 나옵니다. 공을 더 세게 칠수록 몸통 회전 속도가 가장 크게 늘었고(느린 공→빠른 공에서 약 2배), 라켓 속도는 동호인 21~24m/s, 프로 약 33m/s로 수준을 가릅니다.',
  caveat: '여기서 재는 것은 라켓이 아니라 손목 속도입니다. 라켓 속도의 절반 이상은 어깨 안쪽 돌림과 손 움직임에서 나와 손목 속도에는 다 잡히지 않습니다.',
};

const ground = (isBackhand) => ({
  turn: isBackhand
    ? {
        fit: 'partial', dir: 'up', refs: ['G15'],
        brief: '백핸드도 골반과 어깨를 함께 돌려 준비해야 몸통 힘이 실립니다',
        why: '백핸드는 골반 회전이 스윙의 첫 움직임입니다. 준비 때 골반과 어깨를 충분히 돌려 두어야 그 회전이 팔과 라켓으로 이어집니다. 백스윙이 짧으면 공이 맞을 때 팔이 받는 충격도 커집니다.',
        caveat: '두 손 백핸드는 한 손보다 덜 돕니다(문헌에서 어깨 80~87° / 한 손 117~121°). 두 손으로 치면서 이번 목표를 넘겼다면 더 돌리기보다 골반부터 풀어 주는 순서를 보세요. 앱의 각도는 카메라 한 대로 잰 값이라 문헌 수치와 그대로 견줄 수는 없습니다.',
      }
    : {
        fit: 'strong', dir: 'up', refs: ['R13', 'S11', 'L10'],
        brief: '몸통을 돌려 둬야 그 회전이 라켓 속도로 이어집니다',
        why: '준비 때 골반과 어깨를 함께 돌려 두면, 앞으로 스윙할 때 그 회전이 팔과 라켓으로 차례로 전달됩니다. 숙련자는 백스윙 끝에서 골반 약 90°, 어깨 약 110°까지 돌고, 공을 더 세게 칠수록 몸통 회전이 커졌습니다(최대 회전각 +28%).',
        caveat: '앱의 각도는 카메라 한 대로 잰 값이라 문헌 수치와 그대로 견줄 수는 없습니다. 방향(더 돌릴수록 선수 쪽)만 같습니다.',
      },
  twist: {
    fit: 'partial', dir: 'up', refs: ['L10', 'R13'],
    brief: '꼬임은 준비 때가 아니라 스윙 도중 골반이 먼저 돌면서 커집니다',
    why: '준비(테이크백) 때는 골반과 어깨가 함께 돕니다(골반 약 90°, 어깨 약 110°로 차이는 20~30°뿐). 꼬임이 가장 커지는 때는 백스윙 끝이 아니라 앞으로 스윙하는 도중으로, 골반이 먼저 앞으로 돌며 몸통을 당겨 늘입니다. 그래서 "골반은 고정하고 어깨만 돌리기"는 맞지 않습니다.',
    caveat: '선수와 동호인 상급자 사이에 꼬임 크기 차이는 없었고(달랐던 것은 회전 타이밍), 카메라 한 대로는 오차가 커서 점수와 음성에 넣지 않습니다.',
  },
  elbow: {
    fit: 'weak', dir: 'band', refs: isBackhand ? ['G15'] : ['R13'],
    brief: '알맞은 팔꿈치 각도는 그립·치는 방식에 따라 달라 정답이 없습니다',
    why: isBackhand
      ? '한 손 백핸드는 팔이 거의 펴진 채(완전히 펴지지는 않음) 맞고, 두 손 백핸드는 더 굽은 채 맞습니다. 어느 쪽이 옳다는 근거는 없습니다.'
      : '임팩트 때 팔꿈치 각도는 그립에 따라 약 100°(웨스턴)에서 130°(이스턴)까지 달라지며, 권장 각도가 실증된 바는 없습니다. 선수끼리도 편 팔과 굽힌 팔이 갈립니다.',
    caveat: '그래서 이 항목은 점수에 넣지 않고, 고칠 것으로도 내지 않으며 참고로만 보여 줍니다. 매번 각도가 크게 달라지는지만 살펴보세요.',
  },
  speed,
  power: groundPower,
  finish: {
    fit: 'strong', dir: 'flag', refs: isBackhand ? ['G15'] : ['G15', 'L10'],
    brief: '끝까지 휘둘러야 임팩트 순간에 라켓이 가장 빠릅니다',
    why: '팔로스루는 공이 맞는 순간에 라켓이 가장 빠르도록 해 주고, 그 뒤 팔이 천천히 멈추게 해 줍니다. 스윙을 일찍 끊으면 임팩트 전에 이미 속도를 줄이게 되고 팔이 급하게 멈춰 부담이 커집니다.',
    caveat: '손이 어깨 위까지 갔는지는 "끝까지 가속했는가"를 대신 보는 표시입니다. 높이 자체가 목표는 아닙니다.',
  },
});

const serve = {
  tilt: {
    fit: 'strong', dir: 'up', refs: ['K11'],
    brief: '어깨를 기울여야 아래에서 위로 올려 치는 힘이 생깁니다',
    why: '강한 서브는 트로피 자세에서 치는 쪽 어깨가 낮고 토스한 쪽 어깨가 높습니다(어깨 위로 어깨가 넘어가는 동작). 이 기울기가 있어야 몸통이 옆으로 넘어가며 위로 올려 치는 힘을 냅니다.',
    caveat: '문헌은 방향만 말하고 각도 값은 정해 두지 않았습니다. 목표 각도는 우리가 잰 영상 값입니다.',
  },
  knee: {
    fit: 'strong', dir: 'down', refs: ['K11', 'E03', 'Gi05'],
    brief: '다리로 밀어 올려야 어깨와 팔꿈치 부담이 줄고 힘이 실립니다',
    why: '서브에서 손에 전달되는 힘의 절반 남짓(51~55%)이 다리와 몸통에서 나옵니다. 앞 무릎을 15° 넘게 굽혔다 펴는 것이 권고되며, 무릎을 덜 굽힌 선수는 같은 속도를 내면서 어깨에 걸리는 부담이 더 컸습니다.',
    caveat: '문헌 권고는 "15° 넘게"(무릎 각 165° 이하)까지입니다. 그보다 깊은 목표는 우리가 잰 선수 영상 값이라, 깊이보다 굽혔다가 위로 차고 올라가는 타이밍이 더 중요합니다.',
  },
  elbow: {
    fit: 'partial', dir: 'up', refs: ['K11'],
    brief: '팔을 거의 편 높은 곳에서 맞아야 합니다 (완전히 잠그지는 않음)',
    why: '숙련된 서버는 임팩트 때 팔꿈치가 약 20°만 굽은, 거의 펴진 상태입니다. 팔이 많이 굽은 채 맞으면 타점이 낮아지고 다리·몸통에서 올라온 힘이 덜 전달됩니다.',
    caveat: '팔을 머리 바로 위로 곧게 세우라는 뜻이 아닙니다. 선수도 어깨에서 비스듬히 위(어깨-팔 약 100°)로 뻗고 팔꿈치는 조금 굽어 있습니다.',
  },
  speed,
  power: {
    fit: 'partial', dir: 'up', refs: ['K11', 'H06', 'Gi05'],
    brief: '서브 힘의 절반은 다리와 몸통에서 올라옵니다',
    why: '서브에서 손에 전달되는 에너지와 힘의 51~55%가 다리·엉덩이·몸통에서 나옵니다. 이 고리가 빠지면 어깨와 팔이 그만큼을 메우려 해 부담이 커집니다. 다리 힘이 같아도 숙련자일수록 땅을 더 세게 밀어 올립니다.',
    caveat: '여기서 재는 것은 라켓이 아니라 손목 속도라 실제 라켓 속도보다 낮게 나옵니다.',
  },
  finish: {
    fit: 'strong', dir: 'flag', refs: ['K11'],
    brief: '끝까지 내려 줘야 어깨가 안전하게 속도를 줄입니다',
    why: '임팩트 뒤는 서브에서 어깨 근육이 가장 세게 버티며 팔을 멈추는 구간입니다. 팔을 몸 반대쪽까지 길게 내려 주면 멈추는 거리가 길어져 어깨와 팔꿈치 부담이 줄어듭니다.',
  },
};

export const THEORY = {
  forehand: ground(false),
  backhand: ground(true),
  serve,
  mistakes: {
    armOnly: {
      fit: 'strong', refs: ['H06', 'L10', 'S11'],
      why: '다리·골반·몸통의 고리가 빠지면 어깨·팔꿈치·손목이 그 몫을 메우려 해("따라잡기") 힘은 덜 실리고 팔 부담은 커집니다.',
    },
    finishCut: { fit: 'strong', refs: ['G15'], why: '팔로스루는 임팩트 순간 라켓이 가장 빠르게 해 주고 팔이 천천히 멈추게 해 줍니다.' },
    uneven: { fit: 'partial', refs: ['R13'], why: '숙련자는 임팩트 근처 동작이 스윙마다 거의 같습니다.', caveat: '같은 공을 같은 세기로 치는 연습일 때만 의미가 있습니다.' },
    flatShoulder: { fit: 'strong', refs: ['K11'], why: '강한 서브는 치는 쪽 어깨가 낮고 토스 쪽 어깨가 높은 기울기에서 위로 올려 치는 힘을 얻습니다.' },
    // K11 전문 확인(2026-12-26): "Premature dropping of the tossing arm, coupled with early hip and trunk forward rotation, can lead to ... arm lag", 임팩트 때 팔 벌림 101°·팔꿈치 굽힘 20°, "shoulder-over-shoulder rotation ... allows for greater racket height"
    tossArm: { fit: 'partial', refs: ['K11'], why: '토스한 팔을 일찍 내리고 골반과 몸통이 먼저 돌면 치는 팔이 뒤에 처지고(팔 처짐), 어깨 뒤쪽이 끼이거나 앞쪽 구조에 부담이 갈 수 있습니다.', caveat: '문헌은 "일찍 내리면 안 좋다"는 방향만 말합니다. 높이 수치는 우리가 잰 영상 값이고, 공이 아니라 손의 높이라 토스 높이 자체와는 다릅니다.' },
    lowContact: { fit: 'partial', refs: ['K11'], why: '숙련된 서버는 임팩트 때 팔을 어깨에서 약 100° 벌리고 팔꿈치는 약 20°만 굽은, 거의 뻗은 높은 곳에서 맞힙니다. 어깨 위로 어깨가 넘어가는 회전이 라켓을 더 높은 곳까지 올려 줍니다.', caveat: '문헌에 손목 높이 수치는 없습니다. 판정선은 우리가 잰 영상 값이고, 느린 화면(초당 24~30장)에서는 가장 높은 순간을 놓쳐 낮게 잴 수 있습니다.' },
  },
  // 음성으로 하는 그 밖의 말. data = 우리가 잰 자료에서 나온 말(문헌에 수치 근거는 없음)이라는 뜻.
  voice: {
    prep: { fit: 'data', refs: ['R13'], why: '준비가 늦으면 몸통을 돌릴 시간이 없어 팔로만 치게 됩니다. 다만 "언제까지 준비해야 하는가"의 수치는 문헌에 없어, 선수·초보자 영상에서 잰 값을 기준으로 삼았습니다.' },
    toss: { fit: 'partial', refs: ['K11'], why: '토스한 팔을 일찍 내리고 몸통이 먼저 돌면 치는 팔이 뒤에 처져 어깨에 부담이 갈 수 있습니다. 높이 수치는 문헌에 없어 우리가 잰 영상 값을 씁니다.' },
    contact: { fit: 'partial', refs: ['K11'], why: '숙련된 서버는 팔꿈치가 약 20°만 굽은, 거의 뻗은 곳에서 맞힙니다. 초당 장수가 적은 영상에서는 타점이 낮게 재질 수 있어 뚜렷할 때만 말합니다.' },
    timing: { fit: 'data', refs: ['R13'], why: '타구음이 스윙에서 가장 빠른 순간과 어긋나면 라켓이 가장 빠를 때 맞지 않은 것입니다. 소리와 영상의 시간 차는 기기마다 달라 연달아 어긋날 때만 말합니다.' },
  },
};

export const theoryOf = (stroke, key) => (THEORY[stroke === 'auto' ? 'forehand' : stroke] || {})[key] || null;
// 숙제·'지금 고칠 것'·음성으로 내도 되는 항목인가 (규칙 2)
export const advisable = (stroke, key) => { const t = theoryOf(stroke, key); return !!t && t.fit !== 'weak'; };
export const refText = (t) => (t ? t.refs.map((r) => REFS[r].short).join(' · ') : '');

// 다시 쓰면 안 되는 말. 이유를 함께 적는다. tools/advice_audit.mjs 가 모든 조언·훈련 문구에서 찾는다.
export const BANNED = [
  { re: /골반[은을]?\s*(고정|잡)/, why: '준비 때 골반도 약 90° 돈다. 꼬임은 스윙 도중 골반이 먼저 돌며 커진다(Landlinger 2010, Reid 2013). 2026-12-20 사용자 지적.' },
  { re: /(어깨|상체)만\s*(더\s*)?돌/, why: '위와 같음: 골반과 어깨는 함께 돌려 준비한다.' },
  { re: /팔을?\s*쭉\s*펴/, why: '서브 임팩트 때도 팔꿈치는 약 20° 굽어 있다(Kovacs 2011). "거의 펴고"로 쓴다.' },
  { re: /가장 높은 (곳|타점)/, why: '팔을 머리 위로 곧게 세우라는 오해를 부른다. 선수의 어깨-팔 각은 약 100°(Kovacs 2011).' },
  { re: /팔꿈치를?\s*(더\s*)?(펴|굽혀)야/, why: '그라운드 스트로크의 권장 팔꿈치 각도는 실증된 바 없다(Reid 2013).' },
];
