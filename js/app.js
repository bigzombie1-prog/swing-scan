import { initPose, detect, newStream } from './pose.js';
import { analyze, ladderStat, newFrames, packFrames, unpackFrames, stateAt, indexAt, bodyStep } from './metrics.js';
import { STROKES } from './strokes.js';
import { drawScan, drawResult, drawIdle, drawProgress, drawVideo } from './render.js';
import * as store from './store.js';
import { LEVELS, LADDER, passOf, SOURCES, BASIS, BASIS_NAME, STANDARDS } from './standards.js';
import { MISTAKE_NOTE } from './mistakes.js';
import { THEORY, REFS, FIT_NAME, theoryOf, refText } from './theory.js';
import { openDecoder } from './decode.js';
import { speak, hush, coachLine, closingLine, voiceSupported, spoken, prepState } from './coach.js';
import { installHtml } from './pwa.js';
import { decodeSound, tapSound, matchHits, hitAt, timingOf } from './sound.js';
import { ballSize, newBallFinder, bodyCaps, findBall, packBall, unpackBall, buildTracks, ballEvents, fuseSound } from './ball.js';
import { initRacket, racketBoxes, racketSnap, racketFind, racketReady, voteFrom, handStep, newHandState, moveVotes, moveHand } from './hand.js';
import { setShotModels } from './shotmodel.js';
import { setLevelModel, judgeLevel, TRIAL, MIN_SWINGS, BAND } from './skill.js';
import { applyLevel, levelMatrix, levelWorld, tiltOf, gravityOf, rollOnly, estimateTilt, grayOf, startSensor, stopSensor, sensorGravity, sensorAlive, smoothGravity } from './level.js';

const $ = (id) => document.getElementById(id);
const cv = $('cv'), ctx = cv.getContext('2d');
const dcv = $('draw'), dctx = dcv.getContext('2d');
const vid = $('vid'), cam = $('cam');
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const once = (el, ev, errEv) => new Promise((res, rej) => {
  el.addEventListener(ev, res, { once: true });
  if (errEv) el.addEventListener(errEv, () => rej(new Error('영상을 열 수 없습니다. 다른 형식(mp4)으로 시도해 주세요.')), { once: true });
});
const MAX_SAVE = 300 * 1024 * 1024;
async function hiddenVideo(src) {
  const v = document.createElement('video');
  v.muted = true; v.playsInline = true; v.preload = 'auto'; v.className = 'hid';
  document.body.appendChild(v);
  const ready = once(v, 'loadeddata', 'error');
  v.src = src;
  await ready;
  await fixDuration(v);
  return v;
}

const st = {
  stroke: 'auto', hand: localStorage.getItem('swingscan.hand') === 'L' ? 'L' : 'R', handAuto: localStorage.getItem('swingscan.handAuto') !== '0', level: LEVELS[localStorage.getItem('swingscan.level')] ? localStorage.getItem('swingscan.level') : 'auto', rungLock: null, mode: 'idle', tab: 'result', token: 0,
  fr: null, an: null, blob: null, url: null, name: '', sessionId: null, date: null, brightness: NaN,
  showResult: false, skeleton: true, exporting: false, progress: 0, busyLabel: '', sel: 0,
  target: 0, more: false, selfie: localStorage.getItem('swingscan.selfie') === '1', voice: voiceSupported && localStorage.getItem('swingscan.voice') !== '0', mic: localStorage.getItem('swingscan.mic') !== '0', snd: null, coachLog: spoken, live: null, tool: null, shapes: [], pending: null, sessions: [],
};
window.__app = st;

let toastTimer = 0;
function toast(msg, ms = 3200) {
  const t = $('toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}
function seg(el, cb, toggle = false) {
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const was = b.classList.contains('on');
    el.querySelectorAll('button').forEach((x) => x.classList.remove('on'));
    if (!(toggle && was)) b.classList.add('on');
    cb(toggle && was ? null : b.dataset.v);
  });
}
// 손 단추: '자동'일 때는 지금 보고 있는 손을 단추 글자에 함께 보여 준다
function showHand() {
  setSeg($('handSeg'), st.handAuto ? 'auto' : st.hand);
  // 끝의 물음표: 이번 영상에서 치는 손을 확인하지 못해 지난번 손을 그대로 쓰고 있다는 표시
  $('handSeg').querySelector('[data-v="auto"]').textContent = st.handAuto ? `자동 · ${st.hand === 'R' ? '오른손' : '왼손'}${st.handBy === 'none' ? '?' : ''}` : '자동';
}
function setSeg(el, v) { el.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x.dataset.v === String(v))); }

function seekTo(v, t) {
  return new Promise((res) => {
    let done = false;
    const fin = () => { if (!done) { done = true; v.removeEventListener('seeked', fin); res(); } };
    v.addEventListener('seeked', fin);
    setTimeout(fin, 2500);
    v.currentTime = t;
  });
}
async function fixDuration(v) {
  if (Number.isFinite(v.duration)) return;
  // 브라우저에서 바로 녹화한 영상은 길이 정보가 없어 한 번 끝까지 보내 길이를 알아낸다
  const p = once(v, 'durationchange');
  v.currentTime = 1e101;
  await Promise.race([p, sleep(3000)]);
  await seekTo(v, 0);
}

// ───────── 영상 불러오기와 분석 ─────────
const lumCv = document.createElement('canvas');
lumCv.width = 32; lumCv.height = 32;
const lumCtx = lumCv.getContext('2d', { willReadFrequently: true });
function luma(v) {
  try {
    lumCtx.drawImage(v, 0, 0, 32, 32);
    const d = lumCtx.getImageData(0, 0, 32, 32).data;
    let s = 0;
    for (let i = 0; i < d.length; i += 4) s += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    return s / (d.length / 4);
  } catch (e) { return NaN; }
}

// 공 찾기: 장면을 작게 줄여 공 후보만 적어 둔다(장면마다 최대 6개 자리). 궤적·바운드는 분석 때 이 기록으로 만든다.
// 견줘 보기용: 주소에 ?fps=15, ?model=lite 를 붙이면 불러온 영상을 그 설정으로 읽는다
const TRY_FPS = +(new URLSearchParams(location.search).get('fps')) || 0, TRY_MODEL = new URLSearchParams(location.search).get('model');
const BALL_ON = !/[?&]noball\b/.test(location.search); // 주소에 ?noball 을 붙이면 공 찾기를 끈다(문제가 생겼을 때 견줘 보기용)
const ballCv = document.createElement('canvas'), ballCtx = ballCv.getContext('2d', { willReadFrequently: true });
function newBallLog(srcW, srcH) {
  const [w, h] = ballSize(srcW || 16, srcH || 9);
  ballCv.width = w; ballCv.height = h;
  return { F: newBallFinder(w, h), w, h, asp: (srcW || 16) / (srcH || 9), c: [], ms: 0, n: 0, off: !BALL_ON };
}
function ballStep(B, img, lm) {
  if (B.off) { B.c.push(null); return; }
  const a = performance.now();
  try {
    ballCtx.drawImage(img, 0, 0, B.w, B.h);
    B.c.push(findBall(B.F, ballCtx.getImageData(0, 0, B.w, B.h).data, 4, bodyCaps(lm, B.w, B.h)));
  } catch (e) { B.c.push(null); }
  if (B.F.shaky) B.shaky = (B.shaky || 0) + 1;
  B.ms += performance.now() - a; B.n++;
}
// 스윙마다 들어오는 공·바운드를 붙인다. 소리가 있으면 영상이 짚은 바운드 자리를 소리로 좁힌다.
function ballInfo(fr, an, snd) {
  if (!fr.ball || !an || !an.swings.length) return null;
  const tracks = buildTracks(fr.t, fr.ball, fr.ballAsp || 16 / 9);
  const ev = ballEvents(an.swings, fr, tracks, an.hand);
  fuseSound(ev, snd, an.sound && an.sound.hits >= 3 ? an.sound.med : 0);
  an.swings.forEach((s, i) => { s.ball = ev[i]; });
  const bn = ev.filter((e) => e.bounce);
  return { n: ev.length, seen: ev.filter((e) => e.seen).length, bounces: bn.length, fused: bn.filter((e) => e.bounce.src === 'video+sound').length,
    // 카메라가 흔들려 공을 찾지 않은 장면의 비율(ball.js의 shaky)
    shaky: fr.ballShaky || 0 };
}

async function loadVideo(blob, name, opts = {}) {
  if (st.live) await stopLive(false);
  const token = ++st.token;
  try {
    vid.pause();
    st.mode = 'analyzing'; st.progress = 0; st.busyLabel = '영상 여는 중'; st.showResult = false; ui();
    if (st.url) URL.revokeObjectURL(st.url);
    st.blob = blob; st.url = URL.createObjectURL(blob); st.name = name;
    const meta = once(vid, 'loadedmetadata', 'error');
    vid.src = st.url;
    await meta;
    await fixDuration(vid);
    let fr = opts.frames, bright = opts.brightness ?? NaN;
    if (!fr) {
      st.busyLabel = '자세 인식 엔진 준비 중';
      await initPose(TRY_MODEL || 'full');
      newStream();
      fr = newFrames();
      const dur = vid.duration, step = TRY_FPS ? 1 / TRY_FPS : dur > 120 ? 1 / 15 : 1 / 30;
      const lums = [];
      let B = newBallLog(vid.videoWidth, vid.videoHeight);
      // 치는 손 자동: 영상을 읽는 김에 0.5초마다 한 장씩 라켓을 찾아 표를 쌓는다(실시간 촬영과 같은 방식). 모델을 못 불러오면 건너뛴다.
      const HV = st.handAuto ? newHandState() : null, hvJobs = [];
      if (HV) initRacket().catch(() => {});
      const handLook = async (src, r, t) => {
        if (!HV || HV.locked || !r || !racketReady() || t - HV.last < 0.5 || HV.fly >= 3) return;
        HV.last = t;
        const sw = vid.videoWidth, sh = vid.videoHeight, at = Float32Array.from(r.lm);
        let snap = null;
        try { snap = await racketSnap(src, at, sw, sh); } catch (e) { return; }
        if (!snap) return;
        HV.fly++;
        hvJobs.push(racketFind(snap).then((boxes) => { HV.fly--; handStep(HV, voteFrom(at, boxes, sw, sh), t); }, () => { HV.fly--; }));
      };
      // 찾은 스윙부터 바로 보여 주기: 영상 시각 2초마다 그때까지 읽은 장면으로 채점해 분석 중 화면에 띄운다(실시간 촬영과 같은 방식, 끝나면 전체로 다시 채점해 확정)
      const P = { fr, hist: [], tims: [], balls: [], runBase: 0, level: liveLevel(), body: { at: 0 }, last: 0 };
      st.partial = null; showPartial();
      const early = (t) => {
        if (t - P.last < 2) return;
        P.last = t;
        if (HV && HV.hand && HV.hand !== st.hand) { st.hand = HV.hand; localStorage.setItem('swingscan.hand', HV.hand); showHand(); P.hist = []; P.runBase = 0; }
        try {
          const an = liveAnalyze(P, t);
          if (!an.swings.length || (st.partial && st.partial.swings.length === an.swings.length)) return;
          const s = an.swings[an.swings.length - 1];
          st.partial = { swings: an.swings, avg: an.summary ? an.summary.avg : null, line: coachLine(s, an.swings[an.swings.length - 2], an) };
          showPartial();
        } catch (e) { /* 중간 채점은 못 해도 분석은 이어 간다 */ }
      };
      st.busyLabel = '스윙 분석 중';
      // 빠른 길: 영상을 직접 풀어 순서대로 받는다. 안 되면 아래의 한 장씩 찾아가는 방식으로 돌아간다.
      let fast = false;
      const t0 = performance.now();
      try {
        const dec = await openDecoder(blob);
        if (Math.abs(dec.width - vid.videoWidth) > 2 || Math.abs(dec.height - vid.videoHeight) > 2) throw new Error('크기 불일치');
        let k = 0;
        for await (const f of dec.frames(step)) {
          if (token !== st.token) return;
          if (f.t >= dur - 0.01) break;
          const r = detect(f.img, f.t * 1000);
          fr.t.push(f.t); fr.lm.push(r ? r.lm : null); fr.w.push(r ? r.w : null);
          ballStep(B, f.img, r ? r.lm : null);
          await handLook(f.img, r, f.t);
          early(f.t);
          if (k % 15 === 0) lums.push(luma(f.img));
          st.progress = f.t / dur;
          if (++k % 6 === 0) await sleep(0);
        }
        fast = fr.t.length > 0;
      } catch (e) {
        console.warn('빠른 분석을 쓸 수 없어 기본 방식으로 바꿉니다', e);
        fr = newFrames(); lums.length = 0; newStream(); B = newBallLog(vid.videoWidth, vid.videoHeight);
        P.fr = fr; P.hist = []; P.runBase = 0; P.last = 0; st.partial = null; showPartial();
      }
      if (!fast) for (let t = 0, k = 0; t < dur - 0.01; t += step, k++) {
        if (token !== st.token) return;
        await seekTo(vid, t);
        const r = detect(vid, t * 1000);
        fr.t.push(t); fr.lm.push(r ? r.lm : null); fr.w.push(r ? r.w : null);
        ballStep(B, vid, r ? r.lm : null);
        await handLook(vid, r, t);
        early(t);
        if (k % 15 === 0) lums.push(luma(vid));
        st.progress = t / dur;
      }
      if (HV) { await Promise.race([Promise.all(hvJobs), sleep(5000)]); fr.handSeen = { hand: HV.hand, r: HV.r, l: HV.l, locked: HV.locked, by: HV.hand ? 'racket' : null }; }
      // 라켓으로 못 정했으면(뒤에서 찍어 두 손목이 함께 안 보일 때 등) 손목 움직임으로 추정한다
      if (st.handAuto && !(fr.handSeen && fr.handSeen.hand)) { const mv = moveHand(moveVotes(fr)); fr.handSeen = { ...(fr.handSeen || {}), hand: mv.hand, by: mv.hand ? 'move' : null, ml: mv.l, mr: mv.r }; }
      fr.ball = B.c; fr.ballAsp = B.asp; fr.ballShaky = (B.shaky || 0) / Math.max(1, B.n);
      st.perf = { fast, analyzeMs: Math.round(performance.now() - t0), frames: fr.t.length, ballMs: B.n ? +(B.ms / B.n).toFixed(1) : null };
      const ok = lums.filter(Number.isFinite);
      bright = ok.length ? ok.reduce((a, b) => a + b, 0) / ok.length : NaN;
    }
    if (token !== st.token) return;
    fr.asp = vid.videoWidth > 0 && vid.videoHeight > 0 ? vid.videoWidth / vid.videoHeight : fr.ballAsp; // 학습 모델(스윙 거르기·수준 판정)이 쓰는 화면 가로÷세로
    // 카메라 수평: 실시간 촬영분은 찍을 때 이미 바로 세웠고, 그 밖에는 화면 속 곧은 선으로 기울기를 재어 좌표를 바로 세운다
    if (opts.level) fr.level = opts.level;
    if (opts.ball && !fr.ball) { fr.ball = unpackBall(opts.ball, fr.t.length); fr.ballAsp = opts.ballAsp || 16 / 9; }
    if (Number.isFinite(opts.startAt)) fr.startAt = opts.startAt;
    if (!fr.level || (fr.level.src === 'sensor' && !fr.level.check)) {
      st.busyLabel = '카메라 수평 확인 중';
      const est = await tiltFromVideo(vid, token, fr);
      if (token !== st.token) return;
      if (fr.level) { if (est && est.ok) fr.level.check = { roll: est.roll, ok: Math.abs(est.roll - fr.level.roll) <= 3 }; }
      else if (est && est.ok) applyLevel(fr, levelInfo('lines', est.roll, est));
      else fr.level = { applied: false, src: null, why: est ? est.why : 'few' };
    }
    // 라켓을 보고 손이 정해졌으면 그 손으로 채점한다(점수로 견줘 손을 바꾸는 것은 하지 않는다: 오른손 포핸드와 왼손 백핸드는 자세만으로 구별되지 않는다)
    const seen = st.handAuto && !opts.id && fr.handSeen && fr.handSeen.hand;
    if (seen && seen !== st.hand) { st.hand = seen; localStorage.setItem('swingscan.hand', seen); showHand(); toast(fr.handSeen.by === 'move' ? `손목 움직임을 보고 ${seen === 'R' ? '오른손' : '왼손'}으로 추정해 채점합니다` : `라켓을 ${seen === 'R' ? '오른손' : '왼손'}에 든 것으로 보고 채점합니다`, 4000); }
    // 이 영상의 치는 손을 어떻게 정했나: racket(라켓을 봄)·move(손목 움직임으로 추정)·none(확인 못 함, 지난번 손 그대로)·manual(직접 고름)·saved(예전 기록)
    st.handBy = opts.id ? (opts.handBy || 'saved') : !st.handAuto ? 'manual' : seen ? (fr.handSeen.by || 'racket') : 'none';
    showHand();
    if (st.handBy === 'none') toast(`치는 손을 확인하지 못해 ${st.hand === 'R' ? '오른손' : '왼손'}으로 채점했습니다. 다르면 결과 위에서 바꿔 주세요`, 6000);
    st.fr = fr; st.brightness = bright; st.handFlipped = !!seen; st.causal = !!opts.live; st.rungLock = opts.rung || null; st.fromHistory = !!opts.id; st.task = opts.task || null; st.ox = null; $('oxBar').hidden = true;
    st.sessionId = opts.id || Date.now(); st.date = opts.date || Date.now();
    // 타구음 확인용 소리: 실시간은 촬영 때 적어 둔 것, 그 밖에는 영상 파일에서 풀어 읽는다
    st.snd = opts.sound !== undefined ? opts.sound : await decodeSound(blob);
    if (token !== st.token) return;
    st.shapes = []; redrawShapes();
    reanalyze(false);
    st.mode = 'review';
    await seekTo(vid, 0);
    ui();
    if (!opts.id && (await save())) toast('결과를 기록에 자동으로 저장했습니다');
    // 인식이 끝났음을 알리고 O/X 확인을 부탁한다
    if (!opts.id && st.voice && st.an && st.an.swings.length >= 3) speak(`테스트가 끝났습니다. 스윙 ${st.an.swings.length}개를 찾았고 평균 ${st.an.summary.avg}점입니다. 이제 화면에서 스윙마다 공이 들어갔는지 오 엑스를 눌러 주세요.`);
    vid.playbackRate = Number($('rateSeg').querySelector('.on')?.dataset.v || 1);
    vid.play().catch(() => {});
  } catch (e) {
    if (token !== st.token) return;
    console.error(e);
    st.mode = st.an ? 'review' : 'idle'; ui();
    toast(e.message || '분석 중 문제가 생겼습니다');
  }
}

