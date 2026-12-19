// 타구음 확인(측정만, 채점 제외).
// 소리를 2.7ms(128표본) 칸마다 "날카로운 소리의 세기" 하나로 줄여 둔다. 원음은 영상 파일 안에만 남는다.
// 소리는 스스로 스윙을 찾지 않는다. 영상이 잡은 임팩트 시각 둘레에서만 듣는다(옆 코트 소리에 덜 속게).
const BLOCK = 128;
const WIN = 0.3;        // 영상 임팩트 앞뒤로 듣는 폭(초). 기기마다 소리가 늦게 들어오는 정도를 아직 모르므로 넉넉히
const MIN_DB = 15;      // 바닥 소음보다 이만큼 커야 타구음으로 본다
const MIN_RISE = 3;     // 직전 50ms보다 이 배수 이상 갑자기 커져야 한다(말소리·바람 거르기)

// 표본 → 칸별 세기. 이웃 표본의 차이를 써서 낮은 소리(말·바람·웅웅거림)를 줄인다.
export function envOf(x, prev = 0) {
  const n = Math.floor(x.length / BLOCK), env = new Float32Array(n);
  let p = prev;
  for (let b = 0, i = 0; b < n; b++) {
    let e = 0;
    for (let k = 0; k < BLOCK; k++, i++) { const d = x[i] - p; e += d * d; p = x[i]; }
    env[b] = Math.sqrt(e / BLOCK);
  }
  return env;
}

// 올린 영상·저장된 영상: 파일에서 소리를 풀어 읽는다. 소리가 없거나 너무 크면 null.
export async function decodeSound(blob, maxBytes = 150e6) {
  if (!blob || blob.size > maxBytes) return null;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  const ctx = new AC();
  try {
    const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
    if (!buf || !buf.length) return null;
    const env = envOf(buf.getChannelData(0));
    return { env, hop: BLOCK / buf.sampleRate, t0: 0 };
  } catch { return null; } finally { ctx.close().catch(() => {}); }
}

// 실시간 촬영: 마이크 소리를 그때그때 칸별 세기로만 적어 둔다(15분에 1.3MB).
const TAP = `registerProcessor('env-tap', class extends AudioWorkletProcessor {
  constructor() { super(); this.p = 0; this.buf = new Float32Array(64); this.n = 0; this.f0 = -1; }
  process(inputs) {
    const x = inputs[0] && inputs[0][0];
    if (!x) return true;
    if (this.n === 0) this.f0 = currentFrame;
    let e = 0, p = this.p;
    for (let k = 0; k < x.length; k++) { const d = x[k] - p; e += d * d; p = x[k]; }
    this.p = p; this.buf[this.n++] = Math.sqrt(e / x.length);
    if (this.n === 64) { this.port.postMessage({ f0: this.f0, v: this.buf.slice() }); this.n = 0; }
    return true;
  }
});`;
export async function tapSound(stream) {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC || !stream.getAudioTracks().length || !window.AudioWorkletNode) return null;
  const ctx = new AC();
  const url = URL.createObjectURL(new Blob([TAP], { type: 'text/javascript' }));
  try {
    await ctx.audioWorklet.addModule(url);
    if (ctx.state === 'suspended') ctx.resume().catch(() => {}); // 기다리지 않는다: 허용되지 않으면 소리 기록만 빈 채로 촬영은 계속
    const src = ctx.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(ctx, 'env-tap', { numberOfInputs: 1, numberOfOutputs: 1 });
    const mute = ctx.createGain(); mute.gain.value = 0;
    src.connect(node); node.connect(mute); mute.connect(ctx.destination);
    const parts = []; let first = -1;
    node.port.onmessage = (e) => { if (first < 0) first = e.data.f0; parts.push(e.data.v); };
    const pair = { perf: performance.now(), ctx: ctx.currentTime };
    return {
      // tStart: 영상 장면 시각의 0점(performance.now 값). 돌려주는 t0는 그 0점 기준 첫 칸의 시각(초)
      stop(tStart) {
        try { src.disconnect(); node.disconnect(); } catch { /* 이미 끊김 */ }
        const sr = ctx.sampleRate; ctx.close().catch(() => {});
        if (!parts.length) return null;
        const env = new Float32Array(parts.length * 64);
        parts.forEach((v, i) => env.set(v, i * 64));
        return { env, hop: BLOCK / sr, t0: first / sr - pair.ctx + (pair.perf - tStart) / 1000 };
      },
    };
  } catch { ctx.close().catch(() => {}); return null; } finally { URL.revokeObjectURL(url); }
}

