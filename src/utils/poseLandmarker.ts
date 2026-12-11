import {
  DrawingUtils,
  FilesetResolver,
  NormalizedLandmark,
  PoseLandmarker,
  PoseLandmarkerOptions,
} from '@mediapipe/tasks-vision';
import { PoseClipAnalysis } from '../types/coaching';

export interface RecordedPoseFrame {
  timeSec: number;
  landmarks: NormalizedLandmark[] | null;
  confidencePercent: number;
}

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

function jointAngleDeg(
  a: NormalizedLandmark,
  vertex: NormalizedLandmark,
  b: NormalizedLandmark
): number {
  const v1x = a.x - vertex.x;
  const v1y = a.y - vertex.y;
  const v2x = b.x - vertex.x;
  const v2y = b.y - vertex.y;
  const dot = v1x * v2x + v1y * v2y;
  const mag1 = Math.hypot(v1x, v1y) || 1;
  const mag2 = Math.hypot(v2x, v2y) || 1;
  const cos = Math.max(-1, Math.min(1, dot / (mag1 * mag2)));
  return Math.round((Math.acos(cos) * 180) / Math.PI);
}

const MIN_LANDMARK_CONFIDENCE = 0.6;
const MIN_FRAME_CONFIDENCE_PERCENT = 60;
const MIN_CLEAR_LANDING_FRAMES = 3;
const LOWER_BODY_INDICES = [23, 24, 25, 26, 27, 28] as const;

interface ClearLowerBodyFrame {
  timeSec: number;
  confidencePercent: number;
  leftKneeBendDeg: number;
  rightKneeBendDeg: number;
  avgKneeBendDeg: number;
  ankleY: number;
  ankleSpan: number;
  kneeSpan: number;
  hipSpan: number;
  leftKneeInwardRatio: number;
  rightKneeInwardRatio: number;
}

function isClearLowerBodyLandmark(lm: NormalizedLandmark | undefined): lm is NormalizedLandmark {
  if (!lm) return false;
  if ((lm.visibility ?? 0) < MIN_LANDMARK_CONFIDENCE) return false;
  return !isOutOfFrame(lm);
}

function buildKneeBendCheck(
  avgKneeBendDeg: number,
  leftBendDeg: number,
  rightBendDeg: number,
  frameCount: number
) {
  if (avgKneeBendDeg >= 35) {
    return {
      label: 'Knee bend',
      status: `Soft bend (~${avgKneeBendDeg}°)`,
      explanation: `Across ${frameCount} clear landing frames, knees bent ~${avgKneeBendDeg}° (L ${leftBendDeg}° / R ${rightBendDeg}°), showing clear flexion to absorb the landing.`,
    };
  }
  if (avgKneeBendDeg >= 20) {
    return {
      label: 'Knee bend',
      status: `Moderate bend (~${avgKneeBendDeg}°)`,
      explanation: `Across ${frameCount} clear landing frames, knees bent ~${avgKneeBendDeg}° (L ${leftBendDeg}° / R ${rightBendDeg}°). Bending slightly deeper can help soften the catch.`,
    };
  }
  return {
    label: 'Knee bend',
    status: `Minimal bend (~${avgKneeBendDeg}°)`,
    explanation: `Across ${frameCount} clear landing frames, knees stayed relatively straight (~${avgKneeBendDeg}° bend; L ${leftBendDeg}° / R ${rightBendDeg}°).`,
  };
}