// 영상에서 고르게 7장을 뽑아 화면 속 곧은 선으로 카메라 기울기를 잰다 (1초 안팎)
async function tiltFromVideo(v, token, fr) {
  const d = v.duration;
  if (!(d > 0) || !v.videoWidth) return null;
  const frames = [];
  for (let k = 0; k < 7; k++) {
    if (token !== st.token) return null;
    const time = (d * (k + 0.5)) / 7;
    await seekTo(v, time);
    try { frames.push({ ...grayOf(v, v.videoWidth, v.videoHeight), box: bodyBox(fr.lm[indexAt(fr.t, time)]) }); } catch (e) { /* 그릴 수 없는 장면 */ }
  }
  try { return estimateTilt(frames); } catch (e) { console.warn('수평 확인 실패', e); return null; }
}
// 사람이 서 있는 자리(0~1). 팔다리를 기둥으로 잘못 보지 않게 그 안의 선은 수평 계산에서 뺀다.
function bodyBox(lm) {
  if (!lm) return null;
  let x0 = 1, y0 = 1, x1 = 0, y1 = 0;
  for (let j = 0; j < 33; j++) { if (lm[j * 4 + 3] < 0.3) continue; x0 = Math.min(x0, lm[j * 4]); x1 = Math.max(x1, lm[j * 4]); y0 = Math.min(y0, lm[j * 4 + 1]); y1 = Math.max(y1, lm[j * 4 + 1]); }
  return x1 > x0 ? [x0, y0, x1, y1] : null;
}
const levelInfo = (src, roll, est) => ({ src, g: gravityOf(roll, 0), roll, lines: est ? { n: est.n, conf: est.conf, support: est.support } : undefined });

// 내 단계(다음에 도전할 단계의 번호)를 기기에 기억해 둔다. 실시간 촬영은 이 단계 기준으로 처음부터 끝까지 채점한다.
const myRung = () => Math.max(0, Math.min(LADDER.length - 1, Number(localStorage.getItem('swingscan.rung')) || 0));
const liveLevel = () => (st.level === 'auto' ? LADDER[myRung()] : st.level);
function reanalyze(doSave = true) {
  if (!st.fr) return;
  const auto = st.level === 'auto';
  st.an = analyze(st.fr, { stroke: st.stroke, hand: st.hand, level: auto && st.rungLock ? st.rungLock : st.level, rungHint: st.an && st.an.ladder ? st.an.ladder.idx : myRung(), neutral: 'auto', brightness: st.brightness, causal: st.causal });
  if (auto && st.rungLock) {
    // 실시간 촬영분: 촬영 때 말해 준 점수와 같도록 그때의 단계 기준을 그대로 쓴다
    const idx = LADDER.indexOf(st.rungLock), stat = ladderStat(st.an);
    st.an.ladder = { auto: true, locked: true, idx, rung: st.rungLock, below: idx > 0 ? LADDER[idx - 1] : null, stat, cleared: stat >= passOf(st.stroke) };
  }
  if (st.an.ladder && st.an.swings.length >= 3 && !st.fromHistory) {
    const L = st.an.ladder;
    localStorage.setItem('swingscan.rung', String(L.locked ? (L.cleared && st.an.swings.length >= 5 ? Math.min(LADDER.length - 1, L.idx + 1) : L.idx) : L.idx));
  }
  st.an.skill = judgeLevel(st.fr, st.an, { hand: st.hand, handBy: st.handBy, stroke: st.stroke });
  st.an.sound = matchHits(st.snd, st.an.swings);
  st.an.ball = ballInfo(st.fr, st.an, st.snd);
  st.sel = st.an.summary ? st.an.summary.bestIdx : 0;
  // 동작·손 설정이 영상과 안 맞아 보이면 더 잘 맞는 설정을 알려 준다 (서브는 구조가 달라 견주지 않는다)
  st.suggest = null;
  if (st.stroke !== 'serve') {
    const base = st.an.summary ? st.an.summary.avg : 0;
    const mixedNow = st.stroke === 'auto';
    for (const stroke of mixedNow ? ['auto'] : ['forehand', 'backhand']) for (const hand of ['R', 'L']) {
      if (stroke === st.stroke && hand === st.hand) continue;
      const a = analyze(st.fr, { stroke, hand, level: st.an.level, neutral: 'auto', causal: st.causal });
      if (a.summary && a.summary.avg >= base + (mixedNow ? 10 : 15) && a.swings.length >= Math.max(2, st.an.swings.length * 0.4) && (!st.suggest || a.summary.avg > st.suggest.avg)) st.suggest = { stroke, hand, avg: a.summary.avg };
    }
  }
  // 손이 '자동'이고 동작을 포핸드나 백핸드로 정해 둔 불러온 영상: 반대 손으로 볼 때 뚜렷이 더 잘 맞으면(위와 같은 기준) 바로 그 손으로 바꾼다.
  // 동작까지 '자동'이면 오른손 포핸드와 왼손 백핸드가 자세만으로는 구별되지 않아 손을 바꾸지 않는다. 실시간 촬영분은 촬영 중에 라켓을 보고 정했으므로 그대로 둔다.
  if (st.handAuto && !st.causal && !st.fromHistory && !st.handFlipped && (st.stroke === 'forehand' || st.stroke === 'backhand')) {
    const other = st.hand === 'R' ? 'L' : 'R', base = st.an.summary ? st.an.summary.avg : 0;
    const a = analyze(st.fr, { stroke: st.stroke, hand: other, level: st.an.level, neutral: 'auto', causal: st.causal });
    if (a.summary && a.summary.avg >= base + 15 && a.swings.length >= Math.max(2, st.an.swings.length * 0.4)) {
      st.hand = other; localStorage.setItem('swingscan.hand', other); showHand();
      st.handFlipped = true; // 한 영상에서 한 번만 (왔다 갔다 하지 않게)
      toast(`${other === 'R' ? '오른손' : '왼손'}으로 보는 쪽이 더 잘 맞아 그렇게 채점했습니다`, 4000);
      return reanalyze(doSave);
    }
  }
  // 포핸드·백핸드 한쪽으로만 보고 있는데 섞인 영상이면 '자동'을 권한다
  if (!st.suggest && (st.stroke === 'forehand' || st.stroke === 'backhand')) {
    const a = analyze(st.fr, { stroke: 'auto', hand: st.hand, level: st.an.level, neutral: 'auto', causal: st.causal });
    const other = a.swings.filter((s) => s.stroke !== st.stroke && s.strokeSure).length;
    if (a.summary && other >= 2 && a.swings.length >= st.an.swings.length + 2) st.suggest = { stroke: 'auto', hand: st.hand, avg: a.summary.avg, mixed: true, n: a.swings.length, other };
  }
  renderResult(); renderChips(); dropCmp(st.sessionId); cmp.val = { A: '', B: '' }; renderCompare();
  if (doSave) save();
}

async function save() {
  const an = st.an;
  if (!an || !an.summary || !st.blob) return false;
  const meta = {
    id: st.sessionId, date: st.date, name: st.name, stroke: st.stroke, hand: st.hand, handBy: st.handBy || 'saved', level: an.level, auto: st.level === 'auto',
    avg: an.summary.avg, best: an.summary.best, scores: an.summary.scores, n: an.swings.length,
    conf: an.quality.conf, hasVideo: st.blob.size <= MAX_SAVE, live: !!st.causal,
    checks: an.summary.per.map((p) => ({ key: p.key, short: p.short, avg: p.avg })),
    skill: an.skill ? { s: an.skill.state, n: an.skill.n } : null, // 수준 판정(기록 탭 표시용)
    task: st.task || null, // 들어간 공 세기(직접 입력): { n: 친 개수, in: 들어간 개수 }
  };
  try {
    await store.saveSession(meta, { blob: meta.hasVideo ? st.blob : null, frames: packFrames(st.fr), brightness: st.brightness, sound: st.snd, ball: st.fr.ball ? packBall(st.fr.ball) : null, ballAsp: st.fr.ballAsp || null, level: st.fr.level || null, startAt: st.fr.startAt ?? null });
    navigator.storage?.persist?.();
  } catch (e) {
    try {
      meta.hasVideo = false;
      await store.saveSession(meta, { blob: null, frames: packFrames(st.fr), brightness: st.brightness, sound: st.snd, ball: st.fr.ball ? packBall(st.fr.ball) : null, ballAsp: st.fr.ballAsp || null, level: st.fr.level || null, startAt: st.fr.startAt ?? null });
      toast('저장 공간이 부족해 점수만 기록했습니다');
    } catch (e2) { toast('기록을 저장하지 못했습니다'); await refreshSessions(); return false; }
  }
  await refreshSessions();
  return true;
}
async function refreshSessions() {
  try { st.sessions = await store.listSessions(); } catch (e) { st.sessions = []; }
  renderHistory(); renderCompare();
}

