import { FilesetResolver, HandLandmarker, PoseLandmarker } from '@mediapipe/tasks-vision';

export type VisionModels = {
  poseLandmarker: PoseLandmarker;
  handLandmarker: HandLandmarker | null;
};

const LOCAL_WASM_ROOT = '/mediapipe/wasm';
const LOCAL_POSE_MODEL = '/mediapipe/models/pose_landmarker_full.task';
const LOCAL_HAND_MODEL = '/mediapipe/models/hand_landmarker.task';

const CDN_POSE_MODEL =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task';
const CDN_HAND_MODEL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

let cachedModelsPromise: Promise<VisionModels> | null = null;

async function createPose(fileset: Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>, modelPath: string, delegate: 'GPU' | 'CPU') {
  return PoseLandmarker.createFromOptions(fileset, {
    baseOptions: {
      modelAssetPath: modelPath,
      delegate,
    },
    runningMode: 'VIDEO',
    numPoses: 1,
    minPoseDetectionConfidence: 0.45,
    minPosePresenceConfidence: 0.45,
    minTrackingConfidence: 0.45,
  });
}

async function createHands(fileset: Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>, modelPath: string, delegate: 'GPU' | 'CPU') {
  return HandLandmarker.createFromOptions(fileset, {
    baseOptions: {
      modelAssetPath: modelPath,
      delegate,
    },
    runningMode: 'VIDEO',
    numHands: 2,
    minHandDetectionConfidence: 0.45,
    minHandPresenceConfidence: 0.45,
    minTrackingConfidence: 0.45,
  });
}

async function initVisionModels(): Promise<VisionModels> {
  const fileset = await FilesetResolver.forVisionTasks(LOCAL_WASM_ROOT);

  let poseLandmarker: PoseLandmarker | null = null;
  for (const [modelPath, delegate] of [
    [LOCAL_POSE_MODEL, 'GPU'],
    [LOCAL_POSE_MODEL, 'CPU'],
    [CDN_POSE_MODEL, 'GPU'],
    [CDN_POSE_MODEL, 'CPU'],
  ] as const) {
    try {
      poseLandmarker = await createPose(fileset, modelPath, delegate);
      break;
    } catch {
      // Try next fallback configuration
    }
  }

  if (!poseLandmarker) {
    throw new Error('Could not initialize MediaPipe PoseLandmarker.');
  }

  let handLandmarker: HandLandmarker | null = null;
  for (const [modelPath, delegate] of [
    [LOCAL_HAND_MODEL, 'GPU'],
    [LOCAL_HAND_MODEL, 'CPU'],
    [CDN_HAND_MODEL, 'GPU'],
  ] as const) {
    try {
      handLandmarker = await createHands(fileset, modelPath, delegate);
      break;
    } catch {
      // Hand tracking is optional; pose landmarks still drive wrists/hands.
    }
  }

  return { poseLandmarker, handLandmarker };
}

export function getVisionModels(): Promise<VisionModels> {
  if (!cachedModelsPromise) {
    cachedModelsPromise = initVisionModels().catch((err) => {
      cachedModelsPromise = null;
      throw err;
    });
  }
  return cachedModelsPromise;
}