function buildInwardKneeCheck(landingFrames: ClearLowerBodyFrame[]): {
  check: { label: string; status: string; explanation: string };
  labelTag: string | null;
} {
  const avgAnkleSpan =
    landingFrames.reduce((sum, f) => sum + f.ankleSpan, 0) / landingFrames.length;
  const avgKneeSpan =
    landingFrames.reduce((sum, f) => sum + f.kneeSpan, 0) / landingFrames.length;
  const avgHipSpan =
    landingFrames.reduce((sum, f) => sum + f.hipSpan, 0) / landingFrames.length;

  const stanceRef = Math.max(avgAnkleSpan, avgHipSpan);
  if (stanceRef < 0.045) {
    return {
      check: {
        label: 'Inward knee movement',
        status: 'Side angle — not measurable',
        explanation:
          'Left-to-right knee separation is too narrow to observe from a side camera angle. Use a front or 45° angle to check inward knee movement.',
      },
      labelTag: null,
    };
  }

  const baseWidth = Math.max(avgAnkleSpan, avgHipSpan * 0.85);
  const ratioPercent = Math.round((avgKneeSpan / baseWidth) * 100);
  const avgLeftRatio =
    landingFrames.reduce((sum, f) => sum + f.leftKneeInwardRatio, 0) / landingFrames.length;
  const avgRightRatio =
    landingFrames.reduce((sum, f) => sum + f.rightKneeInwardRatio, 0) / landingFrames.length;

  if (ratioPercent >= 88) {
    return {
      check: {
        label: 'Inward knee movement',
        status: 'Aligned',
        explanation: `Across ${landingFrames.length} clear landing frames, knee width averaged ${ratioPercent}% of ankle stance width — no inward knee drift observed.`,
      },
      labelTag: 'knees_aligned',
    };
  }

  const leftInward = avgLeftRatio < 0.88;
  const rightInward = avgRightRatio < 0.88;
  const sideTag =
    leftInward && !rightInward
      ? 'left_knee_moved_inward'
      : rightInward && !leftInward
      ? 'right_knee_moved_inward'
      : 'both_knees_moved_inward';

  if (ratioPercent >= 74) {
    return {
      check: {
        label: 'Inward knee movement',
        status: 'Slight inward movement',
        explanation: `Across ${landingFrames.length} clear landing frames, knee width narrowed to ${ratioPercent}% of ankle stance width, showing slight inward movement.`,
      },
      labelTag: sideTag,
    };
  }
  return {
    check: {
      label: 'Inward knee movement',
      status: 'Noticeable inward movement',
      explanation: `Across ${landingFrames.length} clear landing frames, knee width narrowed to ${ratioPercent}% of ankle stance width, showing noticeable inward knee movement.`,
    },
    labelTag: sideTag,
  };
}

/**
 * Analyzes several clear, high-confidence MediaPipe pose frames during landing
 * strictly in the browser. Ignores low-confidence frames and returns movement
 * observations and tracking confidence only (no injury risk or diagnosis).
 */