// ───────── 실시간 카메라 ─────────
// 블루투스 이어폰의 마이크가 잡히면 이어폰이 통화 모드로 바뀌어 코치 목소리가 뭉개진다.
// 그래서 휴대폰 본체 마이크가 따로 있으면 그쪽으로 바꿔 잡는다(타구음도 본체 마이크가 더 잘 들린다).
const BT_MIC = /bluetooth|headset|hands-?free|airpods|buds|earbud|블루투스|이어폰|헤드셋/i;
async function preferPhoneMic(stream, audio) {
  try {
    const tr = stream.getAudioTracks()[0];
    if (!tr || !BT_MIC.test(tr.label)) return;
    const devs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput' && d.label && !BT_MIC.test(d.label) && d.deviceId !== 'default' && d.deviceId !== 'communications');
    if (!devs.length) return;
    const alt = await navigator.mediaDevices.getUserMedia({ audio: { ...audio, deviceId: { exact: devs[0].deviceId } } });
    stream.removeTrack(tr); tr.stop(); stream.addTrack(alt.getAudioTracks()[0]);
  } catch (e) { /* 바꾸지 못하면 처음 잡힌 마이크로 계속 */ }
}
// 실시간 촬영을 시작할 때 카메라 기울기를 정한다: 기울기 센서가 있으면 센서, 없으면(컴퓨터 웹캠 등) 화면 속 곧은 선으로 한 번 잰다
async function startLevel(front, hasSensor) {
  if (hasSensor) {
    for (let k = 0; k < 8 && !sensorGravity(front); k++) await sleep(80);
    const g = sensorGravity(front);
    if (g) return { src: 'sensor', g, sum: [0, 0, 0], n: 0 };
    // 센서는 있는데 폰을 눕혀 들고 있어 아직 아래 방향을 못 쓰는 경우: 세우면 그때부터 센서로 잰다
    if (sensorAlive()) return { src: 'sensor', g: null, sum: [0, 0, 0], n: 0 };
  }
  const frames = [];
  for (let k = 0; k < 5; k++) { try { frames.push(grayOf(cam, cam.videoWidth, cam.videoHeight)); } catch (e) { /* 아직 장면 없음 */ } await sleep(120); }
  let est = null;
  try { est = estimateTilt(frames); } catch (e) { console.warn('수평 확인 실패', e); }
  if (est && est.ok) return { src: 'lines', g: gravityOf(est.roll, 0), est };
  return { src: null, g: null, why: est ? est.why : 'few' };
}
async function startLive() {
  if (st.live || st.mode === 'analyzing') return;
  const sensorP = startSensor(); // 단추를 누른 바로 그 순간에 불러야 아이폰이 허락 창을 띄운다
  let stream;
  try {
    const video = { facingMode: { ideal: st.selfie ? 'user' : 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } };
    // 타구음을 있는 그대로 담으려고 통화용 소리 다듬기(울림 제거·소음 줄이기·자동 음량)는 끈다
    const audio = st.mic ? { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 } : false;
    try { stream = await navigator.mediaDevices.getUserMedia({ video, audio }); } catch (e) {
      if (!audio) throw e;
      stream = await navigator.mediaDevices.getUserMedia({ video, audio: false }); // 마이크만 막힌 경우: 영상만으로 계속
      toast('마이크를 쓸 수 없어 소리 없이 촬영합니다', 4000);
    }
    if (audio) await preferPhoneMic(stream, audio);
  } catch (e) {
    toast(e && e.name === 'NotAllowedError' ? '카메라 사용이 허용되지 않았습니다. 주소창의 카메라 권한을 확인해 주세요.'
      : e && e.name === 'NotFoundError' ? '연결된 카메라가 없습니다.' : '카메라를 열 수 없습니다.', 5000);
    return;
  }
  st.token++;
  vid.pause();
  try {
    cam.srcObject = stream;
    await cam.play();
    st.mode = 'analyzing'; st.progress = 0; st.busyLabel = '자세 인식 엔진 준비 중'; ui();
    await initPose('lite');
    newStream();
    // 치는 손 자동: 라켓 찾는 모델을 함께 준비한다. 못 불러오면 고른 손 그대로 간다.
    let handSt = null;
    if (st.handAuto) { try { await Promise.race([initRacket(), sleep(8000).then(() => { throw new Error('slow'); })]); handSt = newHandState(); } catch (e) { handSt = null; } }
    const front = ((stream.getVideoTracks()[0].getSettings?.() || {}).facingMode || (st.selfie ? 'user' : 'environment')) === 'user';
    const lvl = await startLevel(front, await sensorP);
    const chunks = [];
    const hasMic = stream.getAudioTracks().length > 0;
    const mime = (hasMic ? ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs=avc1.42E01E,opus', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']
      : ['video/mp4;codecs=avc1.42E01E', 'video/webm;codecs=vp9', 'video/webm']).find((m) => MediaRecorder.isTypeSupported(m));
    const tap = hasMic ? await Promise.race([tapSound(stream), sleep(1500).then(() => null)]) : null;
    const rec = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: st.target ? 5e6 : 2.5e6 } : undefined);
    rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    rec.start(1000);
    st.live = { ball: BALL_ON ? { F: null, c: [], off: false } : null, balls: [], stream, fr: newFrames(), t0: performance.now(), lastT: -1, lastAn: 0, gap: 300, saidTI: -1, mirror: st.selfie, level: liveLevel(), an: null, rec, chunks, lock: null, tap, front, lvl,
      body: { run: null, last: undefined, at: null, asked: false }, hand: handSt, mv: st.handAuto ? { votes: [], lastT: -1, at: 0, hand: null, asked: false } : null, vf: null, vfAt: 0, vfM: -1, vfOff: null, lastId: -1, hist: [], runBase: 0, dts: [], tims: [], timedTI: -1 };
    watchFrames(st.live);
    // 화면이 꺼지면 분석도 멈추므로 촬영 중에는 화면을 켜 둔다
    if (navigator.wakeLock) navigator.wakeLock.request('screen').then((l) => { if (st.live) st.live.lock = l; else l.release(); }, () => {});
    if (st.voice) speak('테스트를 시작합니다. 전신이 보이게 서면 준비됐어요 하고 알려 드립니다. 그다음 같은 동작을 여덟 개 이상 쳐 주세요. 다 치면 연습 끝내기를 눌러 주세요.');
    if (hasMic && st.voice) toast('소리도 녹음합니다. 이어폰에서 코치 목소리가 뭉개지면 「소리 녹음」을 끄세요.', 5000);
    st.mode = 'live'; ui();
  } catch (e) {
    stream.getTracks().forEach((t) => t.stop());
    stopSensor();
    st.mode = st.an ? 'review' : 'idle'; ui();
    toast('실시간 분석을 시작하지 못했습니다');
  }
}
// 카메라가 새 장면을 내놓을 때마다 그 장면의 시각을 적어 둔다. 장면을 '계산한 시각'이 아니라 '찍힌 시각'을 써야
// 계산이 밀릴 때도 손목 속도가 흔들리지 않는다(시각이 15ms만 흔들려도 스윙 셋 중 하나를 놓쳤다).
function watchFrames(L) {
  if (!cam.requestVideoFrameCallback) return;
  const step = (now, meta) => {
    if (st.live !== L) return;
    // 장면마다 붙어 오는 고유 시각(mediaTime)의 간격이 가장 정확하다. 그 시각을 이 기기 시계에 한 번 맞춰 두고(가장 덜 밀린 때 기준),
    // 두 시계가 조금씩 벌어지는 것만 천천히 따라간다. 고유 시각이 없으면 찍힌 시각·화면에 나올 시각을 쓴다.
    const m = meta.mediaTime * 1000, c = meta.captureTime, d = meta.expectedDisplayTime;
    let tt;
    if (Number.isFinite(m) && m > L.vfM) {
      // 0.25초 넘게 벌어지면(카메라가 잠깐 멈췄다 이어짐) 그 자리에서 다시 맞춘다
      L.vfOff = L.vfOff === null || now - m - L.vfOff > 250 ? now - m : Math.min(L.vfOff + 0.02, now - m);
      L.vfM = m; tt = m + L.vfOff;
    } else tt = Number.isFinite(c) && Math.abs(c - now) < 500 ? c : Number.isFinite(d) && Math.abs(d - now) < 500 ? d : now;
    L.vf = { id: meta.presentedFrames, t: tt };
    L.vfAt = now;
    cam.requestVideoFrameCallback(step);
  };
  cam.requestVideoFrameCallback(step);
}
// 실시간 분석은 최근 25초만 다시 계산한다. 처음부터 다시 계산하면 오래 찍을수록 계산이 길어져 그동안 카메라 장면을 놓친다
// (5분이면 한 번에 0.1초 넘게 멈춤). 6초 넘게 지난 스윙은 그때 값으로 굳혀 두고 이어 붙인다.
const LIVE_WIN = 25, LIVE_FREEZE = 6;
function liveAnalyze(L, t) {
  const fr = L.fr;
  let sub = fr;
  if (t > LIVE_WIN + 5) { const i0 = Math.max(0, indexAt(fr.t, t - LIVE_WIN)); sub = { t: fr.t.slice(i0), lm: fr.lm.slice(i0), w: fr.w.slice(i0) }; }
  const an = analyze(sub, { stroke: st.stroke, hand: st.hand, level: L.level, neutral: 'auto', live: true, causal: true, runBase: L.runBase, startAt: L.body.at ?? 1e9 });
  const lastT = L.hist.length ? L.hist[L.hist.length - 1].tI : -1e9;
  const fresh = an.swings.filter((s) => s.tI > lastT + 0.5);
  for (const s of fresh) {
    const tm = L.tims.find((x) => Math.abs(x.tI - s.tI) < 0.1);
    if (tm) s.timing = tm.timing;
    const bl = L.balls.find((x) => Math.abs(x.tI - s.tI) < 0.1);
    if (bl) s.ball = bl.ball;
    if (s.tI < t - LIVE_FREEZE) { L.hist.push(s); L.runBase = Math.max(L.runBase, s.peakSpeed); }
  }
  an.swings = L.hist.concat(fresh.filter((s) => s.tI >= t - LIVE_FREEZE));
  an.swings.forEach((s, k) => { s.n = k + 1; });
  if (an.swings.length) an.summary = { ...(an.summary || {}), avg: Math.round(an.swings.reduce((a, s) => a + s.score, 0) / an.swings.length) };
  return an;
}
// 치는 손 자동 판별: 0.5초에 한 번 화면에서 라켓을 찾아 어느 손목에 붙어 있는지 표를 쌓는다.
// 스윙 전에 2표 앞서면 그 손으로 정하고, 첫 스윙들을 치는 동안에도 계속 보다가 4표 앞서면 굳히고 그만 본다.
// 라켓 찾기는 일꾼에서 돌아 자세 인식을 막지 않는다. 앞의 것이 아직 안 끝났으면 이번 장면은 건너뛴다.
function liveHandStep(L, lm, t) {
  const H = L.hand;
  if (H.locked || H.off || H.fly || t - H.last < 0.5 || !cam.videoWidth) return;
  H.last = t; H.fly = true;
  const t0 = performance.now(), sw = cam.videoWidth, sh = cam.videoHeight, at = Float32Array.from(lm);
  racketBoxes(cam, at, sw, sh).then((boxes) => {
    H.fly = false; H.ms.push(performance.now() - t0);
    if (st.live !== L) return;
    const hand = handStep(H, voteFrom(at, boxes, sw, sh), t);
    if (!hand || hand === st.hand) return;
    st.hand = hand; localStorage.setItem('swingscan.hand', hand); showHand();
    L.hist = []; L.runBase = 0; L.lastAn = 0; // 손이 바뀌었으니 지금까지의 스윙은 새 손 기준으로 다시 잰다
    toast(`라켓을 ${hand === 'R' ? '오른손' : '왼손'}에 든 것으로 보고 채점합니다`, 4000);
    if (st.voice) speak(hand === 'R' ? '오른손으로 봅니다.' : '왼손으로 봅니다.');
  }, () => { H.fly = false; H.off = true; });
}
// 라켓으로 치는 손을 못 정한 동안의 보조: 2초마다 최근 8초의 손목 움직임 표를 쌓아 추정하고,
// 그래도 모르면 한 번만 "확인하지 못했다"고 알린다(지난번 손을 말없이 쓰면 포핸드·백핸드가 통째로 뒤바뀐 채 끝까지 간다).
function liveHandCheck(L, t) {
  const M = L.mv;
  if (!M || M.hand || (L.hand && L.hand.hand)) return;
  if (t - M.at >= 2) {
    M.at = t;
    for (const x of moveVotes(L.fr, Math.max(0, indexAt(L.fr.t, t - 8)))) if (x.t > M.lastT) { M.votes.push(x); M.lastT = x.t; }
    const hand = moveHand(M.votes).hand;
    if (hand) {
      M.hand = hand;
      if (hand === st.hand) return;
      st.hand = hand; localStorage.setItem('swingscan.hand', hand); showHand();
      L.hist = []; L.runBase = 0; L.lastAn = 0; // 손이 바뀌었으니 지금까지의 스윙은 새 손 기준으로 다시 잰다
      toast(`손목 움직임을 보고 ${hand === 'R' ? '오른손' : '왼손'}으로 추정해 채점합니다`, 4000);
      if (st.voice) speak(hand === 'R' ? '오른손으로 봅니다.' : '왼손으로 봅니다.');
      return;
    }
  }
  // 알리는 때: 전신이 들어오고 5초가 지났고, 방금 친 스윙의 코치 말과 겹치지 않을 때
  if (M.asked || L.body.at === null || t - L.body.at < 5) return;
  const sw = L.an ? L.an.swings : [];
  if (sw.length && t - sw[sw.length - 1].tI < 2.5) return;
  M.asked = true;
  const name = st.hand === 'R' ? '오른손' : '왼손';
  toast(`치는 손을 아직 확인하지 못해 ${name}으로 채점하고 있습니다. 다르면 멈추고 치는 손을 골라 주세요`, 6000);
  if (st.voice) speak(`치는 손을 확인하지 못했습니다. ${name}으로 봅니다.`);
}
// 실시간 공 찾기: 장면마다 후보를 적는다. 기기가 느려 장면당 14ms 넘게 걸리면 이 촬영에서는 끈다(자세 인식이 먼저다).
function liveBallStep(L, lm) {
  const B = L.ball, i = B.c.length;
  B.c.push(null);
  if (B.off || !cam.videoWidth) return;
  if (!B.F) {
    // 카메라 화면을 본 화면에서 읽어 오면 장면당 10ms 넘게 자세 인식을 붙잡는다. 줄인 그림만 일꾼에게 넘기고(0.4ms) 읽기·찾기는 거기서 한다.
    try {
      const [w, h] = ballSize(cam.videoWidth, cam.videoHeight);
      Object.assign(B, { F: true, w, h, asp: cam.videoWidth / cam.videoHeight, sent: 0, got: 0, fly: 0, wk: new Worker(new URL('./ball-worker.js', import.meta.url), { type: 'module' }) });
      B.wk.onmessage = (e) => { B.fly--; if (e.data.c) { B.c[e.data.id] = e.data.c; B.got++; if (e.data.shaky) B.shaky = (B.shaky || 0) + 1; } };
      B.wk.onerror = () => { B.off = true; };
    } catch (e) { B.off = true; return; }
  }
  if (B.fly >= 2) return; // 일꾼이 두 장면 넘게 밀려 있으면 이 장면은 건너뛴다
  const caps = bodyCaps(lm, B.w, B.h), msg = { id: i, w: B.w, h: B.h, caps };
  B.sent++; B.fly++;
  // 장면을 통째로 넘길 수 있으면(복사 없이 바로) 그렇게 하고, 안 되는 기기에서는 줄인 그림을 만들어 넘긴다
  if (window.VideoFrame) {
    try { const vf = new VideoFrame(cam); B.wk.postMessage({ ...msg, bmp: vf }, [vf]); return; } catch (e) { /* 아래 방식으로 */ }
  }
  if (!window.createImageBitmap) { B.off = true; return; }
  createImageBitmap(cam, { resizeWidth: B.w, resizeHeight: B.h, resizeQuality: 'low' })
    .then((bmp) => { if (st.live === L && !B.off) B.wk.postMessage({ ...msg, bmp }, [bmp]); else { bmp.close(); B.fly--; } })
    .catch(() => { B.fly--; });
}
// 방금 스윙의 공·바운드: 임팩트 앞 2.5초의 후보만으로 궤적을 만든다
function liveBall(L, s, snd) {
  const B = L.ball, fr = L.fr;
  if (!B || !B.wk || B.off) return null;
  const i0 = Math.max(0, indexAt(fr.t, s.tI - 2.5)), i1 = Math.min(fr.t.length, indexAt(fr.t, s.tI + 0.15) + 1);
  const sub = { t: fr.t.slice(i0, i1), lm: fr.lm.slice(i0, i1) };
  const ev = ballEvents([s], sub, buildTracks(sub.t, B.c.slice(i0, i1), B.asp), st.hand);
  if (snd) { const d = L.dts.slice().sort((a, b) => a - b); fuseSound(ev, snd, d.length >= 3 ? d[d.length >> 1] : 0); }
  return ev[0];
}
// 카메라 수평 맞추기: 촬영을 시작하고 전신이 잡히기 전(폰을 세우는 동안)에만 보여 준다. 기울기 센서가 있을 때만.
// 옆 기울기 2° 안이면 맞은 것으로 본다. 옆으로 5~10° 기울면 어깨 기울기 값이 2~4° 틀어진다(research/tools/tilt_exp.mjs).
// 앞뒤로 숙인 각도는 값에 거의 영향이 없어(같은 시험) 많이 숙였을 때(25° 넘게)만 알린다.
const LEVEL_OK = 2, PITCH_WARN = 25;
function levelGuide(L, t) {
  const el = $('lvlGuide'), lv = L.lvl, on = L.body.at === null && lv.src === 'sensor';
  if (el.hidden === on) el.hidden = !on;
  const G = (L.lvlUi ??= { okAt: null, badAt: null, said: null, reset: false });
  // 자리를 잡은 뒤의 기울기만 기록에 남긴다(폰을 세우느라 움직인 동안의 값은 버린다)
  if (!on) { if (!G.reset && lv.src === 'sensor') { G.reset = true; lv.sum = [0, 0, 0]; lv.n = 0; } return; }
  const up = !!lv.g && !!sensorGravity(L.front);
  el.classList.toggle('flat', !up);
  if (!up) { el.classList.remove('ok'); $('lvlText').textContent = '폰을 세워 주세요'; $('lvlSub').textContent = '세워 두면 수평이 맞는지 알려 드려요'; G.okAt = G.badAt = null; return; }
  const tl = tiltOf(lv.g), a = Math.abs(tl.roll), ok = a <= LEVEL_OK;
  el.classList.toggle('ok', ok);
  // 선은 실제 가로줄(지평선)을 따라간다: 폰을 돌려 점선과 겹치면 수평이다
  $('lvlLine').style.transform = `rotate(${(Math.max(-30, Math.min(30, tl.roll)) * (L.mirror ? 1 : -1)).toFixed(1)}deg)`;
  $('lvlText').textContent = ok ? '수평이 맞았어요' : `옆으로 ${Math.round(a)}° 기울었어요`;
  const p = Math.abs(tl.pitch) > PITCH_WARN ? `카메라가 많이 ${tl.pitch > 0 ? '숙여져' : '젖혀져'} 있어요(${Math.round(Math.abs(tl.pitch))}°). 조금 세워 주세요.` : '';
  $('lvlSub').textContent = ok ? p || '이대로 두고 자리로 가세요' : '주황 선이 점선과 겹치게 폰을 돌려 주세요';
  if (ok) { G.badAt = null; G.okAt ??= t; } else { G.okAt = null; G.badAt ??= t; }
  if (!st.voice) return;
  if (ok && G.said !== 'ok' && t - G.okAt > 1.2) { G.said = 'ok'; speak('수평이 맞았어요.'); }
  else if (!ok && G.said === null && t - G.badAt > 4) { G.said = 'bad'; speak('카메라가 옆으로 기울었어요. 화면의 선을 보고 맞춰 주세요.'); }
}
function liveTick() {
  const L = st.live, now = performance.now(), t = (now - L.t0) / 1000;
  // 장면 시각을 알려 주는 기능이 있으면 그것으로 새 장면인지 가리고, 없거나 1초 넘게 소식이 없으면 예전 방식으로 돌아간다
  const byVf = !!L.vf && now - L.vfAt < 1000;
  if (cam.readyState >= 2 && (byVf ? L.vf.id !== L.lastId : cam.currentTime !== L.lastT)) {
    L.lastT = cam.currentTime;
    let tf = t;
    if (byVf) { L.lastId = L.vf.id; tf = Math.min(t, (L.vf.t - L.t0) / 1000); }
    const tLast = L.fr.t.length ? L.fr.t[L.fr.t.length - 1] : -1;
    if (tf <= tLast + 0.004) tf = tLast + 0.004; // 시각은 항상 커져야 한다
    const r = detect(cam, now - L.t0);
    // 카메라가 기울어 있으면 그만큼 관절 좌표를 바로 세워 담는다
    const lv = L.lvl;
    if (lv.src === 'sensor') { const g = sensorGravity(L.front); if (g) { lv.g = smoothGravity(lv.g, g); lv.sum[0] += lv.g[0]; lv.sum[1] += lv.g[1]; lv.sum[2] += lv.g[2]; lv.n++; } }
    // 전신이 화면에 들어와 자리를 잡은 시각부터 스윙을 센다 (그 전의 걸어가기·몸 돌리기는 세지 않는다)
    if (L.body.at === null && bodyStep(L.body, tf, r ? r.lm : null) !== null && st.voice) speak('준비됐어요.');
    if (L.body.at === null && !L.body.asked && t > 10) { L.body.asked = true; if (st.voice) speak('전신이 보이게 서 주세요.'); toast('머리부터 발까지 화면에 들어오면 스윙을 세기 시작합니다', 5000); }
    if (L.hand && r) liveHandStep(L, r.lm, tf);
    if (L.ball) liveBallStep(L, r ? r.lm : null);
    L.fr.t.push(tf); L.fr.lm.push(r ? r.lm : null); L.fr.w.push(r ? (lv.g ? levelWorld(r.w, levelMatrix(rollOnly(lv.g))) : r.w) : null);
  }
  if (!L.an || now - L.lastAn > L.gap) {
    L.an = liveAnalyze(L, t);
    L.lastAn = now; L.gap = Math.max(300, (performance.now() - now) * 8); // 오래 찍어 계산이 무거워지면 간격을 늘린다
    sayNewSwing(L, t);
    liveHandCheck(L, t);
  }
  levelGuide(L, t);
  drawScan(ctx, { an: L.an, fr: L.fr, time: t, source: cam, srcW: cam.videoWidth, srcH: cam.videoHeight, mirror: L.mirror, live: true, waitBody: L.body.at === null, target: st.target, skeleton: st.skeleton });
  const sw = L.an.swings;
  // 사용자가 끝낼 때까지 계속 찍는다. 다만 기기 메모리를 지키려고 30분이 되면 저장하고 멈춘다.
  if (t > 1800) { toast('30분이 되어 저장하고 멈췄습니다', 5000); stopLive(true); }
}
// 방금 끝난 스윙을 한 번만 말한다. 임팩트 0.85초 뒤, 손이 잦아든 다음에 말해 준비 동작을 스윙으로 잘못 보고 먼저 말하는 일을 막는다.
function sayNewSwing(L, t) {
  if (!st.voice) return;
  const sw = L.an.swings;
  let k = -1;
  for (let i = sw.length - 1; i >= 0; i--) if (t >= Math.max(sw[i].tScore, sw[i].tI + 0.85) && sw[i].tI > L.saidTI + 1.0) { k = i; break; }
  if (k < 0) return;
  const s = sw[k];
  // 손이 아직 빠르게 움직이는 중이면 조금 더 기다린다(길어야 임팩트 1.6초 뒤까지). 테이크백의 작은 속도 봉우리가 스윙으로 잡힌 채
  // 0.85초가 지나면, 0.9초 뒤에 오는 진짜 임팩트보다 먼저 말해 버리고 진짜 스윙은 건너뛰었다.
  const S = L.an.S;
  let moving = 0, after = 0;
  for (let i = S.n - 1; i >= 0 && S.t[i] > s.tI + 0.15; i--) {
    if (S.speed[i] > after) after = S.speed[i];
    if (S.t[i] > S.t[S.n - 1] - 0.25 && S.speed[i] > moving) moving = S.speed[i];
  }
  if (moving >= s.peakSpeed * 0.6 && t < s.tI + 1.6) return;
  // 이 봉우리 뒤에 더 빠른 움직임이 이미 나왔으면 그쪽이 진짜 임팩트다(맨 끝 0.7초는 아직 스윙으로 세지 않으므로 여기서 따로 본다)
  if (after > s.peakSpeed && t < s.tI + 2.5) return;
  let prev = null;
  for (let i = k - 1; i >= 0; i--) if (sw[i].stroke === s.stroke) { prev = sw[i]; break; }
  // 타구음으로 본 타점 타이밍: 타구마다 (소리 − 영상) 차이를 이 촬영의 앞선 타구들과 견준다. 말하지 않고 지나간 스윙도 차례대로 잰다.
  if (L.tap) {
    let snd = null;
    for (let i = 0; i <= k; i++) {
      const x = sw[i];
      if (x.timing !== undefined || x.tI <= L.timedTI) continue;
      snd = snd || L.tap.peek(L.t0);
      const h = hitAt(snd, x);
      if (h && h.hit) { x.timing = timingOf(L.dts, h.dt) || { off: null }; L.dts.push(h.dt); } else x.timing = { off: null, miss: true };
      L.tims.push({ tI: x.tI, timing: x.timing }); L.timedTI = x.tI;
    }
  }
  // 공·바운드: 바운드가 보였으면 준비 판단을 바운드 기준으로 한다
  if (s.ball === undefined && L.ball) { s.ball = liveBall(L, s, L.tap ? L.tap.peek(L.t0) : null); L.balls.push({ tI: s.tI, ball: s.ball }); }
  const line = coachLine(s, prev, L.an);
  if (!line) return; // 말하지 않기로 한 움직임은 '말한 스윙'으로 치지 않는다 (바로 뒤의 진짜 스윙을 막지 않게)
  L.saidTI = s.tI;
  speak(line);
}
async function stopLive(keep) {
  const L = st.live;
  if (!L) return;
  st.live = null;
  $('lvlGuide').hidden = true;
  st.mode = 'analyzing'; st.busyLabel = '촬영 정리 중'; st.progress = 1; ui();
  const stopped = once(L.rec, 'stop');
  try { L.rec.stop(); await Promise.race([stopped, sleep(3000)]); } catch (e) { /* 이미 멈춤 */ }
  const sound = L.tap ? L.tap.stop(L.t0) : null;
  if (sound) sound.mic = (L.stream.getAudioTracks()[0] || {}).label || '';
  L.stream.getTracks().forEach((t) => t.stop());
  cam.srcObject = null;
  stopSensor();
  if (L.lvl.g) {
    const g = L.lvl.n ? [L.lvl.sum[0] / L.lvl.n, L.lvl.sum[1] / L.lvl.n, L.lvl.sum[2] / L.lvl.n] : L.lvl.g, tl = tiltOf(g);
    L.fr.level = { ...levelInfo(L.lvl.src, tl.roll, L.lvl.est), applied: true };
  } else L.fr.level = { applied: false, src: null, why: L.lvl.why };
  L.fr.startAt = L.body.at ?? 1e9;
  // 치는 손: 라켓으로 정했으면 그 손, 아니면 찍은 것 전체의 손목 움직임으로 한 번 더 추정한다(촬영 중보다 표가 많다)
  if (st.handAuto) {
    if (L.hand && L.hand.hand) L.fr.handSeen = { hand: L.hand.hand, by: 'racket' };
    else { const mv = moveHand(moveVotes(L.fr)); L.fr.handSeen = { hand: mv.hand, by: mv.hand ? 'move' : null, ml: mv.l, mr: mv.r }; }
  }
  if (L.ball && L.ball.wk) { L.ball.off = true; try { L.ball.wk.terminate(); } catch (e) { /* 이미 끝남 */ } L.fr.ball = L.ball.c; L.fr.ballAsp = L.ball.asp; L.fr.ballShaky = (L.ball.shaky || 0) / Math.max(1, L.ball.got); st.liveBall = { frames: L.ball.c.length, sent: L.ball.sent, got: L.ball.got }; }
  if (L.lock) L.lock.release().catch(() => {});
  if (st.voice) { if (keep && L.an && L.an.swings.length) speak(closingLine(L.an)); else hush(); }
  if (!keep || L.fr.t.length < 10) { st.mode = st.an ? 'review' : 'idle'; ui(); return; }
  const stamp = new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
  await loadVideo(new Blob(L.chunks, { type: L.rec.mimeType || 'video/webm' }), `실시간 촬영 ${stamp}`, { frames: L.fr, live: true, sound, rung: st.level === 'auto' ? L.level : null });
}

