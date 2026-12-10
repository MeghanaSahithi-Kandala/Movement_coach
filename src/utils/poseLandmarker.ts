import {
  DrawingUtils,
  FilesetResolver,
  NormalizedLandmark,
  PoseLandmarker,
  PoseLandmarkerOptions,
} from '@mediapipe/tasks-vision';

export const MEDIAPIPE_WASM_BASE_PATH = '/mediapipe/wasm';
export const POSE_LANDMARKER_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';

export type PoseTrackingIssue = 'ok' | 'missing' | 'out_of_frame' | 'low_confidence';

export interface PoseQualityEvaluation {
  status: PoseTrackingIssue;
  confidencePercent: number;
  message: string;
}

const CORE_TORSO_INDICES = [0, 11, 12, 23, 24] as const;
const SHOULDER_INDICES = [11, 12] as const;
const EDGE_MARGIN = 0.02;

function buildPoseOptions(delegate: 'GPU' | 'CPU'): PoseLandmarkerOptions {
  return {
    baseOptions: {
      modelAssetPath: POSE_LANDMARKER_MODEL_URL,
      delegate,
    },
    runningMode: 'VIDEO',
    numPoses: 1,
    minPoseDetectionConfidence: 0.5,
    minPosePresenceConfidence: 0.5,
    minTrackingConfidence: 0.5,
  };
}

/**
 * Initializes a single-person MediaPipe PoseLandmarker configured for VIDEO mode,
 * matching the official MediaPipe web setup with a CPU fallback when GPU WebGL is unavailable.
 */
export async function createVideoPoseLandmarker(): Promise<PoseLandmarker> {
  const vision = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_BASE_PATH);

  try {
    return await PoseLandmarker.createFromOptions(vision, buildPoseOptions('GPU'));
  } catch {
    return await PoseLandmarker.createFromOptions(vision, buildPoseOptions('CPU'));
  }
}

function isOutOfFrame(lm: NormalizedLandmark): boolean {
  return (
    lm.x < EDGE_MARGIN ||
    lm.x > 1 - EDGE_MARGIN ||
    lm.y < EDGE_MARGIN ||
    lm.y > 1 - EDGE_MARGIN
  );
}

/**
 * Evaluates whether a single person's pose is sufficiently inside the frame and
 * tracked with reliable confidence.
 */
export function evaluatePoseTrackingQuality(
  landmarks: NormalizedLandmark[] | undefined
): PoseQualityEvaluation {
  if (!landmarks || landmarks.length === 0) {
    return {
      status: 'missing',
      confidencePercent: 0,
      message: 'No person detected in frame. Step into view and retry.',
    };
  }

  const visibleLandmarks = landmarks.filter((lm) => (lm.visibility ?? 0) >= 0.5);
  const avgVisibleConfidence =
    visibleLandmarks.length > 0
      ? visibleLandmarks.reduce((sum, lm) => sum + (lm.visibility ?? 0), 0) /
        visibleLandmarks.length
      : 0;

  const shouldersVisible = SHOULDER_INDICES.every(
    (idx) => (landmarks[idx]?.visibility ?? 0) >= 0.45
  );

  const visibleCoreLandmarks = CORE_TORSO_INDICES.map((idx) => landmarks[idx]).filter(
    (lm): lm is NormalizedLandmark => Boolean(lm && (lm.visibility ?? 0) >= 0.45)
  );

  const clippedCoreCount = visibleCoreLandmarks.filter(isOutOfFrame).length;

  if (clippedCoreCount > 0) {
    return {
      status: 'out_of_frame',
      confidencePercent: Math.round(avgVisibleConfidence * 100),
      message:
        'You appear partially out of frame. Step back so your body stays inside the frame and retry.',
    };
  }

  if (!shouldersVisible || visibleLandmarks.length < 8 || avgVisibleConfidence < 0.58) {
    return {
      status: 'low_confidence',
      confidencePercent: Math.round(avgVisibleConfidence * 100),
      message:
        'Tracking confidence is low. Improve lighting, face the camera clearly, and retry.',
    };
  }

  return {
    status: 'ok',
    confidencePercent: Math.round(avgVisibleConfidence * 100),
    message: 'Pose tracked',
  };
}

/**
 * Draws the detected pose skeleton (connections + joint landmarks) onto a 2D canvas
 * using MediaPipe's DrawingUtils.
 */
export function drawPoseSkeleton(
  drawingUtils: DrawingUtils,
  landmarks: NormalizedLandmark[]
): void {
  drawingUtils.drawConnectors(landmarks, PoseLandmarker.POSE_CONNECTIONS, {
    color: '#4ADE80',
    lineWidth: 3,
  });
  drawingUtils.drawLandmarks(landmarks, {
    color: '#FFFFFF',
    fillColor: '#E84A27',
    lineWidth: 1.5,
    radius: 4,
  });
}