export function analyzeRecordedPoseFrames(
  frames: RecordedPoseFrame[],
  sourceLabel: PoseClipAnalysis['sourceLabel'] = 'Live pose tracking'
): PoseClipAnalysis {
  const totalFrames = frames.length;

  const clearFrames: ClearLowerBodyFrame[] = frames
    .map((f) => {
      if (!f.landmarks || f.landmarks.length < 29) return null;
      if (f.confidencePercent < MIN_FRAME_CONFIDENCE_PERCENT) return null;

      const lm = f.landmarks;
      const allLowerBodyClear = LOWER_BODY_INDICES.every((idx) =>
        isClearLowerBodyLandmark(lm[idx])
      );
      if (!allLowerBodyClear) return null;

      const leftKneeInterior = jointAngleDeg(lm[23], lm[25], lm[27]);
      const rightKneeInterior = jointAngleDeg(lm[24], lm[26], lm[28]);
      const leftKneeBendDeg = Math.max(0, 180 - leftKneeInterior);
      const rightKneeBendDeg = Math.max(0, 180 - rightKneeInterior);
      const midX = (lm[23].x + lm[24].x) / 2;
      const leftAnkleDist = Math.max(0.02, Math.abs(lm[27].x - midX));
      const rightAnkleDist = Math.max(0.02, Math.abs(lm[28].x - midX));
      const leftKneeDist = Math.abs(lm[25].x - midX);
      const rightKneeDist = Math.abs(lm[26].x - midX);

      return {
        timeSec: f.timeSec,
        confidencePercent: f.confidencePercent,
        leftKneeBendDeg,
        rightKneeBendDeg,
        avgKneeBendDeg: (leftKneeBendDeg + rightKneeBendDeg) / 2,
        ankleY: (lm[27].y + lm[28].y) / 2,
        ankleSpan: Math.abs(lm[27].x - lm[28].x),
        kneeSpan: Math.abs(lm[25].x - lm[26].x),
        hipSpan: Math.abs(lm[23].x - lm[24].x),
        leftKneeInwardRatio: leftKneeDist / leftAnkleDist,
        rightKneeInwardRatio: rightKneeDist / rightAnkleDist,
      };
    })
    .filter((item): item is ClearLowerBodyFrame => item !== null);

  const clearFramesUsed = clearFrames.length;
  const ignoredLowConfidenceFrames = Math.max(0, totalFrames - clearFramesUsed);

  const avgConfidencePercent =
    clearFramesUsed > 0
      ? Math.round(
          clearFrames.reduce((acc, f) => acc + f.confidencePercent, 0) / clearFramesUsed
        )
      : 0;

  if (clearFramesUsed < MIN_CLEAR_LANDING_FRAMES) {
    const trackedAny = frames.some((f) => Boolean(f.landmarks && f.landmarks.length > 0));
    return {
      sourceLabel,
      totalFrames,
      clearFramesUsed,
      ignoredLowConfidenceFrames,
      landingFramesAnalyzed: 0,
      avgConfidencePercent,
      hasLowerBodyData: false,
      jumpDetected: false,
      observationLabels: [trackedAny ? 'low_tracking_confidence' : 'person_out_of_frame'],
      summary:
        totalFrames === 0
          ? 'No frames were captured. Step into full view and record again.'
          : `Only ${clearFramesUsed} clear lower-body frame${clearFramesUsed === 1 ? '' : 's'} passed confidence filtering (${ignoredLowConfidenceFrames} low-confidence or clipped frames ignored). Step back with full body in good lighting and try again.`,
    };
  }

  let minAnkleY = Infinity;
  let maxAnkleY = -Infinity;
  let peakAirIndex = 0;

  clearFrames.forEach((f, idx) => {
    if (f.ankleY < minAnkleY) {
      minAnkleY = f.ankleY;
      peakAirIndex = idx;
    }
    if (f.ankleY > maxAnkleY) {
      maxAnkleY = f.ankleY;
    }
  });

  const jumpDetected = maxAnkleY - minAnkleY >= 0.04;
  const searchStart = jumpDetected ? peakAirIndex : 0;

  // Locate peak landing flexion (greatest average knee bend) after takeoff
  let landingPeakIdx = searchStart;
  let maxKneeBend = -Infinity;
  for (let i = searchStart; i < clearFrames.length; i++) {
    if (clearFrames[i].avgKneeBendDeg > maxKneeBend) {
      maxKneeBend = clearFrames[i].avgKneeBendDeg;
      landingPeakIdx = i;
    }
  }

  // Select a multi-frame window (up to 7 clear frames) spanning the landing phase
  const halfWindow = 3;
  const windowStart = Math.max(searchStart, landingPeakIdx - halfWindow);
  const windowEnd = Math.min(clearFrames.length, landingPeakIdx + halfWindow + 1);
  let landingWindow = clearFrames.slice(windowStart, windowEnd);
  if (landingWindow.length < MIN_CLEAR_LANDING_FRAMES) {
    const fallbackStart = Math.max(0, clearFrames.length - Math.min(5, clearFrames.length));
    landingWindow = clearFrames.slice(fallbackStart);
  }

  const landingFramesAnalyzed = landingWindow.length;
  const leftKneeBendDeg = Math.round(
    landingWindow.reduce((sum, f) => sum + f.leftKneeBendDeg, 0) / landingFramesAnalyzed
  );
  const rightKneeBendDeg = Math.round(
    landingWindow.reduce((sum, f) => sum + f.rightKneeBendDeg, 0) / landingFramesAnalyzed
  );
  const kneeBendDeg = Math.round((leftKneeBendDeg + rightKneeBendDeg) / 2);

  const kneeBendCheck = buildKneeBendCheck(
    kneeBendDeg,
    leftKneeBendDeg,
    rightKneeBendDeg,
    landingFramesAnalyzed
  );
  const { check: inwardKneeCheck, labelTag: inwardLabelTag } = buildInwardKneeCheck(landingWindow);
  const peakFrame = clearFrames[landingPeakIdx];

  const observationLabels: string[] = [];
  if (inwardLabelTag) {
    observationLabels.push(inwardLabelTag);
  }
  if (kneeBendDeg < 20) {
    observationLabels.push('minimal_knee_bend');
  } else if (kneeBendDeg < 35) {
    observationLabels.push('moderate_knee_bend');
  } else {
    observationLabels.push('soft_knee_bend');
  }
  if (Math.abs(leftKneeBendDeg - rightKneeBendDeg) >= 15) {
    observationLabels.push('asymmetric_knee_bend');
  }

  const summary = jumpDetected
    ? `Analyzed ${landingFramesAnalyzed} clear landing frames around ${peakFrame.timeSec.toFixed(1)}s (${ignoredLowConfidenceFrames} low-confidence frames ignored). Observed ${kneeBendCheck.status.toLowerCase()} and ${inwardKneeCheck.status.toLowerCase()}.`
    : `Analyzed ${landingFramesAnalyzed} clear frames (${ignoredLowConfidenceFrames} low-confidence frames ignored), with minimal vertical jump lift detected. Observed ${kneeBendCheck.status.toLowerCase()} and ${inwardKneeCheck.status.toLowerCase()}.`;

  return {
    sourceLabel,
    totalFrames,
    clearFramesUsed,
    ignoredLowConfidenceFrames,
    landingFramesAnalyzed,
    avgConfidencePercent,
    hasLowerBodyData: true,
    jumpDetected,
    peakLandingTimeSec: Number(peakFrame.timeSec.toFixed(1)),
    kneeBendDeg,
    leftKneeBendDeg,
    rightKneeBendDeg,
    kneeBendCheck,
    inwardKneeCheck,
    observationLabels,
    summary,
  };
}

