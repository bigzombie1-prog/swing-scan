// MediaPipe 자세 인식 감싸개. 엔진과 모델은 vendor 폴더에 있어 인터넷 없이도 돈다.
import { FilesetResolver, PoseLandmarker } from '../vendor/tasks-vision/vision_bundle.mjs';

let landmarker = null;
let loaded = null;
let lastTs = 0;
let base = 0;
export let delegateUsed = '';

export async function initPose(model = 'full') {
  if (landmarker && loaded === model) return landmarker;
  if (landmarker) { landmarker.close(); landmarker = null; }
  const fileset = await FilesetResolver.forVisionTasks(new URL('../vendor/tasks-vision/wasm', import.meta.url).href);
  const modelAssetPath = new URL(`../vendor/models/pose_landmarker_${model}.task`, import.meta.url).href;
  const make = (delegate) =>
    PoseLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath, delegate },
      runningMode: 'VIDEO',
      numPoses: 1,
      minPoseDetectionConfidence: 0.4,
      minPosePresenceConfidence: 0.4,
      minTrackingConfidence: 0.4,
    });
  try { landmarker = await make('GPU'); delegateUsed = 'GPU'; }
  catch (e) { landmarker = await make('CPU'); delegateUsed = 'CPU'; }
  loaded = model;
  return landmarker;
}

// 새 영상·새 촬영을 시작할 때 부른다 (엔진은 시각이 항상 커져야 한다)
export function newStream() {
  base = lastTs + 1000;
}

// source: video 요소, tMs: 그 영상 안에서의 시각(ms). 반환: {lm, w} 또는 null
export function detect(source, tMs) {
  let ts = base + Math.round(tMs);
  if (ts <= lastTs) ts = lastTs + 1;
  lastTs = ts;
  const res = landmarker.detectForVideo(source, ts);
  const a = res.landmarks && res.landmarks[0];
  const b = res.worldLandmarks && res.worldLandmarks[0];
  if (!a || !b) return null;
  const lm = new Float32Array(132), w = new Float32Array(99);
  for (let i = 0; i < 33; i++) {
    lm[i * 4] = a[i].x; lm[i * 4 + 1] = a[i].y; lm[i * 4 + 2] = a[i].z; lm[i * 4 + 3] = a[i].visibility ?? 1;
    w[i * 3] = b[i].x; w[i * 3 + 1] = b[i].y; w[i * 3 + 2] = b[i].z;
  }
  return { lm, w };
}