const median = (a) => { if (!a.length) return NaN; const s = Float32Array.from(a).sort(); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

// 한 칸이 "갑자기 커진 날카로운 소리"인지: [세기(dB, 바닥 대비), 직전 대비 배수]
function sharp(env, i, floor, hop) {
  const a = Math.max(0, i - Math.round(0.06 / hop)), b = Math.max(0, i - Math.round(0.012 / hop));
  let s = 0; for (let k = a; k < b; k++) s += env[k];
  const before = b > a ? s / (b - a) : floor;
  return [20 * Math.log10(env[i] / floor), env[i] / (before + floor * 0.5)];
}

// 스윙마다 영상 임팩트 둘레의 타구음을 찾고, 스윙과 상관없는 날카로운 소리도 센다.
export function matchHits(snd, swings) {
  if (!snd || !snd.env || snd.env.length < 200 || !swings.length) return null;
  const { env, hop, t0 } = snd, n = env.length;
  const sample = []; for (let i = 0; i < n; i += 7) sample.push(env[i]);
  const floor = Math.max(median(sample), 1e-6);
  if (Math.max(...sample) < floor * 3 && floor <= 1e-6) return null; // 무음
  const at = (t) => Math.round((t - t0) / hop);
  const per = swings.map((s) => {
    const a = Math.max(1, at(s.tI - WIN)), b = Math.min(n - 1, at(s.tI + WIN));
    let best = -1;
    for (let i = a; i <= b; i++) if (best < 0 || env[i] > env[best]) best = i;
    if (best < 0) return { hit: false, covered: false };
    const [db, rise0] = sharp(env, best, floor, hop);
    // 소리가 시작된 칸(꼭짓점의 절반을 처음 넘은 곳)을 임팩트 소리 시각으로 삼는다
    let on = best; while (on > a && env[on - 1] >= env[best] * 0.5) on--;
    const rise = Math.max(rise0, sharp(env, on, floor, hop)[1]);
    return { covered: true, hit: db >= MIN_DB && rise >= MIN_RISE, db, rise, t: t0 + on * hop, dt: t0 + on * hop - s.tI };
  });
  const hits = per.filter((p) => p.hit);
  const med = hits.length ? median(hits.map((p) => p.dt)) : NaN;
  const spread = hits.length >= 3 ? median(hits.map((p) => Math.abs(p.dt - med))) * 1.48 : NaN;
  for (const p of per) if (p.hit) p.dev = p.dt - med;
  // 스윙 밖 소리: 같은 기준을 넘는 날카로운 소리 중 어느 스윙 창에도 들지 않는 것
  const hitLevel = hits.length ? median(hits.map((p) => p.db)) : NaN;
  let stray = 0, strayLoud = 0, last = -1e9;
  const gap = Math.round(0.15 / hop), th = floor * 10 ** (MIN_DB / 20);
  for (let i = 1; i < n - 1; i++) {
    if (env[i] < th || env[i] < env[i - 1] || env[i] < env[i + 1] || i - last < gap) continue;
    const [db, rise] = sharp(env, i, floor, hop);
    if (rise < MIN_RISE) continue;
    last = i;
    const t = t0 + i * hop;
    if (swings.some((s) => Math.abs(t - s.tI) <= WIN)) continue;
    stray++;
    if (Number.isFinite(hitLevel) && db >= hitLevel - 6) strayLoud++; // 내 타구음과 크기가 비슷한 것(크기로는 못 거르는 것)
  }
  const dur = n * hop;
  return { per, n: swings.length, hits: hits.length, med, spread, stray, strayLoud, hitLevel, dur, win: WIN };
}