const ACCEPTED_VIDEO_EXTENSIONS = ['.mp4', '.mov', '.m4v', '.webm'];
const ACCEPTED_VIDEO_MIME_PREFIXES = [
  'video/mp4',
  'video/quicktime',
  'video/webm',
  'video/x-m4v',
];

export const UPLOAD_ACCEPT_ATTRIBUTE =
  'video/mp4,video/quicktime,video/webm,video/x-m4v,.mp4,.mov,.m4v,.webm';

/**
 * Validates that a user-selected file is a non-empty supported video format (MP4, MOV, M4V, WebM).
 */
export function validateUploadedVideoFile(file: File): string | null {
  if (file.size === 0) {
    return `"${file.name}" is empty (0 bytes). Please select a valid video file.`;
  }

  const lowerName = file.name.toLowerCase();
  const hasSupportedExt = ACCEPTED_VIDEO_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
  const mime = (file.type || '').toLowerCase();
  const hasSupportedMime = ACCEPTED_VIDEO_MIME_PREFIXES.some((prefix) => mime.startsWith(prefix));

  if (!hasSupportedExt && !hasSupportedMime) {
    return `Unsupported file format ("${file.name}"). Please upload an MP4, MOV, M4V, or WebM video.`;
  }

  return null;
}

export interface VideoUploadProgress {
  stage: 'loading_model' | 'reading_video' | 'analyzing';
  percent: number;
  currentFrame: number;
  totalFrames: number;
  message: string;
}

export interface UploadedVideoAnalysisResult {
  analysis: PoseClipAnalysis;
  durationSec: number;
  recordedFrames: RecordedPoseFrame[];
}

function waitForVideoEvent(
  video: HTMLVideoElement,
  eventName: 'loadeddata' | 'seeked',
  timeoutMs: number,
  signal?: AbortSignal
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }

    let timer = 0;
    const cleanup = () => {
      window.clearTimeout(timer);
      video.removeEventListener(eventName, onSuccess);
      video.removeEventListener('error', onError);
      signal?.removeEventListener('abort', onAbort);
    };
    const onSuccess = () => {
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(new Error('This video could not be decoded by your browser.'));
    };
    const onAbort = () => {
      cleanup();
      reject(new DOMException('Aborted', 'AbortError'));
    };

    timer = window.setTimeout(() => {
      cleanup();
      reject(
        new Error(
          'Timed out reading frames from this video. Try a shorter or standard H.264 MP4/MOV file.'
        )
      );
    }, timeoutMs);

    video.addEventListener(eventName, onSuccess, { once: true });
    video.addEventListener('error', onError, { once: true });
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Runs the same MediaPipe PoseLandmarker single-person tracking and landing analysis
 * on a local uploaded video entirely in the browser (never uploaded or saved).
 */
