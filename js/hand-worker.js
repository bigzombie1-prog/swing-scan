// 라켓 찾기 일꾼. 한 번 찾는 데 0.1초 넘게 걸려, 본 화면에서 돌리면 자세 인식이 그만큼 멈춘다. 그래서 따로 돌린다.
// 인식 엔진이 importScripts를 쓰므로 모듈 일꾼이 아니라 보통 일꾼으로 띄우고, 엔진은 여기서 불러온다.
let det = null;
const ready = (async () => {
  const { FilesetResolver, ObjectDetector } = await import('../vendor/tasks-vision/vision_bundle.mjs');
  const fileset = await FilesetResolver.forVisionTasks(new URL('../vendor/tasks-vision/wasm', self.location.href).href);
  det = await ObjectDetector.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: new URL('../vendor/models/efficientdet_lite0.tflite', self.location.href).href, delegate: 'CPU' },
    runningMode: 'IMAGE', scoreThreshold: 0.2, maxResults: 3, categoryAllowlist: ['tennis racket'],
  });
})();
ready.then(() => self.postMessage({ ready: true }), (e) => self.postMessage({ ready: false, why: String(e) }));
self.onmessage = async (e) => {
  const { id, bmp } = e.data;
  let boxes = [];
  try {
    await ready;
    const res = det.detect(bmp);
    boxes = (res.detections || []).map((d) => ({ x: d.boundingBox.originX, y: d.boundingBox.originY, w: d.boundingBox.width, h: d.boundingBox.height, s: d.categories[0].score }));
  } catch (err) { /* 못 찾은 것으로 친다 */ }
  try { bmp.close(); } catch (err) { /* 무시 */ }
  self.postMessage({ id, boxes });
};