// ───────── 화면 그리기 ─────────
function loop() {
  requestAnimationFrame(loop);
  if (st.ox && st.mode === 'review' && !vid.paused && vid.currentTime >= st.ox.end) vid.pause(); // O/X 확인: 친 뒤 2.5초까지만 보여 준다
  const cfg = STROKES[st.stroke];
  if (st.mode === 'idle') {
    drawIdle(ctx, `연습 시작을 누르거나 ${cfg.name} 영상을 불러오세요`, ['전신이 보이게 · 2~4m 거리', cfg.key === 'serve' ? '정면 또는 옆에서 · 밝은 곳' : '뒤나 비스듬한 뒤에서 · 밝은 곳', '같은 동작을 8개 이상 연속으로', '영상은 이 기기 밖으로 나가지 않습니다']);
  } else if (st.mode === 'analyzing') {
    drawProgress(ctx, st.progress, st.busyLabel, st.partial);
    $('busyText').textContent = `${st.busyLabel} ${Math.round(st.progress * 100)}%`;
  } else if (st.mode === 'live' && st.live) {
    liveTick();
  } else if (st.mode === 'review' && st.an) {
    const t = vid.currentTime;
    if (!st.exactBusy) drawReview(t);
    syncTransport(t);
  }
  if (st.tab === 'compare') cmpTick();
}
let lastChip = -2;
function syncTransport(t) {
  const d = vid.duration || 0;
  if (document.activeElement !== $('scrub')) $('scrub').value = d ? Math.round((t / d) * 1000) : 0;
  $('time').textContent = `${t.toFixed(1)} / ${d.toFixed(1)}초`;
  $('btnPlay').textContent = vid.paused ? '▶' : '❚❚';
  const k = stateAt(st.an, t).k;
  if (k !== lastChip) {
    lastChip = k;
    $('chips').querySelectorAll('.chip').forEach((c, i) => c.classList.toggle('on', i === k));
  }
}
function ui() {
  const review = st.mode === 'review', busy = st.mode === 'analyzing';
  if (!busy && st.partial) { st.partial = null; showPartial(); }
  $('controls').hidden = !review;
  $('busy').hidden = !busy;
  $('btnCancel').hidden = !!st.live || st.busyLabel === '촬영 정리 중';
  $('btnCam').textContent = st.mode === 'live' ? '연습 끝내기' : '연습 시작';
  $('btnCam').classList.toggle('danger', st.mode === 'live'); $('btnCam').classList.toggle('primary', st.mode !== 'live');
  $('btnAgain').hidden = !review; $('btnAgain').textContent = st.causal ? '다시 연습 시작' : '카메라로 연습 시작';
  $('btnFace').classList.toggle('on', st.selfie); $('btnFace').textContent = st.selfie ? '셀카 카메라' : '후면 카메라'; $('btnFace').disabled = st.mode === 'live';
  $('btnMic').classList.toggle('on', st.mic); $('btnMic').textContent = st.mic ? '소리 녹음 켬' : '소리 녹음 끔'; $('btnMic').disabled = st.mode === 'live';
  $('btnVoice').classList.toggle('on', st.voice); $('btnVoice').textContent = st.voice ? '음성 코치 켬' : '음성 코치 끔'; $('btnVoice').hidden = !voiceSupported;
  $('btnResult').classList.toggle('on', st.showResult);
  $('btnExport').disabled = st.exporting || !st.an || !st.an.summary;
  $('btnPng').disabled = !st.an || !st.an.summary;
}
// 분석 중에 먼저 찾은 스윙(중간 채점)을 진행 표시 아래에 보여 준다
function showPartial() {
  const el = $('busyFound'), p = st.partial;
  el.hidden = !p;
  if (!p) { el.innerHTML = ''; return; }
  el.innerHTML = `<div class="hint">지금까지 스윙 ${p.swings.length}개${p.avg != null ? ` · 평균 ${p.avg}점` : ''} (다 읽으면 확정)</div>`
    + `<div class="chips">${p.swings.map((s) => `<span class="chip"><i>${s.n}회${s.stroke ? (s.stroke === 'backhand' ? ' 백' : s.stroke === 'serve' ? ' 서브' : ' 포') : ''}</i>${s.score}</span>`).join('')}</div>`
    + (p.line ? `<div class="early-line">${p.swings.length}회 · ${esc(p.line)}</div>` : '');
}
function renderChips() {
  const an = st.an;
  $('chips').innerHTML = an ? an.swings.map((s) => `<button class="chip" data-k="${s.n - 1}"><i>${s.n}회${s.stroke ? (s.stroke === 'backhand' ? ' 백' : ' 포') : ''}</i>${s.score}</button>`).join('') : '';
  lastChip = -2;
}
function jumpTo(k, play = true) {
  const s = st.an && st.an.swings[k];
  if (!s) return;
  st.showResult = false; ui();
  vid.currentTime = Math.max(0, s.tI - 1.0);
  if (play) vid.play().catch(() => {});
}

// ───────── 분석 결과 탭 ─────────
const pctTxt = (v) => `${Math.round(v * 100)}%`;
function chainSvg(s) {
  const w = 520, h = 150, x0 = 90, x1 = 500, lo = -450, hi = 60;
  const X = (ms) => x0 + ((Math.max(lo, Math.min(hi, ms)) - lo) / (hi - lo)) * (x1 - x0);
  let g = `<line x1="${X(0)}" y1="12" x2="${X(0)}" y2="${h - 24}" stroke="#d9b45a" stroke-width="2" stroke-dasharray="4 4"/><text x="${X(0)}" y="${h - 6}" fill="#d9b45a" font-size="12" text-anchor="middle">임팩트</text>`;
  [-400, -300, -200, -100].forEach((ms) => { g += `<line x1="${X(ms)}" y1="12" x2="${X(ms)}" y2="${h - 24}" stroke="#1f3f3d"/><text x="${X(ms)}" y="${h - 6}" fill="#8ea3a0" font-size="11" text-anchor="middle">${ms}ms</text>`; });
  s.chain.forEach((c, i) => {
    const y = 24 + i * 28, ok = Number.isFinite(c.ms);
    g += `<text x="8" y="${y + 5}" fill="#f2f4f0" font-size="13">${c.label}</text><line x1="${x0}" y1="${y}" x2="${x1}" y2="${y}" stroke="#15302f" stroke-width="6" stroke-linecap="round"/>`;
    if (ok) g += `<circle cx="${X(c.ms)}" cy="${y}" r="8" fill="${i === 3 ? '#8fb4ff' : '#d9b45a'}"/>`;
    if (ok && i < 3 && Number.isFinite(s.chain[i + 1].ms)) g += `<line x1="${X(c.ms)}" y1="${y}" x2="${X(s.chain[i + 1].ms)}" y2="${y + 28}" stroke="rgba(217,180,90,.5)" stroke-width="2"/>`;
  });
  return `<svg viewBox="0 0 ${w} ${h}" width="100%" role="img" aria-label="힘 전달 순서 그래프">${g}</svg>`;
}
const GUIDE = `<div class="card"><h3>이렇게 찍으면 정확합니다</h3><p class="sub">카메라 1대로 몸의 각도를 추정하기 때문에 촬영 조건이 결과를 좌우합니다.</p>
<ol class="guide"><li>머리부터 발까지 <b>전신</b>이 화면에 들어오게</li><li>카메라는 허리~가슴 높이, <b>2~4m</b> 거리에 고정</li><li>포핸드·백핸드는 <b>뒤나 비스듬한 뒤</b>에서(등이 보이게), 서브는 정면 또는 옆에서</li><li>밝은 곳에서, 뒤에 다른 사람이 지나가지 않게</li><li>같은 동작을 <b>8개 이상</b> 연속으로 (채점은 3개부터, 수준 판정은 8개부터)</li></ol></div>
<div class="card"><h3>무엇을 보여 주나요</h3><p class="sub">스윙을 자동으로 나눠 100점 만점으로 채점하고, 약한 항목의 원인과 연습 방법을 알려 줍니다. 분석한 내용은 이 브라우저에만 저장됩니다.</p></div>`;

