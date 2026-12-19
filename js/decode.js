// 영상을 한 장씩 찾아가지(seek) 않고 직접 풀어서 순서대로 받는다. 장면마다 찾아가는 데 드는 시간이 없어져 분석과 내보내기가 빨라진다.
// mp4(와 mov) 파일에서만 쓰고, 열 수 없으면 오류를 던져 부르는 쪽이 예전 방식으로 돌아가게 한다.

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function demux(blob) {
  // mp4 계열이 아니면 해석기를 돌리지 않는다 (앞 12바이트의 상자 이름으로 가린다)
  const head = new TextDecoder('latin1').decode(await blob.slice(4, 8).arrayBuffer());
  if (!['ftyp', 'styp', 'moov', 'free', 'wide', 'mdat', 'skip'].includes(head)) throw new Error('mp4 아님');
  const { createFile, MP4BoxBuffer, DataStream, Endianness } = await import('../vendor/mp4box/mp4box.all.mjs');
  const file = createFile();
  let track = null, failed = null;
  const samples = [];
  file.onError = (e) => { failed = new Error('mp4 해석 실패: ' + e); };
  file.onReady = (info) => {
    track = info.videoTracks && info.videoTracks[0];
    if (!track) { failed = new Error('영상 트랙 없음'); return; }
    file.setExtractionOptions(track.id, null, { nbSamples: 500 });
    file.start();
  };
  file.onSamples = (id, user, list) => { for (const s of list) samples.push(s); };
  // 해석기가 "다음엔 여기부터 달라"고 알려 주는 자리를 따라간다 (정보 상자가 파일 끝에 있는 영상은 앞부분을 다시 읽어야 한다)
  const CH = 4 * 1024 * 1024;
  let pos = 0;
  for (let guard = 0; pos < blob.size && !failed && guard < 4 + 3 * Math.ceil(blob.size / CH); guard++) {
    const buf = await blob.slice(pos, pos + CH).arrayBuffer();
    const next = file.appendBuffer(MP4BoxBuffer.fromArrayBuffer(buf, pos));
    pos = Number.isFinite(next) && next !== pos ? next : pos + buf.byteLength;
    if (track && samples.length >= track.nb_samples) break;
  }
  file.flush();
  if (failed) throw failed;
  if (!track || !samples.length) throw new Error('mp4가 아니거나 장면이 없음');
  // 코덱 설정 상자(avcC 등)를 꺼내 디코더에 넘긴다
  let description;
  const entry = samples[0].description;
  const box = entry && (entry.avcC || entry.hvcC || entry.vpcC || entry.av1C);
  if (box) {
    const ds = new DataStream(undefined, 0, Endianness.BIG_ENDIAN);
    box.write(ds);
    description = new Uint8Array(ds.buffer, 8);
  }
  const m = track.matrix || [65536, 0, 0, 0, 65536];
  const rot = ((Math.round(Math.atan2(m[1], m[0]) / (Math.PI / 2)) % 4) + 4) % 4; // 90도 단위 회전 횟수
  return { track, samples, description, rot };
}

// 반환: { width, height, count, duration, frames(step) }
// frames(step)는 { t, dur, img }를 차례로 내준다. img는 다음 장면을 받기 전까지만 쓸 수 있다.
export async function openDecoder(blob) {
  if (!('VideoDecoder' in window)) throw new Error('VideoDecoder 없음');
  const { track, samples, description, rot } = await demux(blob);
  const config = { codec: track.codec, codedWidth: track.video.width, codedHeight: track.video.height, description };
  const sup = await VideoDecoder.isConfigSupported(config);
  if (!sup.supported) throw new Error('지원하지 않는 코덱 ' + track.codec);
  const c0 = samples.reduce((a, s) => Math.min(a, s.cts), Infinity);
  const us = (v, ts) => Math.round((v * 1e6) / ts);
  const swap = rot % 2 === 1;
  const width = swap ? track.video.height : track.video.width, height = swap ? track.video.width : track.video.height;
  const last = samples[samples.length - 1];
  const duration = samples.reduce((a, s) => Math.max(a, (s.cts - c0 + s.duration) / s.timescale), 0);
  let rotCv = null, rotCtx = null;
  const upright = (f) => {
    if (!rot) return f;
    if (!rotCv) { rotCv = document.createElement('canvas'); rotCv.width = width; rotCv.height = height; rotCtx = rotCv.getContext('2d'); }
    rotCtx.save();
    rotCtx.translate(width / 2, height / 2);
    rotCtx.rotate((rot * Math.PI) / 2);
    rotCtx.drawImage(f, -f.displayWidth / 2, -f.displayHeight / 2, f.displayWidth, f.displayHeight);
    rotCtx.restore();
    return rotCv;
  };

  async function* frames(step = 0) {
    const queue = [];
    let err = null, done = false, wake = null;
    const poke = () => { if (wake) { const w = wake; wake = null; w(); } };
    const dec = new VideoDecoder({ output: (f) => { queue.push(f); poke(); }, error: (e) => { err = e; poke(); } });
    dec.addEventListener('dequeue', poke);
    dec.configure(config);
    let i = 0, flushing = false, next = -Infinity;
    try {
      for (;;) {
        if (err) throw err;
        while (i < samples.length && dec.decodeQueueSize < 8 && queue.length < 8) {
          const s = samples[i++];
          dec.decode(new EncodedVideoChunk({ type: s.is_sync ? 'key' : 'delta', timestamp: us(s.cts - c0, s.timescale), duration: us(s.duration, s.timescale), data: s.data }));
        }
        if (i >= samples.length && !flushing) { flushing = true; dec.flush().then(() => { done = true; poke(); }, (e) => { err = e; poke(); }); }
        if (queue.length) {
          const f = queue.shift();
          const t = f.timestamp / 1e6;
          try {
            if (t >= next) {
              next = step ? t + step * 0.75 : -Infinity;
              yield { t, dur: (f.duration || us(last.duration, last.timescale)) / 1e6, img: upright(f) };
            }
          } finally { f.close(); }
          continue;
        }
        if (done) break;
        await Promise.race([new Promise((r) => { wake = r; }), sleep(40)]);
      }
    } finally {
      for (const f of queue) f.close();
      if (dec.state !== 'closed') dec.close();
    }
  }
  return { width, height, count: samples.length, duration, frames };
}