export async function analyzeUploadedVideoFile(options: {
  videoUrl: string;
  signal?: AbortSignal;
  onProgress?: (progress: VideoUploadProgress) => void;
  onFrameSkeleton?: (
    landmarks: NormalizedLandmark[] | null,
    videoWidth: number,
    videoHeight: number
  ) => void;
}): Promise<UploadedVideoAnalysisResult> {
  const { videoUrl, signal, onProgress, onFrameSkeleton } = options;

  onProgress?.({
    stage: 'loading_model',
    percent: 5,
    currentFrame: 0,
    totalFrames: 0,
    message: 'Loading MediaPipe Pose Landmarker model…',
  });

  const landmarker = await createVideoPoseLandmarker();
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.src = videoUrl;

  try {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    onProgress?.({
      stage: 'reading_video',
      percent: 10,
      currentFrame: 0,
      totalFrames: 0,
      message: 'Reading video metadata in your browser…',
    });

    if (video.readyState < 2) {
      await waitForVideoEvent(video, 'loadeddata', 10000, signal);
    }

    const duration = video.duration;
    if (!Number.isFinite(duration) || duration < 0.2 || video.videoWidth === 0 || video.videoHeight === 0) {
      throw new Error(
        'This video file is unreadable or too short to analyze. Please choose another MP4 or MOV video.'
      );
    }

    const maxAnalyzeDurationSec = Math.min(duration, 20);
    const maxSampleFrames = 150;
    const stepSec = Math.max(1 / 12, maxAnalyzeDurationSec / maxSampleFrames);
    const timestamps: number[] = [];
    for (let t = 0; t <= maxAnalyzeDurationSec - 0.02; t += stepSec) {
      timestamps.push(Number(t.toFixed(3)));
    }
    if (timestamps.length === 0) {
      timestamps.push(0);
    }

    const recordedFrames: RecordedPoseFrame[] = [];
    let lastTimestampMs = -1;

    for (let i = 0; i < timestamps.length; i++) {
      if (signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }

      const t = timestamps[i];
      if (Math.abs(video.currentTime - t) > 0.005) {
        video.currentTime = t;
        await waitForVideoEvent(video, 'seeked', 5000, signal);
      }

      const nowMs = Math.max(Math.round(t * 1000), lastTimestampMs + 1);
      lastTimestampMs = nowMs;

      const result = landmarker.detectForVideo(video, nowMs);
      const primaryPose = result.landmarks?.[0] ?? null;
      const evaluation = evaluatePoseTrackingQuality(primaryPose ?? undefined);

      recordedFrames.push({
        timeSec: t,
        landmarks: primaryPose,
        confidencePercent: evaluation.confidencePercent,
      });

      onFrameSkeleton?.(primaryPose, video.videoWidth, video.videoHeight);

      const framePercent = 12 + Math.round(((i + 1) / timestamps.length) * 88);
      onProgress?.({
        stage: 'analyzing',
        percent: Math.min(100, framePercent),
        currentFrame: i + 1,
        totalFrames: timestamps.length,
        message: `Analyzing frame ${i + 1} of ${timestamps.length} (${Math.min(100, framePercent)}%)…`,
      });
    }

    const analysis = analyzeRecordedPoseFrames(
      recordedFrames,
      'Uploaded video pose tracking'
    );

    return {
      analysis,
      durationSec: Number(duration.toFixed(1)),
      recordedFrames,
    };
  } finally {
    landmarker.close();
    video.removeAttribute('src');
    video.load();
  }
}

export function createSampleDemoAnalysis(): PoseClipAnalysis {
  return {
    sourceLabel: 'Sample demo clip',
    totalFrames: 120,
    clearFramesUsed: 120,
    ignoredLowConfidenceFrames: 0,
    landingFramesAnalyzed: 7,
    avgConfidencePercent: 99,
    hasLowerBodyData: true,
    jumpDetected: true,
    peakLandingTimeSec: 2.1,
    kneeBendDeg: 61,
    leftKneeBendDeg: 62,
    rightKneeBendDeg: 60,
    kneeBendCheck: {
      label: 'Knee bend',
      status: 'Soft bend (~61°)',
      explanation:
        'Across 7 clear landing frames, knees bent ~61° (L 62° / R 60°), showing clear flexion to absorb the landing.',
    },
    inwardKneeCheck: {
      label: 'Inward knee movement',
      status: 'Aligned',
      explanation:
        'Across 7 clear landing frames, knee width averaged 98% of ankle stance width — no inward knee drift observed.',
    },
    observationLabels: ['soft_knee_bend', 'knees_aligned'],
    summary:
      'Demo sample clip: analyzed 7 clear landing frames around 2.1s. Observed soft knee bend (~61°) and aligned knees with 99% confidence.',
  };
}