function renderResult() {
  const el = $('tab-result'), an = st.an;
  if (!an) { el.innerHTML = installHtml() + GUIDE; return; }
  const q = an.quality;
  const qHtml = `<div class="card"><h3>촬영 품질 · 신뢰도 ${pctTxt(q.conf)}</h3><p class="sub">아래 항목이 좋을수록 수치가 믿을 만합니다.</p>${q.items
    .map((i) => `<div class="q"><i class="${i.ok}">${i.ok === 'good' ? '✓' : '!'}</i><b>${i.title}</b><span>${esc(i.detail)}</span></div>`).join('')}</div>`;
  // 치는 손을 확인하지 못했거나 손목 움직임으로 추정했을 때: 손이 틀리면 포핸드·백핸드가 통째로 뒤바뀌므로 맨 위에서 알리고 한 번에 바꿀 수 있게 한다
  const hName = st.hand === 'R' ? '오른손' : '왼손', oName = st.hand === 'R' ? '왼손' : '오른손';
  const handHtml = st.handBy === 'none' ? `<div class="card" style="border-color:var(--warn)"><h3>치는 손을 확인하지 못했습니다</h3><p class="sub">라켓 든 손이 화면에서 또렷이 보이지 않아, 지난번에 쓰던 <b>${hName}</b>으로 채점했습니다. 손이 다르면 포핸드와 백핸드가 서로 뒤바뀌어 나옵니다.</p><button class="btn small" id="btnHandFlip">${oName}으로 바꾸기</button></div>`
    : st.handBy === 'move' ? `<div class="card"><h3>치는 손을 ${hName}으로 추정했습니다</h3><p class="sub">라켓이 또렷이 보이지 않아, 한 손으로 칠 때 더 빠르게 움직인 손목을 보고 정했습니다. 다르면 바꿔 주세요.</p><button class="btn small" id="btnHandFlip">${oName}으로 바꾸기</button></div>` : '';
  const sg = st.suggest;
  const sgHtml = sg ? `<div class="card" style="border-color:var(--warn)"><h3>설정이 영상과 다른 것 같습니다</h3><p class="sub">${sg.mixed ? `이 영상에는 ${st.stroke === 'forehand' ? '백핸드' : '포핸드'}도 ${sg.other}개 섞여 있는 것 같습니다. <b>자동</b>으로 두면 스윙 ${sg.n}개를 각각 가려서 채점합니다.` : `이 영상은 <b>${STROKES[sg.stroke].name} · ${sg.hand === 'R' ? '오른손' : '왼손'}</b>으로 볼 때 훨씬 자연스럽습니다 (평균 ${sg.avg}점).`}</p><button class="btn small" id="btnSuggest">${sg.mixed ? '자동' : `${STROKES[sg.stroke].name} · ${sg.hand === 'R' ? '오른손' : '왼손'}`}으로 바꾸기</button></div>` : '';
  if (!an.summary) {
    el.innerHTML = `${handHtml}${sgHtml}<div class="card"><h3>스윙을 찾지 못했습니다</h3><p class="sub">위쪽의 동작 종류(자동·포핸드·백핸드·서브)와 오른손·왼손 설정이 영상과 맞는지 확인해 주세요. 설정을 바꾸면 바로 다시 계산합니다.</p></div>${qHtml}`;
    return;
  }
  const sm = an.summary, cfg = an.cfg, sel = an.swings[st.sel] || an.swings[0];
  const mixed = !!cfg.mixed, kind = (s) => (s.stroke === 'backhand' ? '백핸드' : '포핸드');
  const nBack = an.swings.filter((s) => s.stroke === 'backhand').length;
  const head = (mixed ? '<th>동작</th>' : '') + cfg.checks.map((c) => `<th>${c.short}</th>`).join('');
  const rows = an.swings.map((s, k) => `<tr data-k="${k}" class="${k === st.sel ? 'on' : ''}"><td>${s.n}회${s.lowConf ? '<span class="badge">신뢰도 낮음</span>' : ''}</td>${mixed ? `<td>${kind(s)}${s.strokeSure ? '' : '<span class="badge">애매함</span>'}</td>` : ''}${s.checks
    .map((c) => `<td class="${c.color}">${c.text}</td>`).join('')}<td><b>${s.score}</b></td></tr>`).join('');
  // 이론 근거(theory.js)와 '내 값 → 이번 목표 → 선수' 방향 줄. 조언마다 왜 그런지와 어디로 가는지를 함께 보여 준다.
  const thHtml = (t) => (!t ? '' : `<p class="why"><b>왜 중요한가</b>${t.why}</p>${t.caveat ? `<p class="why"><b>알아 둘 점</b>${t.caveat}</p>` : ''}<p class="src"><span class="badge fit-${t.fit}">${FIT_NAME[t.fit] || '자료 기반'}</span>근거 ${refText(t)}</p>`);
  const dirLine = (key) => {
    const i = cfg.checks.findIndex((c) => c.key === key), c = cfg.checks[i]; if (!c || !an.std) return '';
    const vs = an.swings.filter((s) => !s.checks[i].hidden).map((s) => c.value(s)).filter(Number.isFinite); if (!vs.length) return '';
    const mineTxt = key === 'finish' ? `${vs.length}개 중 ${vs.filter((v) => v >= 1).length}개` : c.text(vs.reduce((a, b) => a + b, 0) / vs.length);
    const sk = mixed ? 'forehand' : cfg.key, pro = STANDARDS[sk] && STANDARDS[sk].pro;
    return `<p class="dir"><span><b>내 값</b>${mineTxt}</span><i>→</i><span><b>이번 목표 · ${LEVELS[an.level].name}</b>${c.goal(an.std)}</span>${an.level !== 'pro' && pro && key !== 'finish' ? `<i>→</i><span><b>선수</b>${c.goal(pro)}</span>` : ''}</p>`;
  };
  const drills = (sm.weak.length ? sm.weak : []).map((p) => `<div class="drill"><h4><span class="dot ${p.avg >= 0.8 ? 'good' : p.avg >= 0.5 ? 'warn' : 'bad'}"></span>${p.label} · 달성 ${pctTxt(p.avg)}</h4>${dirLine(p.key)}<p>${p.cause}</p>${thHtml(theoryOf(cfg.key, p.key))}<ul>${p.drills
    .map((d) => `<li>${d}</li>`).join('')}</ul></div>`).join('') || '<p class="sub">모든 항목이 90% 이상입니다. 지금 자세를 반복해 굳히세요.</p>';
  const mk = sm.mistakes || [], mkFound = mk.filter((x) => x.found).length;
  // 풋워크·준비 측정 카드 (채점에는 넣지 않는다)
  const ft = an.summary.foot;
  const sd = an.sound, msT = (v) => (Number.isFinite(v) ? `${v >= 0 ? '+' : '−'}${Math.abs(Math.round(v * 1000))}ms` : '–');
  const soundHtml = !sd ? '' : `<div class="card" id="soundCard"><h3>타구음·타점 타이밍 <span class="badge" style="margin-left:6px">채점 제외</span></h3><p class="sub">소리가 스스로 스윙을 찾지 않고, 영상이 잡은 임팩트 앞뒤 ${sd.win}초 안에서만 들었습니다. 그 밖의 소리는 옆 코트 소리로 보고 버립니다.</p>
    <div class="tbl-wrap"><table class="wrap"><thead><tr><th>항목</th><th>값</th><th>뜻</th></tr></thead><tbody style="cursor:default">
    <tr><td>소리가 잡힌 스윙</td><td>${sd.hits} / ${sd.n}개</td><td>안 잡힌 스윙은 공 없이 한 빈 스윙이거나 소리가 묻힌 것입니다</td></tr>
    <tr><td>영상 임팩트와 소리의 차이</td><td>${msT(sd.med)}${Number.isFinite(sd.spread) ? ` (흩어짐 ±${Math.round(sd.spread * 1000)}ms)` : ''}</td><td>차이는 기기마다 일정하게 생기는 지연이고, 흩어짐이 작을수록 영상만으로 잡은 임팩트 시각이 믿을 만합니다</td></tr>
    <tr><td>타점 타이밍</td><td>${Number.isFinite(sd.thr) ? (sd.early + sd.late ? `<b class="warn">밀린 타점 ${sd.early}개 · 서두른 스윙 ${sd.late}개</b>` : '<b class="good">모두 고름</b>') : '타구음 5개부터'}</td><td>${Number.isFinite(sd.thr) ? `타구음이 내 평소 자리보다 ${Math.round(sd.thr * 1000)}ms 넘게 일찍 나면 스윙이 다 나오기 전에 맞은 것(밀린 타점), 늦게 나면 스윙이 지나간 뒤 맞은 것(서두른 스윙)으로 봅니다` : '타구음이 잡힌 스윙이 5개 이상이면, 다른 타구들과 견줘 유난히 일찍·늦게 맞은 스윙을 가립니다'}</td></tr>
    <tr><td>스윙과 상관없는 날카로운 소리</td><td>${sd.stray}번 (그중 내 타구음만큼 큰 것 ${sd.strayLoud}번)</td><td>소리만으로 스윙을 찾았다면 속았을 횟수입니다. ${Math.round(sd.dur)}초 동안 들은 값</td></tr>
    </tbody></table></div>
    ${st.snd && st.snd.mic ? `<p class="sub" style="margin:8px 0 0">쓴 마이크: ${esc(st.snd.mic)}${BT_MIC.test(st.snd.mic) ? ' · 이어폰 마이크로 녹음됐습니다. 코치 목소리가 뭉개졌다면 「소리 녹음」을 끄세요.' : ''}</p>` : ''}
    <p class="sub" style="margin:8px 0 0">스윙별(내 평소 자리와의 차이): ${sd.per.map((p, i) => `<b>${i + 1}</b> ${!p.hit ? '소리 없음' : p.off ? `<b class="warn">${msT(p.dev)} ${p.off === 'early' ? '밀림' : '서두름'}</b>` : msT(p.dev)}`).join(' · ')}</p></div>`;
  // 공·바운드 카드 (채점 제외)
  const bl = an.ball, secT = (v) => `${v.toFixed(2)}초`;
  const blPrep = bl ? an.swings.map((s) => { const p = prepState(s, an); return p && p.by === 'bounce' ? p : null; }) : [];
  const blOk = blPrep.filter(Boolean), blBefore = an.swings.map((s) => s.ball && s.ball.bounce && s.ball.bounce.before).filter(Number.isFinite).sort((a, b) => a - b);
  const ballHtml = !bl ? '' : `<div class="card" id="ballCard"><h3>공·바운드 <span class="badge" style="margin-left:6px">채점 제외</span></h3><p class="sub">화면에서 움직이는 작은 공 색 덩어리를 이어 궤적을 만들고, 임팩트 직전에 치는 손 쪽으로 다가온 것만 내 공으로 봅니다. 바운드는 내려오던 공이 갑자기 느려지거나 꺾이는 자리이고, 소리가 있으면 그 자리의 소리로 시각을 좁힙니다.${bl.shaky > 0.25 ? ` <b style="color:var(--text)">카메라가 흔들린 장면이 ${Math.round(bl.shaky * 100)}%</b>여서 그 구간은 공을 찾지 않았습니다. 카메라를 고정해 주세요.` : ''}</p>
    <div class="tbl-wrap"><table class="wrap"><thead><tr><th>항목</th><th>값</th><th>뜻</th></tr></thead><tbody style="cursor:default">
    <tr><td>공이 보인 스윙</td><td>${bl.seen} / ${bl.n}개</td><td>안 보인 스윙은 공이 몸·배경에 가렸거나 너무 작게 찍힌 것입니다. 공이 안 보인 스윙은 예전처럼 몸 움직임만으로 준비를 봅니다</td></tr>
    <tr><td>바운드를 찾은 스윙</td><td>${bl.bounces}개${bl.bounces ? ` (소리로 좁힌 것 ${bl.fused}개)` : ''}</td><td>공이 바닥과 색이 비슷하면 바닥 가까이에서 놓치기 쉽습니다. 뒤에서 조금 높게 찍을수록 잘 보입니다</td></tr>
    <tr><td>바운드에서 임팩트까지</td><td>${blBefore.length ? secT(blBefore[blBefore.length >> 1]) : '–'}</td><td>가운데 값. 짧을수록 공이 빠르거나 바운드 직후에 친 것입니다</td></tr>
    <tr><td>바운드 전에 준비를 끝낸 스윙</td><td>${blOk.length ? `<b class="${blOk.every((p) => !p.late) ? 'good' : 'warn'}">${blOk.filter((p) => !p.late).length} / ${blOk.length}개</b>` : '–'}</td><td>공이 튈 때까지 어깨 회전을 거의(80%) 끝냈는지 봅니다. 바운드가 또렷이 보인 스윙만 셉니다. 늦은 스윙은 음성 코치가 「바운드 전에 준비」라고 말합니다</td></tr>
    </tbody></table></div>
    <p class="sub" style="margin:8px 0 0">스윙별: ${an.swings.map((s, i) => { const e = s.ball, p = blPrep[i]; return `<b>${i + 1}</b> ${!e || !e.seen ? '공 안 보임' : !e.bounce ? '공 봄' : `바운드 ${secT(e.bounce.before)} 전${e.bounce.src === 'video+sound' ? '(소리)' : ''}${p ? (p.late ? ` <b class="warn">준비 ${secT(-p.margin)} 늦음</b>` : ' 준비 ✓') : ''}`}`; }).join(' · ')}</p></div>`;
  const footHtml = !ft ? '' : `<div class="card"><h3>풋워크·준비 측정 <span class="badge" style="margin-left:6px">채점 제외</span></h3><p class="sub">다리가 보인 스윙 ${ft.n}개의 임팩트 순간을 잰 값입니다. 공개 영상 13편에서 이 값들은 수준에 따라 뚜렷하게 갈리지 않아 아직 점수에는 넣지 않습니다.</p>
    <div class="tbl-wrap"><table class="wrap"><thead><tr><th>항목</th><th>내 값</th><th>참고 (같은 방식으로 잰 값)</th></tr></thead><tbody style="cursor:default">
    <tr><td>스탠스</td><td>오픈 ${ft.open} · 세미오픈 ${ft.semi} · 뉴트럴·클로즈 ${ft.closed}</td><td>선수 연습: 오픈 14 · 세미오픈 37 · 뉴트럴·클로즈 42</td></tr>
    <tr><td>발 너비 (어깨 너비의 몇 배)</td><td>${ft.width.toFixed(2)}배</td><td>선수 1.0~1.8배 · 초보자 0.9~1.8배</td></tr>
    <tr><td>무릎 굽힘 (임팩트 전 가장 굽힌 각도)</td><td>${Math.round(ft.knee)}°</td><td>코치 111° · 선수 117~137° · 초보자 120~144°</td></tr>
    <tr><td>준비 시간 (어깨를 다 돌린 뒤 임팩트까지)</td><td>${ft.lead.toFixed(2)}초</td><td>선수 0.3~0.6초 · 초보자 0.3~0.8초</td></tr>
    </tbody></table></div><p class="sub" style="margin:10px 0 0">스탠스는 두 발을 이은 선이 준비 자세에서 얼마나 돌았는지로 가립니다(30° 미만 오픈, 60° 이상 뉴트럴·클로즈). 카메라 한 대의 깊이 추정이라 어림값입니다. 스플릿 스텝은 판정이 아직 믿을 만하지 않아 넣지 않았습니다.</p></div>`;
  const mkHtml = !mk.length ? '' : `<div class="card"><h3>초보자가 흔히 하는 실수 점검</h3><p class="sub">${mkFound ? `${mk.length}가지 중 <b class="bad">${mkFound}가지</b>가 보입니다. 이것부터 고치면 점수가 가장 빨리 오릅니다.` : `${mk.length}가지 모두 보이지 않습니다.`}</p>${mk
    .map((x) => `<div class="drill mk"><h4><span class="dot ${x.found === null ? 'warn' : x.found ? 'bad' : 'good'}"></span>${x.title}<span class="badge ${x.found === null ? '' : x.found ? 'bad' : 'good'}">${x.found === null ? '판정 보류' : x.found ? '보임' : '괜찮음'}</span></h4>
      <p><b>내 값</b> ${x.mine}<br><b>견줄 값</b> ${x.ref}</p>${x.found ? `<p>${x.why}</p>${thHtml(THEORY.mistakes[x.key])}<ul>${x.drills.map((d) => `<li>${d}</li>`).join('')}</ul>` : ''}</div>`).join('')}
    <p class="note" style="margin-top:10px">${MISTAKE_NOTE}</p></div>`;
  const lv = LEVELS[an.level];
  // 단계 사다리 카드
  const ld = an.ladder;
  const ro = (name) => name + ((name.charCodeAt(name.length - 1) - 0xac00) % 28 ? '으로' : '로'); // 받침에 따라 '으로/로'
  const ladderHtml = (() => {
    const idx = LADDER.indexOf(an.level), top = idx === LADDER.length - 1;
    const chips = LADDER.map((k, i) => `<span class="rung ${ld && (i < ld.idx || (i === ld.idx && ld.cleared)) ? 'done' : i === idx ? 'now' : ''}">${LEVELS[k].name}</span>`).join('<i class="rung-arrow">›</i>');
    const stat = ld ? ld.stat : ladderStat(an);
    let msg;
    if (!ld) msg = `기준을 <b>${ro(lv.name)}</b> 고정했습니다. 위쪽 '기준'을 <b>단계 자동</b>으로 두면 내 단계의 바로 윗 단계 기준으로 채점합니다.`;
    else if (!Number.isFinite(stat)) msg = `스윙이 3개 이상이면 단계를 판정합니다. 지금은 <b>${lv.name}</b> 기준으로 채점했습니다.`;
    else if (ld.cleared && top) msg = `가장 높은 <b>선수</b> 기준까지 넘겼습니다(스윙 점수의 가운데 값 ${stat}점).`;
    else if (ld.cleared) msg = `<b>${lv.name}</b> 기준을 넘겼습니다(가운데 값 ${stat}점 · 통과선 ${passOf(an.cfg.key)}점). ${ld.locked && an.swings.length < 5 ? `스윙 5개 이상으로 한 번 더 넘기면 <b>${LEVELS[LADDER[idx + 1]].name}</b> 기준으로 올라갑니다.` : `다음 촬영부터 <b>${LEVELS[LADDER[idx + 1]].name}</b> 기준으로 봅니다.`}`;
    else msg = `${ld.below ? `<b>${LEVELS[ld.below].name}</b> 단계를 넘겼고, ` : ''}지금은 <b>${lv.name}</b> 기준으로 채점합니다. 스윙 점수의 가운데 값이 <b>${stat}점</b>이고, <b>${passOf(an.cfg.key)}점</b>을 넘기면 ${top ? '사다리를 다 오른 것입니다' : `<b>${LEVELS[LADDER[idx + 1]].name}</b> 기준으로 올라갑니다`}.${sm.weakest && sm.weakest.avg < 0.9 ? ` 가장 모자란 항목은 <b>${sm.weakest.short}</b>(달성 ${pctTxt(sm.weakest.avg)})입니다.` : ''}`;
    return `<div class="card"><h3>내 단계</h3><div class="rungs">${chips}</div><p class="sub" style="margin:12px 0 0">${msg}</p><p class="sub" style="margin:8px 0 0">단계는 지금 재는 자세 항목(어깨 회전·속도·힘·피니시)만으로 가립니다. 초보에서 중급까지는 잘 갈리지만 윗 단계일수록 구분이 무뎌지고, 실제 경기 수준(NTRP)과 같지는 않습니다.</p></div>`;
  })();
  const stdTable = (key, list) => {
    const c2 = STROKES[key], b2 = BASIS[key][an.level], std2 = STANDARDS[key][an.level];
    const col = b2.kind === 'measured' ? 'var(--good, #3ddc97)' : 'var(--gold)';
    const avgOf = (i) => { const v = list.filter((s) => !s.checks[i].hidden); return v.length ? v.reduce((a, s) => a + s.checks[i].score, 0) / v.length : NaN; };
    return `<p class="sub" style="margin:10px 0 6px">${mixed ? `<b style="color:var(--text)">${c2.name} ${list.length}개</b> · ` : ''}<span class="badge" style="border-color:${col};color:${col};margin-left:0">${BASIS_NAME[b2.kind]}</span> ${b2.text}</p>
    <div class="tbl-wrap"><table><thead><tr><th>항목</th><th>만점 구간</th><th>내 평균 달성</th></tr></thead><tbody style="cursor:default">${c2.checks
      .map((c, i) => { const a = avgOf(i); return `<tr><td>${c.label(an.hand)}</td><td>${c.goal(std2)}</td><td class="${!Number.isFinite(a) || !c.weight ? '' : a >= 0.8 ? 'good' : a >= 0.5 ? 'warn' : 'bad'}">${!c.weight ? '채점 제외' : Number.isFinite(a) ? pctTxt(a) : '가려짐'}</td></tr>`; }).join('')}</tbody></table></div>`;
  };
  const stdParts = mixed ? ['forehand', 'backhand'].map((k) => [k, an.swings.filter((s) => s.stroke === k)]).filter((x) => x[1].length) : [[cfg.key, an.swings]];
  const stdHtml = `<div class="card"><h3>채점 기준 · ${lv.name}</h3><p class="sub" style="margin-bottom:0">${lv.desc} 수준의 만점 구간입니다. 위쪽 '기준'에서 바꾸면 바로 다시 채점합니다.</p>
    ${stdParts.map(([k, list]) => stdTable(k, list)).join('')}
    ${an.slowMo ? '<p class="note" style="margin-top:10px">손목 속도가 제 속도로 찍은 영상보다 훨씬 낮아 느린 화면(슬로 모션)이나 시범 동작으로 보고 「스윙 힘」은 채점에서 뺐습니다.</p>' : ''}
    ${SOURCES.length ? `<p class="note" style="margin-top:10px">측정에 쓴 자료: ${SOURCES.map(esc).join(' · ')}</p>` : ''}
    <details class="th"><summary>항목별 이론 근거 보기</summary><p class="sub" style="margin:8px 0">조언은 생체역학 문헌이 그 방향을 지지하고, 우리가 잰 영상에서도 그 값이 수준을 가를 때만 냅니다. 「정답 없음」 항목은 고칠 것으로 내지 않습니다.</p>${stdParts.map(([k]) => `${mixed ? `<p class="sub" style="margin:8px 0 2px"><b style="color:var(--text)">${STROKES[k].name}</b></p>` : ''}${STROKES[k].checks.map((c) => { const t = theoryOf(k, c.key); return t ? `<div class="drill"><h4>${c.label(an.hand)}<span class="badge fit-${t.fit}">${FIT_NAME[t.fit]}</span></h4><p>${t.why}</p>${t.caveat ? `<p>${t.caveat}</p>` : ''}<p class="src">근거 ${refText(t)}</p></div>` : ''; }).join('')}`).join('')}
    <p class="note" style="margin-top:10px">참고 문헌<br>${Object.values(REFS).map((r) => esc(r.full) + (r.seen === 'abs' ? ' (초록 확인)' : '')).join('<br>')}</p></details></div>`;
  const wrong = [];
  for (let i = 1; i < sel.chain.length; i++) if (!(sel.chain[i].ms >= sel.chain[i - 1].ms - 40)) wrong.push(`${sel.chain[i].label}이(가) ${sel.chain[i - 1].label}보다 먼저`);
  // 맨 위에는 '지금 고칠 것'만 보여 준다: 흔한 실수로 잡힌 것 먼저, 그다음 점수를 가장 많이 깎은 항목. 둘까지만.
  const COVER = { armOnly: 'turn', finishCut: 'finish', uneven: 'speed', flatShoulder: 'tilt' };
  const briefOf = (key) => { const t = theoryOf(cfg.key, key); return t ? `${t.brief} (${refText(t)})` : ''; };
  const fixes = mk.filter((x) => x.found).map((x) => ({ key: COVER[x.key], title: x.title, mine: `${x.mine} · 견줄 값 ${x.ref}`, drill: x.drills[0] }));
  for (const p of sm.weak) {
    if (fixes.some((f) => f.key === p.key)) continue;
    const c = cfg.checks.find((x) => x.key === p.key);
    fixes.push({ key: p.key, title: p.label, mine: `달성 ${pctTxt(p.avg)}${c ? ` · 만점 ${c.goal(an.std)}` : ''}`, drill: p.drills[0] });
  }
  const fixHtml = fixes.length
    ? `<div class="card fix"><h3>지금 고칠 것</h3><p class="sub">${lv.name} 기준으로 채점했습니다. 이것부터 고치면 점수가 가장 빨리 오릅니다.</p><ol>${fixes.slice(0, 2)
      .map((f) => `<li><b>${f.title}</b><span>${f.mine}</span>${briefOf(f.key) ? `<span><em>이유</em> ${briefOf(f.key)}</span>` : ''}<span><em>연습</em> ${f.drill}</span></li>`).join('')}</ol></div>`
    : `<div class="card fix"><h3>고칠 것이 없습니다</h3><p class="sub" style="margin:0">${lv.name} 기준으로 모든 항목이 90% 이상입니다. 지금 자세를 반복해 굳히세요.</p></div>`;
  // 수준 판정 카드: 고급 이상 / 그 아래 / 판정 보류 세 가지만 말한다. 틀리기 쉬운 조건에서는 판정하지 않는다.
  const sk = an.skill;
  const skillHtml = !sk ? '' : (() => {
    const pos = Math.round(Math.max(0.02, Math.min(0.98, sk.value)) * 100), hasV = Number.isFinite(sk.value);
    const bar = hasV ? `<div class="skbar" role="img" aria-label="판정 값 ${sk.value.toFixed(2)}, 경계 0.5, 보류 구간 ${0.5 - BAND}~${0.5 + BAND}"><i class="hold" style="left:${(0.5 - BAND) * 100}%;width:${BAND * 200}%"></i><i class="mk" style="left:${pos}%"></i></div><div class="skends"><span>초보·중급</span><span>판정 보류</span><span>고급 이상</span></div>` : '';
    const head = sk.state === 'high' ? ['sk-high', '고급 이상으로 보입니다'] : sk.state === 'low' ? ['sk-low', '초보·중급으로 보입니다'] : ['sk-hold', '판정 보류'];
    const r = sk.state === 'high' ? TRIAL.high : TRIAL.low;
    const body = sk.state === 'hold'
      ? `<ul class="skwhy">${sk.why.map((w) => `<li>${w.text}</li>`).join('')}</ul>`
      : `<p class="sub" style="margin:10px 0 0">${sk.n > an.swings.length ? `스윙 동작 ${sk.n}개(채점에서 뺀 ${sk.n - an.swings.length}개 포함)` : `스윙 ${sk.n}개`}의 몸 움직임을 수준이 알려진 공개 영상의 스윙과 견준 결과입니다. 처음 보는 영상으로 시험했을 때 이 판정은 <b style="color:var(--text)">${r[0]}편 중 ${r[1]}편</b>이 맞았습니다.${st.handBy === 'move' ? ' 치는 손은 손목 움직임으로 추정한 것이라, 손이 다르면 판정도 달라질 수 있습니다.' : ''}</p>`;
    return `<div class="card skill ${head[0]}" id="skillCard"><h3>수준 판정 <span class="badge" style="margin-left:6px">점수와 별개</span></h3><div class="skv">${head[1]}</div>${bar}${body}
      <details class="th"><summary>어떻게 판정하나요</summary><p class="sub" style="margin:8px 0 0">스윙마다 임팩트 앞뒤 1.3초의 관절 움직임(반대 팔 쓰기·어깨 회전·마무리 높이 등)을 보고, 영상 안 스윙들의 평균으로 정합니다. 수준이 적힌 공개 영상 357편으로 배웠고, 처음 보는 영상 ${TRIAL.videos}편 가운데 ${TRIAL.videos - TRIAL.judged}편은 보류, 판정을 낸 ${TRIAL.judged}편에서 ${TRIAL.right}편이 맞았습니다. 스윙 ${MIN_SWINGS}개 미만·손 미확인·정면 촬영·느린 화면·경계 근처에서는 판정하지 않습니다. 위의 평균 점수와 「내 단계」는 정해 둔 자세 항목의 채점이고, 이 판정은 그와 따로 낸 것이라 서로 다를 수 있습니다. 실제 경기 수준(NTRP)과 같지는 않습니다.</p></details></div>`;
  })();
  const lowHtml = q.conf < 0.6 ? `<div class="card" style="border-color:var(--warn)"><h3>촬영 상태 때문에 점수가 흔들릴 수 있습니다</h3><p class="sub" style="margin:0">${q.items.filter((i) => i.ok !== 'good').slice(0, 2).map((i) => esc(i.detail)).join(' ')}</p></div>` : '';
  el.innerHTML = `${handHtml}${sgHtml}
  <div class="kpis">
    <div class="kpi gold"><small>평균 점수</small><b>${sm.avg}<em>점</em></b></div>
    <div class="kpi"><small>최고 (${sm.bestIdx + 1}회차)</small><b>${sm.best}<em>점</em></b></div>
    <div class="kpi"><small>찾은 스윙</small><b>${an.swings.length}<em>개</em></b></div>
    <div class="kpi"><small>촬영 신뢰도</small><b>${Math.round(q.conf * 100)}<em>%</em></b></div>
  </div>
  ${skillHtml}${taskHtml()}${fixHtml}${lowHtml}
  <details class="more" id="more"${st.more ? ' open' : ''}><summary>자세히 보기<span>스윙별 점수 · 단계 · 채점 기준 · 촬영 품질</span></summary><div class="more-body">
  ${ladderHtml}
  <div class="card"><h3>스윙별 채점</h3><p class="sub">${mixed ? `포핸드 ${an.swings.length - nBack}개 · 백핸드 ${nBack}개로 가렸습니다. 각 스윙은 자기 동작의 기준으로 채점합니다. ` : ''}줄을 누르면 그 스윙으로 이동합니다.${an.modelNotShot || an.modelServe ? ` 스윙처럼 보였지만 ${[an.modelNotShot ? `치는 동작이 아닌 움직임 ${an.modelNotShot}개` : '', an.modelServe ? `서브 ${an.modelServe}개` : ''].filter(Boolean).join('와 ')}는 채점에서 뺐습니다.` : ''}${an.swings.some((s) => s.checks.some((c) => c.hidden)) ? ' <b style="color:var(--text)">가려짐</b>은 그 순간 관절이 몸에 가려 안 보인 항목으로, 점수에서 뺐습니다.' : ''} 초록 80% 이상 · 노랑 50% 이상 · 빨강 그 아래.</p>
    <div class="tbl-wrap"><table><thead><tr><th>스윙</th>${head}<th>점수</th></tr></thead><tbody id="swingRows">${rows}</tbody></table></div></div>
  ${stdHtml}
  ${mkHtml}
  ${footHtml}
  ${soundHtml}
  ${ballHtml}
  <div class="card"><h3>원인과 훈련 추천</h3><p class="sub">점수를 가장 많이 깎은 항목부터 고칩니다.</p>${drills}</div>
  <div class="card"><h3>힘 전달 순서 · ${sel.n}회차</h3><p class="sub">좋은 스윙은 골반 → 어깨 → 팔꿈치 → 손목 순서로 속도가 최고에 이릅니다. 전체 ${an.swings.length}개 중 ${sm.chainOk}개가 이 순서였습니다.</p>
    ${chainSvg(sel)}
    <p class="sub" style="margin:8px 0 0"><b class="${sel.chainOk ? 'good' : 'warn'}">${sel.chainOk ? '아래에서 위로 순서대로 힘이 전달됐습니다.' : `순서가 바뀐 곳: ${wrong.join(', ')}`}</b></p></div>
  ${qHtml}
  <p class="note">카메라 1대로 추정한 값입니다. 각도는 ±10° 안팎, 시각은 ±30ms 안팎의 오차가 있을 수 있고, 채점 기준은 공개 영상을 같은 방식으로 재서 잡은 참고 기준입니다. 같은 조건으로 찍어 지난 기록과 견주어 보는 용도로 쓰세요. 분석한 결과는 기록 탭에 자동으로 저장됩니다.</p></div></details>`;
}
$('tab-result').addEventListener('toggle', (e) => { if (e.target.id === 'more') st.more = e.target.open; }, true);
$('tab-result').addEventListener('click', (e) => {
  const og = e.target.closest('[data-ox-go]');
  if (og && st.an) { oxShow(og.dataset.oxGo); return; }
  if (e.target.id === 'btnHandFlip') {
    // 사용자가 직접 바로잡은 손은 '자동'을 풀고 그 손으로 굳힌다(다음 촬영에서 또 틀리지 않게)
    st.hand = st.hand === 'R' ? 'L' : 'R'; st.handAuto = false; st.handBy = 'manual';
    localStorage.setItem('swingscan.handAuto', '0'); localStorage.setItem('swingscan.hand', st.hand);
    showHand(); reanalyze(); renderHistory();
    toast(`치는 손을 ${st.hand === 'R' ? '오른손' : '왼손'}으로 정했습니다. 위의 「자동」을 누르면 다시 자동으로 찾습니다`, 5000);
    return;
  }
  if (e.target.id === 'btnSuggest' && st.suggest) {
    st.stroke = st.suggest.stroke; st.hand = st.suggest.hand;
    setSeg($('strokeSeg'), st.stroke); showHand();
    reanalyze(); renderHistory();
    return;
  }
  const tr = e.target.closest('tr[data-k]');
  if (!tr) return;
  st.sel = Number(tr.dataset.k);
  renderResult();
  jumpTo(st.sel);
});

