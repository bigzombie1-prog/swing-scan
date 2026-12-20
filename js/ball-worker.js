// 실시간 촬영용 공 찾기 일꾼. 본 화면(자세 인식·그리기)을 붙잡지 않도록 줄인 그림을 받아 여기서 읽고 후보를 찾는다.
// 그림을 그래픽 장치에서 읽어 오는 데만 장면당 10ms쯤 걸리는데, 그 기다림을 본 화면 밖으로 빼는 것이 목적이다.
import { newBallFinder, findBall } from './ball.js';
let F = null, ctx = null, last = -1;
onmessage = (e) => {
  const { id, bmp, w, h, caps } = e.data;
  let c = null;
  try {
    if (id < last) throw new Error('차례가 뒤바뀐 장면'); // 세 장면을 차례대로 견주므로 늦게 온 앞 장면은 버린다
    last = id;
    if (!F || F.w !== w || F.h !== h) { F = newBallFinder(w, h); ctx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true }); }
    ctx.drawImage(bmp, 0, 0, w, h);
    c = findBall(F, ctx.getImageData(0, 0, w, h).data, 4, caps);
  } catch (err) { c = null; }
  try { bmp.close(); } catch (err) { /* 이미 닫힘 */ }
  postMessage({ id, c, shaky: !!(F && F.shaky) });
};