// ───────── 나란히 비교 탭 ─────────
const cmp = { A: null, B: null, cache: new Map(), rate: 0.5, paused: false, busy: false, val: { A: '', B: '' } };
function dropCmp(sid) {
  const src = cmp.cache.get(sid);
  if (!src) return;
  [src.video, src.video2].forEach((v) => { if (v) { v.pause(); URL.revokeObjectURL(v.src); v.remove(); } });
  cmp.cache.delete(sid);
  cmp.A = cmp.B = null;
}
async function cmpSource(sid) {
  if (cmp.cache.has(sid)) return cmp.cache.get(sid);
  let src;
  if (sid === st.sessionId && st.blob) src = { blob: st.blob, fr: st.fr, an: st.an };
  else {
    const meta = st.sessions.find((m) => m.id === sid), data = await store.loadData(sid);
    if (!meta || !data || !data.blob) throw new Error('이 기록은 영상이 저장되지 않아 비교할 수 없습니다');
    const fr = unpackFrames(data.frames);
    src = { blob: data.blob, fr, an: analyze(fr, { stroke: meta.stroke, hand: meta.hand, level: st.level, neutral: 'auto', brightness: data.brightness, causal: !!meta.live }) };
  }
  src.video = await hiddenVideo(URL.createObjectURL(src.blob));
  cmp.cache.set(sid, src);
  return src;
}
async function setCmp(side, value) {
  if (!value) { cmp[side] = null; return; }
  const [sid, k] = value.split(':').map(Number);
  try {
    const src = await cmpSource(sid);
    // 같은 영상을 양쪽에서 쓰면 재생 위치가 겹치므로 영상 요소를 따로 만든다
    let video = src.video;
    const other = cmp[side === 'A' ? 'B' : 'A'];
    if (other && other.video === video) {
      if (!src.video2) src.video2 = await hiddenVideo(src.video.src);
      video = src.video2;
    }
    cmp[side] = { video, fr: src.fr, an: src.an, sw: src.an.swings[k] };
    if (!cmp[side].sw) cmp[side] = null;
  } catch (e) { cmp[side] = null; toast(e.message); }
  renderCmpTable();
  restartCmp();
}
async function restartCmp() {
  if (cmp.busy) return;
  cmp.busy = true;
  const sides = [cmp.A, cmp.B].filter(Boolean);
  sides.forEach((s) => s.video.pause());
  await Promise.all(sides.map((s) => seekTo(s.video, Math.max(0, s.sw.tI - 1.0))));
  if (!cmp.paused && st.tab === 'compare') sides.forEach((s) => { s.video.playbackRate = cmp.rate; s.video.play().catch(() => {}); });
  cmp.busy = false;
}
function cmpTick() {
  let again = false;
  for (const side of ['A', 'B']) {
    const c = cmp[side], el = $('cmp' + side);
    if (!el) return;
    const g = el.getContext('2d');
    if (!c) { g.fillStyle = '#060d0d'; g.fillRect(0, 0, el.width, el.height); continue; }
    const t = c.video.currentTime;
    drawVideo(g, { an: c.an, fr: c.fr, time: t, source: c.video, srcW: c.video.videoWidth, srcH: c.video.videoHeight }, { x: 0, y: 0, w: el.width, h: el.height });
    const cur = stateAt(c.an, t), S = c.an.S;
    $('cap' + side).textContent = `${c.sw.n}회차 ${c.sw.score}점 · ` + c.an.cfg.live.map((r) => `${r.label} ${r.text(S, cur.i, cur.phase)}`).join(' · ');
    if (t >= c.sw.tI + 0.9 || c.video.ended) again = true;
  }
  if (again && !cmp.busy && !cmp.paused) restartCmp();
}
function cmpOptions() {
  const fmt = (d) => new Date(d).toLocaleDateString('ko-KR', { month: 'numeric', day: 'numeric' });
  const groups = [];
  if (st.an && st.an.summary) groups.push({ id: st.sessionId, label: `지금 영상 · ${STROKES[st.stroke].name}`, scores: st.an.summary.scores });
  st.sessions.filter((m) => m.id !== st.sessionId && m.hasVideo).forEach((m) => groups.push({ id: m.id, label: `${fmt(m.date)} ${STROKES[m.stroke].name} · ${m.name}`, scores: m.scores }));
  return groups;
}
function renderCompare() {
  const el = $('tab-compare'), groups = cmpOptions();
  const total = groups.reduce((a, g) => a + g.scores.length, 0);
  if (total < 2) {
    el.innerHTML = `<div class="card"><h3>나란히 비교</h3><p class="sub">스윙이 2개 이상 있어야 비교할 수 있습니다. 영상을 분석하면 가장 좋은 스윙과 가장 아쉬운 스윙을 자동으로 나란히 놓고, 지난 기록의 스윙과도 견줄 수 있습니다.</p></div>`;
    cmp.A = cmp.B = null;
    return;
  }
  const opts = groups.map((g) => `<optgroup label="${esc(g.label)}">${g.scores.map((sc, k) => `<option value="${g.id}:${k}">${k + 1}회차 · ${sc}점</option>`).join('')}</optgroup>`).join('');
  el.innerHTML = `<div class="card"><h3>나란히 비교</h3><p class="sub">두 스윙을 임팩트 순간에 맞춰 함께 돌려 봅니다.</p>
    <div class="cmp-pick"><label>왼쪽<select id="selA">${opts}</select></label><label>오른쪽<select id="selB">${opts}</select></label></div>
    <div class="cmp-view"><figure><canvas id="cmpA" width="480" height="600"></canvas><figcaption id="capA"></figcaption></figure><figure><canvas id="cmpB" width="480" height="600"></canvas><figcaption id="capB"></figcaption></figure></div>
    <div class="row wrap" style="margin-top:12px"><div class="seg small" id="cmpRate"><button data-v="0.25">0.25배</button><button data-v="0.5">0.5배</button><button data-v="1">1배</button></div><button class="btn small" id="cmpPause">멈춤</button></div></div>
    <div class="card"><h3>수치 차이</h3><div class="tbl-wrap" id="cmpTable"></div></div>`;
  const valid = (v) => !!v && el.querySelector(`#selA option[value="${v}"]`);
  const g0 = groups[0], best = g0.scores.indexOf(Math.max(...g0.scores)), worst = g0.scores.indexOf(Math.min(...g0.scores));
  const a = valid(cmp.val.A) ? cmp.val.A : `${g0.id}:${best}`;
  let b = valid(cmp.val.B) ? cmp.val.B : `${g0.id}:${worst}`;
  if (a === b) b = `${g0.id}:${(best + 1) % g0.scores.length}`;
  $('selA').value = a; $('selB').value = b;
  setSeg($('cmpRate'), cmp.rate);
  $('cmpPause').textContent = cmp.paused ? '재생' : '멈춤';
  $('selA').onchange = (e) => { cmp.val.A = e.target.value; setCmp('A', e.target.value); };
  $('selB').onchange = (e) => { cmp.val.B = e.target.value; setCmp('B', e.target.value); };
  seg($('cmpRate'), (v) => { cmp.rate = Number(v); [cmp.A, cmp.B].forEach((c) => c && (c.video.playbackRate = cmp.rate)); });
  $('cmpPause').onclick = () => {
    cmp.paused = !cmp.paused;
    $('cmpPause').textContent = cmp.paused ? '재생' : '멈춤';
    [cmp.A, cmp.B].forEach((c) => c && (cmp.paused ? c.video.pause() : (c.video.playbackRate = cmp.rate, c.video.play().catch(() => {}))));
  };
  if (st.tab === 'compare') { cmp.A = cmp.B = null; setCmp('A', a).then(() => setCmp('B', b)); }
}
function renderCmpTable() {
  const el = $('cmpTable');
  if (!el) return;
  const { A, B } = cmp;
  if (!A || !B) { el.innerHTML = '<p class="sub">두 스윙을 고르면 차이를 보여 줍니다.</p>'; return; }
  const same = A.an.cfg.key === B.an.cfg.key;
  let rows = `<tr><td>점수</td><td><b>${A.sw.score}</b></td><td><b>${B.sw.score}</b></td></tr>`;
  if (same) A.sw.checks.forEach((c, i) => { const d = B.sw.checks[i]; rows += `<tr><td>${c.label}</td><td class="${c.color}">${c.text}</td><td class="${d.color}">${d.text}</td></tr>`; });
  rows += `<tr><td>최고 손목 속도</td><td>${A.sw.peakSpeed.toFixed(1)} m/s</td><td>${B.sw.peakSpeed.toFixed(1)} m/s</td></tr>`;
  el.innerHTML = `<table><thead><tr><th>항목</th><th>왼쪽</th><th>오른쪽</th></tr></thead><tbody style="cursor:default">${rows}</tbody></table>${same ? '' : '<p class="sub" style="margin-top:8px">동작 종류가 달라 점수와 속도만 견줍니다.</p>'}`;
}

// ───────── 기록 탭 ─────────
// 공이 들어갔나요: 스윙마다 친 뒤 장면을 다시 보여 주고 O/X를 받는다. 치는 중에는 아무것도 누르지 않아도 된다.
// st.task = { n: 스윙 수, m: [1 들어감 | 0 나감 | null 아직], in: 들어간 수, done: 확인한 수 }
function taskOf() {
  const N = st.an ? st.an.swings.length : 0;
  if (!st.task || st.task.n !== N || !Array.isArray(st.task.m)) st.task = { n: N, m: new Array(N).fill(null), in: 0, done: 0 };
  return st.task;
}
function taskHtml() {
  const an = st.an; if (!an || an.swings.length < 3) return '';
  const N = an.swings.length, t = st.task && st.task.n === N && Array.isArray(st.task.m) ? st.task : { n: N, m: new Array(N).fill(null), in: 0, done: 0 };
  const prev = st.sessions.filter((m) => m.stroke === st.stroke && m.task && m.task.done >= 3 && m.id !== st.sessionId && m.date < st.date).sort((a, b) => b.date - a.date)[0];
  const pct = (k, n) => Math.round((k / n) * 100);
  const cells = t.m.map((v, k) => `<button class="oxc ${v === 1 ? 'o' : v === 0 ? 'x' : ''}" data-ox-go="${k}" aria-label="${k + 1}회 ${v === 1 ? '들어감' : v === 0 ? '나감' : '아직'}">${v === 1 ? 'O' : v === 0 ? 'X' : k + 1}</button>`).join('');
  let line = '', btn = '';
  if (!t.done) {
    line = `<p class="sub">스윙 ${N}개를 하나씩 다시 보여 드립니다. 건너편 코트에 공이 들어갔는지 보고 O나 X만 눌러 주세요. 코치는 자세보다 이 숫자를 먼저 봅니다.</p>`;
    btn = `<button class="btn primary oxstart" data-ox-go="next">확인 시작</button>`;
  } else {
    line = `<p class="tkres">확인한 ${t.done}개 중 <b>${t.in}개(${pct(t.in, t.done)}%)</b>가 들어갔습니다.`;
    if (prev) { const a = pct(prev.task.in, prev.task.done), b2 = pct(t.in, t.done), d = b2 - a; line += ` 지난번(${new Date(prev.date).toLocaleDateString('ko-KR', { month: 'numeric', day: 'numeric' })}) ${prev.task.in}/${prev.task.done}(${a}%)${d === 0 ? '과 같습니다.' : `보다 <b class="${d > 0 ? 'up' : 'dn'}">${Math.abs(d)}%p ${d > 0 ? '올랐습니다' : '내려갔습니다'}</b>.`}`; }
    line += '</p>';
    btn = t.done < N ? `<button class="btn primary oxstart" data-ox-go="next">이어서 확인 (${N - t.done}개 남음)</button>` : '<p class="sub" style="text-align:center;margin:8px 0 0">칸을 누르면 그 스윙을 다시 보고 고칠 수 있습니다.</p>';
  }
  return `<div class="card task" id="taskCard"><h3>공이 들어갔나요 <span class="badge" style="margin-left:6px">직접 확인</span></h3>${line}<div class="oxgrid">${cells}</div>${btn}</div>`;
}
// 확인 띠: 화면 아래에 붙어 영상과 함께 보인다
function oxShow(k) {
  const t = taskOf(); if (!st.an) return;
  if (k === 'next') { k = t.m.findIndex((v) => v === null); if (k < 0) k = 0; }
  k = Math.max(0, Math.min(t.n - 1, Number(k)));
  const s = st.an.swings[k]; if (!s) return;
  st.ox = { k, end: s.tI + 2.5 };
  st.showResult = false;
  const cvEl = document.querySelector('canvas'); if (cvEl) cvEl.scrollIntoView({ block: 'start' }); // 영상이 확인 띠 위에 다 보이게
  vid.currentTime = Math.max(0, s.tI - 0.5); vid.play().catch(() => {});
  const bar = $('oxBar'), v = t.m[k];
  bar.innerHTML = `<div class="oxhd"><b>${k + 1} / ${t.n}회</b><span>공이 들어갔나요?${v === 1 ? ' (지금: 들어감)' : v === 0 ? ' (지금: 나감)' : ''}</span><button class="oxx" data-ox="close" aria-label="닫기">닫기</button></div>
    <div class="oxbtns"><button class="btn oxb x" data-ox="0">X 나감</button><button class="btn oxb again" data-ox="again">다시 보기</button><button class="btn oxb o" data-ox="1">O 들어감</button></div>`;
  bar.hidden = false; ui();
}
function oxClose() { st.ox = null; $('oxBar').hidden = true; const card = $('taskCard'); if (card) card.outerHTML = taskHtml(); }
function oxMark(v) {
  const t = taskOf(), k = st.ox.k;
  t.m[k] = v; t.in = t.m.filter((x) => x === 1).length; t.done = t.m.filter((x) => x !== null).length;
  const m = st.sessions.find((x) => x.id === st.sessionId); if (m) m.task = t;
  store.patchMeta(st.sessionId, { task: t }).then(refreshSessions).catch(() => {});
  const next = t.m.findIndex((x, i) => x === null && i > k), any = t.m.findIndex((x) => x === null);
  if (next >= 0) oxShow(next); else if (any >= 0) oxShow(any);
  else { oxClose(); vid.pause(); toast(`확인 끝: ${t.n}개 중 ${t.in}개가 들어갔습니다`, 4000); const c = $('taskCard'); if (c) c.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
}
function trendSvg(list) {
  const w = 520, h = 140, pts = list.slice().reverse();
  if (pts.length < 2) return '<p class="sub">같은 동작 기록이 2개 이상 쌓이면 점수 변화 그래프가 나옵니다.</p>';
  const lo = Math.min(...pts.map((p) => p.avg)) - 5, hi = Math.max(...pts.map((p) => p.avg)) + 5;
  const X = (i) => 30 + (i / (pts.length - 1)) * (w - 60), Y = (v) => h - 28 - ((v - lo) / (hi - lo)) * (h - 56);
  const line = pts.map((p, i) => `${X(i)},${Y(p.avg)}`).join(' ');
  const dots = pts.map((p, i) => `<circle cx="${X(i)}" cy="${Y(p.avg)}" r="5" fill="#d9b45a"/><text x="${X(i)}" y="${Y(p.avg) - 10}" fill="#f2f4f0" font-size="12" text-anchor="middle">${p.avg}</text><text x="${X(i)}" y="${h - 6}" fill="#8ea3a0" font-size="11" text-anchor="middle">${new Date(p.date).toLocaleDateString('ko-KR', { month: 'numeric', day: 'numeric' })}</text>`).join('');
  return `<svg viewBox="0 0 ${w} ${h}" width="100%" role="img" aria-label="평균 점수 변화"><polyline points="${line}" fill="none" stroke="#d9b45a" stroke-width="2.5"/>${dots}</svg>`;
}
function renderHistory() {
  const el = $('tab-history'), all = st.sessions, cfg = STROKES[st.stroke];
  if (!all.length) { el.innerHTML = `<div class="card"><h3>기록</h3><p class="sub">분석한 영상은 자동으로 이 브라우저에 기록됩니다. 날짜별 점수 변화를 보고 지난 스윙과 견줄 수 있습니다.</p></div>`; return; }
  const mine = all.filter((m) => m.stroke === st.stroke);
  const items = all.map((m) => {
    const d = new Date(m.date);
    const bars = m.scores.slice(0, 12).map((s) => `<i style="height:${Math.max(4, ((s - 35) / 65) * 28)}px"></i>`).join('');
    return `<div class="sess" data-id="${m.id}"><div class="info"><b>${STROKES[m.stroke].name} · ${m.hand === 'R' ? '오른손' : '왼손'} · ${(LEVELS[m.level] || LEVELS.adv).name} 기준${m.id === st.sessionId ? ' <span class="badge" style="border-color:var(--gold);color:var(--gold)">지금</span>' : ''}</b><small>${d.toLocaleDateString('ko-KR')} ${d.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })} · ${esc(m.name)} · 스윙 ${m.n}개${m.skill ? ` · 수준 <span class="sklv ${m.skill.s}">${{ high: '고급 이상', low: '초보·중급', hold: '보류' }[m.skill.s]}</span>` : ''}${m.task && m.task.done ? ` · 들어감 ${m.task.in}/${m.task.done}` : ''}${m.hasVideo ? '' : ' · 영상 없음'}</small></div>
      <div class="spark">${bars}</div><div class="sc">${m.avg}</div>
      <button class="btn small" data-act="open" ${m.hasVideo ? '' : 'disabled'}>불러오기</button><button class="btn small" data-act="del">삭제</button></div>`;
  }).join('');
  el.innerHTML = `<div class="card"><h3>${cfg.name} 평균 점수 변화</h3><p class="sub">위에서 고른 동작의 기록만 모아 보여 줍니다.</p>${trendSvg(mine)}</div><div class="card"><h3>기록 ${all.length}개</h3>${items}</div>`;
}
$('tab-history').addEventListener('click', async (e) => {
  const b = e.target.closest('button[data-act]');
  if (!b) return;
  const id = Number(b.closest('.sess').dataset.id), meta = st.sessions.find((m) => m.id === id);
  if (b.dataset.act === 'del') {
    if (b.dataset.sure) { await store.deleteSession(id); dropCmp(id); await refreshSessions(); toast('기록을 지웠습니다'); }
    else { b.dataset.sure = '1'; b.textContent = '정말 삭제'; b.classList.add('danger'); setTimeout(() => { if (b.isConnected) { delete b.dataset.sure; b.textContent = '삭제'; b.classList.remove('danger'); } }, 3000); }
    return;
  }
  const data = await store.loadData(id);
  if (!data || !data.blob) { toast('이 기록은 영상이 저장되지 않았습니다'); return; }
  st.stroke = meta.stroke; st.hand = meta.hand;
  setSeg($('strokeSeg'), st.stroke); showHand();
  setTab('result');
  await loadVideo(data.blob, meta.name, { ball: data.ball || undefined, ballAsp: data.ballAsp, frames: unpackFrames(data.frames), level: data.level || undefined, startAt: data.startAt ?? undefined, sound: data.sound, id: meta.id, date: meta.date, handBy: meta.handBy, task: meta.task, brightness: data.brightness, live: !!meta.live, rung: meta.live && meta.auto && LEVELS[meta.level] ? meta.level : null });
  renderHistory();
});

// ───────── 그리기 도구 ─────────
function redrawShapes() {
  dctx.clearRect(0, 0, 1080, 1920);
  dctx.lineWidth = 6; dctx.lineCap = 'round'; dctx.lineJoin = 'round'; dctx.strokeStyle = '#ffe08a'; dctx.fillStyle = '#ffe08a';
  const all = st.pending ? [...st.shapes, st.pending] : st.shapes;
  for (const s of all) {
    if (s.pts.length < 1) continue;
    dctx.beginPath();
    s.pts.forEach((p, i) => (i ? dctx.lineTo(p[0], p[1]) : dctx.moveTo(p[0], p[1])));
    dctx.stroke();
    if (s.type !== 'pen') s.pts.forEach((p) => { dctx.beginPath(); dctx.arc(p[0], p[1], 9, 0, 7); dctx.fill(); });
    if (s.type === 'angle' && s.pts.length === 3) {
      const [a, b, c] = s.pts;
      const d = Math.abs((Math.atan2(a[1] - b[1], a[0] - b[0]) - Math.atan2(c[1] - b[1], c[0] - b[0])) * 180 / Math.PI);
      const deg = Math.round(d > 180 ? 360 - d : d);
      dctx.font = '800 44px sans-serif';
      dctx.lineWidth = 8; dctx.strokeStyle = '#10201f'; dctx.strokeText(`${deg}°`, b[0] + 18, b[1] - 18);
      dctx.fillText(`${deg}°`, b[0] + 18, b[1] - 18);
      dctx.lineWidth = 6; dctx.strokeStyle = '#ffe08a';
    }
  }
}
const pt = (e) => { const r = dcv.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * 1080, ((e.clientY - r.top) / r.height) * 1920]; };
dcv.addEventListener('pointerdown', (e) => {
  if (!st.tool) return;
  e.preventDefault();
  const p = pt(e);
  if (st.tool === 'angle') {
    if (!st.pending) st.pending = { type: 'angle', pts: [] };
    st.pending.pts.push(p);
    if (st.pending.pts.length === 3) { st.shapes.push(st.pending); st.pending = null; }
  } else {
    dcv.setPointerCapture(e.pointerId);
    st.pending = { type: st.tool, pts: st.tool === 'line' ? [p, p] : [p] };
  }
  redrawShapes();
});
dcv.addEventListener('pointermove', (e) => {
  if (!st.pending || st.pending.type === 'angle') return;
  const p = pt(e);
  if (st.pending.type === 'line') st.pending.pts[1] = p; else st.pending.pts.push(p);
  redrawShapes();
});
const endDraw = () => {
  if (!st.pending || st.pending.type === 'angle') return;
  st.shapes.push(st.pending); st.pending = null; redrawShapes();
};
dcv.addEventListener('pointerup', endDraw);
dcv.addEventListener('pointercancel', endDraw);

// ───────── 내보내기 ─────────
function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
const stamp = () => { const d = new Date(), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`; };
function drawReview(t, src) {
  const n = st.an.swings.length;
  if (st.showResult) drawResult(ctx, st.an);
  else {
    drawScan(ctx, {
      an: st.an, fr: st.fr, time: t, source: src || vid, srcW: vid.videoWidth, srcH: vid.videoHeight, skeleton: st.skeleton,
      caption: t < 2.2 && n ? `AI가 ${st.an.cfg.mixed ? '스윙' : STROKES[st.stroke].name} ${n}개를 채점했습니다` : null,
    });
  }
}
// 한 장면씩 그려 넣는 정확한 내보내기: 기기가 느려도 장면이 빠지지 않는다
async function exportExact(setHint) {
  if (!('VideoEncoder' in window)) throw new Error('no webcodecs');
  const { Muxer, ArrayBufferTarget } = await import('../vendor/mp4-muxer/mp4-muxer.mjs');
  const fps = 30, enc = { codec: 'avc1.640028', width: 1080, height: 1920, bitrate: 8e6, framerate: fps };
  if (!(await VideoEncoder.isConfigSupported(enc)).supported) throw new Error('codec');
  const muxer = new Muxer({ target: new ArrayBufferTarget(), video: { codec: 'avc', width: 1080, height: 1920, frameRate: fps }, fastStart: 'in-memory' });
  let err = null;
  const encoder = new VideoEncoder({ output: (c, m) => muxer.addVideoChunk(c, m), error: (e) => { err = e; } });
  encoder.configure(enc);
  const nVid = Math.max(1, Math.floor((vid.duration - 0.02) * fps)), total = nVid + Math.round(3.5 * fps);
  st.exactBusy = true;
  try {
    const put = async (i) => {
      if (err) throw err;
      const frame = new VideoFrame(cv, { timestamp: Math.round((i * 1e6) / fps), duration: Math.round(1e6 / fps) });
      encoder.encode(frame, { keyFrame: i % 60 === 0 });
      frame.close();
      while (encoder.encodeQueueSize > 4) await sleep(4);
      if (i % 10 === 0) { setHint(`영상을 만드는 중 ${Math.round((i / total) * 100)}%`); await sleep(0); }
    };
    let i = 0;
    st.showResult = false;
    // 빠른 길: 영상을 직접 풀어 받은 장면을 30장/초 칸에 맞춰 넣는다
    try {
      const dec = await openDecoder(st.blob);
      if (Math.abs(dec.width - vid.videoWidth) > 2 || Math.abs(dec.height - vid.videoHeight) > 2) throw new Error('크기 불일치');
      for await (const f of dec.frames(0)) {
        while (i < nVid && i / fps < f.t + f.dur - 0.002) {
          drawReview(i / fps, f.img);
          await put(i++);
        }
        if (i >= nVid) break;
      }
    } catch (e) {
      if (i > 0) throw e;
      console.warn('빠른 내보내기를 쓸 수 없어 기본 방식으로 바꿉니다', e);
    }
    st.perfExportFast = i > 0;
    for (; i < nVid; i++) { await seekTo(vid, i / fps); drawReview(i / fps); await put(i); }
    st.showResult = true;
    for (; i < total; i++) { drawReview(0); await put(i); }
    await encoder.flush();
    if (err) throw err;
    muxer.finalize();
    return { blob: new Blob([muxer.target.buffer], { type: 'video/mp4' }), ext: 'mp4' };
  } finally {
    st.exactBusy = false;
    if (encoder.state !== 'closed') encoder.close();
  }
}
// 재생하면서 그대로 녹화하는 방식 (위 방식을 쓸 수 없는 브라우저용)
async function exportRealtime() {
  const mime = ['video/mp4;codecs=avc1.640028', 'video/mp4;codecs=avc1.42E01E', 'video/webm;codecs=vp9', 'video/webm'].find((m) => MediaRecorder.isTypeSupported(m));
  if (!mime) throw new Error('이 브라우저는 영상 저장을 지원하지 않습니다. 크롬 계열 브라우저에서 열어 주세요.');
  st.showResult = false; vid.playbackRate = 1;
  await seekTo(vid, 0);
  const chunks = [];
  const rec = new MediaRecorder(cv.captureStream(30), { mimeType: mime, videoBitsPerSecond: 8e6 });
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  rec.start(500);
  const ended = once(vid, 'ended');
  await vid.play();
  await ended;
  st.showResult = true;
  await sleep(3500);
  const stopped = once(rec, 'stop');
  rec.stop();
  await stopped;
  return { blob: new Blob(chunks, { type: mime.split(';')[0] }), ext: mime.startsWith('video/mp4') ? 'mp4' : 'webm' };
}
async function exportVideo() {
  if (st.exporting || !st.an || !st.an.summary) return;
  st.exporting = true; ui();
  const setHint = (t) => { $('exportHint').textContent = t; };
  setHint('영상을 만드는 중입니다.');
  vid.pause();
  try {
    let out;
    try { out = await exportExact(setHint); }
    catch (e) {
      console.warn('정확한 내보내기를 쓸 수 없어 녹화 방식으로 바꿉니다', e);
      setHint('영상을 만드는 중입니다. 끝날 때까지 이 탭을 켜 두세요.');
      out = await exportRealtime();
    }
    download(out.blob, `swingscan_${st.stroke}_${stamp()}.${out.ext}`);
    setHint(`저장했습니다 (${out.ext} 파일, 내려받기 폴더).`);
  } catch (e) {
    console.error(e);
    setHint(e.message && e.message.includes('브라우저') ? e.message : '영상을 만들지 못했습니다.');
  }
  setSeg($('rateSeg'), 1); vid.playbackRate = 1;
  st.showResult = true;
  st.exporting = false; ui();
}
function exportPng() {
  if (!st.an || !st.an.summary) return;
  const c = document.createElement('canvas');
  c.width = 1080; c.height = 1920;
  drawResult(c.getContext('2d'), st.an);
  c.toBlob((b) => download(b, `swingscan_${st.stroke}_${stamp()}.png`), 'image/png');
}

// ───────── 조작 연결 ─────────
function setTab(v) {
  st.tab = v;
  setSeg($('tabs'), v);
  ['result', 'compare', 'history'].forEach((k) => { $('tab-' + k).hidden = k !== v; });
  if (v === 'compare') renderCompare();
  else [cmp.A, cmp.B].forEach((c) => c && c.video.pause());
}
seg($('tabs'), setTab);
seg($('strokeSeg'), (v) => { st.stroke = v; if (st.mode === 'review') reanalyze(); renderHistory(); });
seg($('handSeg'), (v) => {
  st.handAuto = v === 'auto';
  if (!st.handAuto) { st.hand = v; st.handBy = 'manual'; }
  localStorage.setItem('swingscan.handAuto', st.handAuto ? '1' : '0'); localStorage.setItem('swingscan.hand', st.hand);
  showHand();
  if (st.mode === 'review' && !st.handAuto) reanalyze();
});
showHand();
$('selLevel').value = st.level;
$('selLevel').addEventListener('change', (e) => { st.level = e.target.value; localStorage.setItem('swingscan.level', st.level); if (st.mode === 'review') reanalyze(); });
seg($('rateSeg'), (v) => { vid.playbackRate = Number(v); });
seg($('toolSeg'), (v) => {
  st.tool = v; st.pending = null;
  dcv.classList.toggle('on', !!v);
  if (v) vid.pause();
  redrawShapes();
}, true);
// 셀카: 화면 쪽 카메라. 촬영 중 화면은 거울처럼 좌우를 뒤집어 보여 주고, 저장되는 영상과 분석은 실제 방향 그대로다.
$('btnFace').addEventListener('click', () => { if (st.mode === 'live') return; st.selfie = !st.selfie; localStorage.setItem('swingscan.selfie', st.selfie ? '1' : '0'); ui(); toast(st.selfie ? '셀카 카메라로 찍습니다 (화면은 거울처럼 보입니다)' : '후면 카메라로 찍습니다'); });
$('btnMic').addEventListener('click', () => { if (st.mode === 'live') return; st.mic = !st.mic; localStorage.setItem('swingscan.mic', st.mic ? '1' : '0'); ui(); toast(st.mic ? '실시간 촬영 때 소리도 함께 녹음합니다(타구음 확인용)' : '소리는 녹음하지 않습니다'); });
$('btnVoice').addEventListener('click', () => { st.voice = !st.voice; localStorage.setItem('swingscan.voice', st.voice ? '1' : '0'); if (st.voice) speak('음성 코치를 켰습니다.'); else hush(); ui(); });
$('btnFile').addEventListener('click', () => $('file').click());
$('file').addEventListener('change', (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (f) loadVideo(f, f.name);
});
$('oxBar').addEventListener('click', (e) => {
  const b = e.target.closest('[data-ox]'); if (!b || !st.ox) return;
  if (b.dataset.ox === 'close') { oxClose(); vid.pause(); } else if (b.dataset.ox === 'again') oxShow(st.ox.k); else oxMark(Number(b.dataset.ox));
});
$('btnCam').addEventListener('click', () => (st.mode === 'live' ? stopLive(true) : startLive()));
$('btnAgain').addEventListener('click', () => { window.scrollTo({ top: 0 }); startLive(); });
$('btnCancel').addEventListener('click', () => { st.token++; vid.pause(); st.mode = st.an ? 'review' : 'idle'; ui(); });
function togglePlay() {
  if (st.mode !== 'review' || st.exporting) return;
  if (st.showResult) { st.showResult = false; ui(); vid.currentTime = 0; vid.play().catch(() => {}); return; }
  if (vid.paused) vid.play().catch(() => {}); else vid.pause();
}
function stepFrame(dir) {
  if (st.mode !== 'review' || st.exporting) return;
  vid.pause(); st.showResult = false; ui();
  vid.currentTime = Math.max(0, Math.min((vid.duration || 0) - 0.01, vid.currentTime + dir / 30));
}
$('btnPlay').addEventListener('click', togglePlay);
$('btnPrev').addEventListener('click', () => stepFrame(-1));
$('btnNext').addEventListener('click', () => stepFrame(1));
$('scrub').addEventListener('input', (e) => { if (st.exporting) return; st.showResult = false; ui(); vid.currentTime = (Number(e.target.value) / 1000) * (vid.duration || 0); });
$('chips').addEventListener('click', (e) => { const c = e.target.closest('.chip'); if (c && !st.exporting) jumpTo(Number(c.dataset.k)); });
$('btnClear').addEventListener('click', () => { st.shapes = []; st.pending = null; redrawShapes(); });
$('btnSkel').addEventListener('click', (e) => { st.skeleton = !st.skeleton; e.currentTarget.classList.toggle('on', st.skeleton); });
$('btnResult').addEventListener('click', () => { if (st.exporting) return; st.showResult = !st.showResult; if (st.showResult) vid.pause(); ui(); });
$('btnExport').addEventListener('click', exportVideo);
$('btnPng').addEventListener('click', exportPng);
vid.addEventListener('ended', () => { if (st.mode === 'review' && !st.exactBusy) { st.showResult = true; ui(); } });
document.addEventListener('keydown', (e) => {
  if (e.target.closest('input, select, textarea') || st.mode !== 'review') return;
  if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
  else if (e.code === 'ArrowLeft') { e.preventDefault(); stepFrame(-1); }
  else if (e.code === 'ArrowRight') { e.preventDefault(); stepFrame(1); }
});
document.addEventListener('dragover', (e) => e.preventDefault());
document.addEventListener('drop', (e) => {
  e.preventDefault();
  const f = [...(e.dataTransfer?.files || [])].find((x) => x.type.startsWith('video/'));
  if (f) loadVideo(f, f.name); else toast('영상 파일을 놓아 주세요');
});

renderResult(); renderCompare(); ui();
refreshSessions();
// 학습 모델(스윙 거르기·수준 판정)은 켤 때 한 번 받아 둔다. 못 받으면 그 기능만 빠지고 나머지는 그대로 돈다.
(async () => {
  try {
    const get = (f) => fetch(new URL(`../models/${f}`, import.meta.url)).then((r) => { if (!r.ok) throw new Error(f); return r.json(); });
    const [shot, serve, level] = await Promise.all([get('shot.json'), get('serve.json'), get('level.json')]);
    setShotModels({ shot, serve }); setLevelModel(level);
    if (st.fr && st.mode === 'review') reanalyze(!st.fromHistory); // 방금 분석한 영상이면 수준 판정을 기록에도 남긴다
  } catch (e) { console.warn('학습 모델을 불러오지 못했습니다', e); }
})();
requestAnimationFrame(loop);

// 개발 확인용: ?src=영상주소 로 열면 그 영상을 바로 분석한다
const srcParam = new URLSearchParams(location.search).get('src');
if (srcParam) fetch(srcParam).then((r) => r.blob()).then((b) => loadVideo(b, srcParam.split('/').pop())).catch(() => toast('영상을 불러오지 못했습니다'));
