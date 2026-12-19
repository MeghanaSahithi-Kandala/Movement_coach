import { useEffect, useRef, useState, useCallback, type ChangeEvent, type DragEvent } from 'react';
import {
  Camera,
  Video,
  VideoOff,
  Upload,
  Trash2,
  Pause,
  Film,
  SwitchCamera,
  Timer,
  Grid,
  CheckCircle2,
  AlertTriangle,
  Smartphone,
  Maximize2,
  Compass,
  Sun,
  Square,
  Circle,
  ChevronLeft,
  RefreshCw,
  Activity,
  ShieldCheck,
  RotateCcw,
  Play,
  Sparkles,
} from 'lucide-react';
import { DrawingUtils, NormalizedLandmark, PoseLandmarker } from '@mediapipe/tasks-vision';
import { MOVEMENTS, getMovementById } from '../data/movements';
import {
  CompactPoseFrame,
  ExerciseDetectionResult,
  ExerciseSelectionMode,
  MovementId,
  PoseClipAnalysis,
  PreviewSource,
  RecordedSession,
} from '../types/coaching';
import { downsamplePoseFramesForReplay } from '../utils/poseReplay';
import {
  ExerciseDetectionStabilizer,
  classifyExerciseWindow,
  extractExerciseFeatures,
  type ExerciseFeatureFrame,
} from '../utils/exerciseClassifier';
import { drawSampleMovementFrame } from '../utils/sampleMotionRenderer';
import { CameraStabilityMonitor } from '../utils/stabilityMonitor';
import {
  analyzeRecordedPoseFrames,
  analyzeUploadedVideoFile,
  createSampleDemoAnalysis,
  createVideoPoseLandmarker,
  drawPoseSkeleton,
  evaluatePoseTrackingQuality,
  PoseQualityEvaluation,
  RecordedPoseFrame,
  UPLOAD_ACCEPT_ATTRIBUTE,
  UploadedVideoAnalysisResult,
  validateUploadedVideoFile,
  VideoUploadProgress,
} from '../utils/poseLandmarker';
import { FramingGuideOverlay } from './FramingGuideOverlay';

interface CameraSetupViewProps {
  movementId: MovementId;
  source: PreviewSource;
  onChangeSource: (source: PreviewSource) => void;
  onChangeMovement: (id: MovementId) => void;
  onBack: () => void;
  onRecordingComplete: (session: RecordedSession) => void;
}

type CameraStatus = 'idle' | 'requesting' | 'ready' | 'stopped' | 'denied' | 'unavailable';
type ModelStatus = 'idle' | 'loading' | 'ready' | 'error';

interface CapturedClipPreview {
  source: PreviewSource;
  durationSec: number;
  videoUrl?: string;
  sampleStartOffsetSec?: number;
  poseAnalysis: PoseClipAnalysis;
  stabilityPercent: number;
  detectedExercise?: ExerciseDetectionResult;
  replayPoseFrames?: CompactPoseFrame[];
}

const CLIP_RECORD_DURATION_SEC = 5;

const INITIAL_POSE_QUALITY: PoseQualityEvaluation = {
  status: 'missing',
  confidencePercent: 0,
  message: 'Position yourself in front of the camera to begin tracking.',
};

function formatElapsed(sec: number): string {
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${String(mins).padStart(2, '0')}:${rem.toFixed(1).padStart(4, '0')}`;
}

export function CameraSetupView({
  movementId,
  source,
  onChangeSource,
  onChangeMovement,
  onBack,
  onRecordingComplete,
}: CameraSetupViewProps) {
  const movement = getMovementById(movementId);

  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [cameraStatus, setCameraStatus] = useState<CameraStatus>('idle');
  const [cameraError, setCameraError] = useState<string>('');
  const [modelStatus, setModelStatus] = useState<ModelStatus>('idle');
  const [modelError, setModelError] = useState<string>('');
  const [showGuides, setShowGuides] = useState<boolean>(true);
  const [showSkeleton, setShowSkeleton] = useState<boolean>(true);
  const [poseQuality, setPoseQuality] = useState<PoseQualityEvaluation>(INITIAL_POSE_QUALITY);
  const [showPoseRetryBanner, setShowPoseRetryBanner] = useState<boolean>(false);
  const [trackingGeneration, setTrackingGeneration] = useState<number>(0);
  const [selectionMode, setSelectionMode] = useState<ExerciseSelectionMode>('auto');
  const [liveDetection, setLiveDetection] = useState<ExerciseDetectionResult>({
    movementId: movement.id,
    exerciseName: movement.name,
    confidencePercent: 0,
    status: 'unclear',
    movementStatus: 'Waiting for clear movement…',
    message: 'Step into view and begin exercising to auto-detect, or choose manually.',
    framesEvaluated: 0,
  });
  const [countdownSetting, setCountdownSetting] = useState<0 | 3 | 5>(3);
  const [activeCountdown, setActiveCountdown] = useState<number | null>(null);
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [elapsedSec, setElapsedSec] = useState<number>(0);
  const [capturedClip, setCapturedClip] = useState<CapturedClipPreview | null>(null);
  const [isReplaying, setIsReplaying] = useState<boolean>(true);
  const [replayNonce, setReplayNonce] = useState<number>(0);

  // Uploaded recorded video state (strictly in-browser; never uploaded or saved)
  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [uploadedVideoUrl, setUploadedVideoUrl] = useState<string | null>(null);
  const [uploadedDurationSec, setUploadedDurationSec] = useState<number>(0);
  const [uploadCurrentSec, setUploadCurrentSec] = useState<number>(0);
  const [isUploadPlaying, setIsUploadPlaying] = useState<boolean>(false);
  const [isUploadReady, setIsUploadReady] = useState<boolean>(false);
  const [uploadError, setUploadError] = useState<string>('');
  const [isDraggingFile, setIsDraggingFile] = useState<boolean>(false);
  const [isAnalyzingUpload, setIsAnalyzingUpload] = useState<boolean>(false);
  const [uploadProgress, setUploadProgress] = useState<VideoUploadProgress | null>(null);
  const [uploadLowConfidenceResult, setUploadLowConfidenceResult] =
    useState<UploadedVideoAnalysisResult | null>(null);

  // Real camera steadiness tracking
  const [stabilityPercent, setStabilityPercent] = useState<number>(98);
  const [stabilityLabel, setStabilityLabel] = useState<'Steady' | 'Slight movement' | 'Unsteady'>('Steady');
  const [samplePhaseLabel, setSamplePhaseLabel] = useState<string>(movement.phases[0]?.label ?? 'Ready');
  const [sampleAngleReadout, setSampleAngleReadout] = useState<string>('');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const replayVideoRef = useRef<HTMLVideoElement | null>(null);
  const replayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const uploadFileInputRef = useRef<HTMLInputElement | null>(null);
  const uploadVideoRef = useRef<HTMLVideoElement | null>(null);
  const uploadOverlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const uploadAbortRef = useRef<AbortController | null>(null);
  const uploadedPoseFramesRef = useRef<RecordedPoseFrame[]>([]);
  const uploadedVideoUrlRef = useRef<string | null>(null);
  const poseCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const cameraRequestIdRef = useRef<number>(0);
  const poseLandmarkerRef = useRef<PoseLandmarker | null>(null);
  const modelLoadPromiseRef = useRef<Promise<PoseLandmarker> | null>(null);
  const stabilityMonitorRef = useRef<CameraStabilityMonitor | null>(null);
  const recordedStabilitySamplesRef = useRef<number[]>([]);
  const recordedPoseFramesRef = useRef<RecordedPoseFrame[]>([]);
  const exerciseStabilizerRef = useRef<ExerciseDetectionStabilizer>(
    new ExerciseDetectionStabilizer()
  );
  const isRecordingRef = useRef<boolean>(false);
  const recordingStartRef = useRef<number>(0);
  const sampleClockRef = useRef<number>(0);
  const sampleRecordStartOffsetRef = useRef<number>(0);
  const countdownTimerRef = useRef<number | null>(null);
  const autoStopTimerRef = useRef<number | null>(null);
  const capturedClipUrlRef = useRef<string | undefined>(undefined);
  const handedOffUrlRef = useRef<string | undefined>(undefined);

  const clearPoseCanvas = useCallback(() => {
    const canvas = poseCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  }, []);

  const stopStream = useCallback(() => {
    cameraRequestIdRef.current += 1;
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try {
        recorderRef.current.onstop = null;
        recorderRef.current.stop();
      } catch {
        // Ignore recorder stop errors during teardown
      }
      recorderRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    clearPoseCanvas();
  }, [clearPoseCanvas]);

  const clearTimers = useCallback(() => {
    if (countdownTimerRef.current) {
      window.clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
    if (autoStopTimerRef.current) {
      window.clearTimeout(autoStopTimerRef.current);
      autoStopTimerRef.current = null;
    }
  }, []);

  const stopCamera = useCallback(() => {
    clearTimers();
    isRecordingRef.current = false;
    setIsRecording(false);
    setActiveCountdown(null);
    setElapsedSec(0);
    stopStream();
    setCameraStatus('stopped');
    setShowPoseRetryBanner(false);
    setPoseQuality(INITIAL_POSE_QUALITY);
  }, [clearTimers, stopStream]);

  const startCamera = useCallback(async () => {
    stopStream();

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraStatus('unavailable');
      setCameraError('Camera access is not supported in this browser environment.');
      return;
    }

    const requestId = ++cameraRequestIdRef.current;
    setCameraStatus('requesting');
    setCameraError('');
    setShowPoseRetryBanner(false);
    setPoseQuality(INITIAL_POSE_QUALITY);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: facingMode },
          width: { ideal: 1080 },
          height: { ideal: 1440 },
        },
        audio: false,
      });

      if (cameraRequestIdRef.current !== requestId) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      stabilityMonitorRef.current?.reset();
      setCameraStatus('ready');
    } catch (err) {
      if (cameraRequestIdRef.current !== requestId) {
        return;
      }
      const name = err instanceof Error ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setCameraStatus('denied');
        setCameraError('Camera permission was declined. Allow camera access or switch to Sample Video below.');
      } else {
        setCameraStatus('unavailable');
        setCameraError('No active camera was detected. You can preview movement patterns using Sample Video.');
      }
    }
  }, [facingMode, stopStream]);

  const loadPoseModel = useCallback(async () => {
    if (poseLandmarkerRef.current) {
      setModelStatus('ready');
      setModelError('');
      return;
    }

    setModelStatus('loading');
    setModelError('');

    try {
      if (!modelLoadPromiseRef.current) {
        modelLoadPromiseRef.current = createVideoPoseLandmarker();
      }
      const landmarker = await modelLoadPromiseRef.current;
      poseLandmarkerRef.current = landmarker;
      setModelStatus('ready');
    } catch (err) {
      modelLoadPromiseRef.current = null;
      setModelStatus('error');
      setModelError(
        err instanceof Error
          ? `Failed to load Pose Landmarker model: ${err.message}`
          : 'Failed to load the MediaPipe Pose Landmarker model. Check your connection and retry.'
      );
    }
  }, []);

  // Close PoseLandmarker and revoke any un-analyzed ephemeral clip URL on unmount
  useEffect(() => {
    return () => {
      clearTimers();
      if (poseLandmarkerRef.current) {
        poseLandmarkerRef.current.close();
        poseLandmarkerRef.current = null;
      }
      modelLoadPromiseRef.current = null;
      uploadAbortRef.current?.abort();
      if (
        capturedClipUrlRef.current &&
        capturedClipUrlRef.current !== handedOffUrlRef.current
      ) {
        URL.revokeObjectURL(capturedClipUrlRef.current);
      }
      if (
        uploadedVideoUrlRef.current &&
        uploadedVideoUrlRef.current !== handedOffUrlRef.current
      ) {
        URL.revokeObjectURL(uploadedVideoUrlRef.current);
      }
    };
  }, [clearTimers]);

  // Keep capturedClipUrlRef and uploadedVideoUrlRef synced
  useEffect(() => {
    capturedClipUrlRef.current = capturedClip?.videoUrl;
  }, [capturedClip]);

  useEffect(() => {
    uploadedVideoUrlRef.current = uploadedVideoUrl;
  }, [uploadedVideoUrl]);

  // Manage live camera lifecycle and model initialization when source === 'camera' and not previewing a captured clip
  useEffect(() => {
    if (capturedClip !== null) {
      stopStream();
      return;
    }

    if (source === 'camera') {
      startCamera();
      loadPoseModel();
    } else {
      stopStream();
      setCameraStatus('idle');
      setShowPoseRetryBanner(false);
      setStabilityPercent(99);
      setStabilityLabel('Steady');
    }

    return () => {
      stopStream();
    };
  }, [source, capturedClip, startCamera, loadPoseModel, stopStream]);

  // Real-time single-person MediaPipe Pose Landmarker tracking loop (in-browser only)
  useEffect(() => {
    if (
      capturedClip !== null ||
      source !== 'camera' ||
      cameraStatus !== 'ready' ||
      modelStatus !== 'ready'
    ) {
      return;
    }

    const landmarker = poseLandmarkerRef.current;
    if (!landmarker) return;

    let rafId = 0;
    let lastVideoTime = -1;
    let lastTimestampMs = -1;
    let lastUiUpdateMs = 0;
    let consecutiveIssueFrames = 0;

    const detectFrame = () => {
      const video = videoRef.current;
      const canvas = poseCanvasRef.current;

      if (video && canvas && video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
        if (video.currentTime !== lastVideoTime) {
          lastVideoTime = video.currentTime;

          if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
          }

          const ctx = canvas.getContext('2d');
          if (ctx) {
            const nowMs = Math.max(performance.now(), lastTimestampMs + 1);
            lastTimestampMs = nowMs;

            const result = landmarker.detectForVideo(video, nowMs);
            const primaryPose = result.landmarks?.[0];

            ctx.clearRect(0, 0, canvas.width, canvas.height);

            if (primaryPose && showSkeleton) {
              const drawingUtils = new DrawingUtils(ctx);
              drawPoseSkeleton(drawingUtils, primaryPose);
            }

            const evaluation = evaluatePoseTrackingQuality(primaryPose);
            const liveTimeSec = isRecordingRef.current
              ? Math.max(0, (performance.now() - recordingStartRef.current) / 1000)
              : performance.now() / 1000;
            const latestDetection = exerciseStabilizerRef.current.pushFrame(
              primaryPose ?? null,
              liveTimeSec,
              evaluation.confidencePercent
            );
            if (isRecordingRef.current) {
              recordedPoseFramesRef.current.push({
                timeSec: liveTimeSec,
                landmarks: primaryPose ?? null,
                confidencePercent: evaluation.confidencePercent,
              });
            }

            if (evaluation.status === 'ok') {
              consecutiveIssueFrames = 0;
            } else {
              consecutiveIssueFrames += 1;
            }

            if (nowMs - lastUiUpdateMs > 150) {
              lastUiUpdateMs = nowMs;
              setPoseQuality(evaluation);
              setShowPoseRetryBanner(consecutiveIssueFrames >= 8);
              if (selectionMode === 'auto') {
                setLiveDetection(latestDetection);
              }
            }
          }
        }
      }

      rafId = requestAnimationFrame(detectFrame);
    };

    rafId = requestAnimationFrame(detectFrame);

    return () => {
      cancelAnimationFrame(rafId);
      clearPoseCanvas();
    };
  }, [source, capturedClip, cameraStatus, modelStatus, showSkeleton, trackingGeneration, selectionMode, clearPoseCanvas]);

  // Periodic camera stability sampling when live preview is active
  useEffect(() => {
    if (source !== 'camera' || cameraStatus !== 'ready') return;

    if (!stabilityMonitorRef.current) {
      stabilityMonitorRef.current = new CameraStabilityMonitor();
    }

    const interval = window.setInterval(() => {
      if (!videoRef.current || !stabilityMonitorRef.current) return;
      const reading = stabilityMonitorRef.current.sampleVideo(videoRef.current);
      setStabilityPercent(reading.stabilityPercent);
      setStabilityLabel(reading.label);
      if (isRecording) {
        recordedStabilitySamplesRef.current.push(reading.stabilityPercent);
      }
    }, 260);

    return () => window.clearInterval(interval);
  }, [source, cameraStatus, isRecording]);

  // 60fps biomechanical sample video preview animation
  useEffect(() => {
    if (source !== 'sample' || capturedClip !== null) return;

    let rafId = 0;
    let lastTs = performance.now();
    let lastHudUpdate = 0;

    const render = (now: number) => {
      const dt = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;
      sampleClockRef.current += dt;

      const canvas = canvasRef.current;
      if (canvas) {
        const rect = canvas.getBoundingClientRect();
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const targetW = Math.max(320, Math.round(rect.width * dpr));
        const targetH = Math.max(400, Math.round(rect.height * dpr));
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const info = drawSampleMovementFrame(
            ctx,
            canvas.width,
            canvas.height,
            movementId,
            sampleClockRef.current,
            {
              showGuides,
              showKinematics: true,
            }
          );
          if (now - lastHudUpdate > 120) {
            lastHudUpdate = now;
            setSamplePhaseLabel(info.phaseLabel);
            setSampleAngleReadout(`${info.keyAngleLabel} ${info.keyAngleDeg}°`);
          }
        }
      }

      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [source, capturedClip, movementId, showGuides]);

  // Playback loop for captured sample clip preview (plays once, restarts on Replay)
  useEffect(() => {
    if (!capturedClip || capturedClip.source !== 'sample') return;

    let rafId = 0;
    let localTime = 0;
    let lastTs = performance.now();
    const totalDur = Math.max(1.2, capturedClip.durationSec);
    const offset = capturedClip.sampleStartOffsetSec ?? 0;

    setIsReplaying(true);

    const drawReplayFrame = (now: number) => {
      const dt = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;
      localTime = Math.min(totalDur, localTime + dt);

      const canvas = replayCanvasRef.current;
      if (canvas) {
        const rect = canvas.getBoundingClientRect();
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const targetW = Math.max(320, Math.round(rect.width * dpr));
        const targetH = Math.max(400, Math.round(rect.height * dpr));
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }
        const ctx = canvas.getContext('2d');
        if (ctx) {
          drawSampleMovementFrame(ctx, canvas.width, canvas.height, movementId, offset + localTime, {
            showGuides,
            showKinematics: true,
          });
        }
      }

      if (localTime < totalDur) {
        rafId = requestAnimationFrame(drawReplayFrame);
      } else {
        setIsReplaying(false);
      }
    };

    rafId = requestAnimationFrame(drawReplayFrame);
    return () => cancelAnimationFrame(rafId);
  }, [capturedClip, replayNonce, movementId, showGuides]);

  // Elapsed recording timer
  useEffect(() => {
    if (!isRecording) return;
    const timer = window.setInterval(() => {
      const elapsed = (performance.now() - recordingStartRef.current) / 1000;
      setElapsedSec(elapsed);
    }, 100);
    return () => window.clearInterval(timer);
  }, [isRecording]);

  // Clean up countdown interval on unmount
  useEffect(() => {
    return () => {
      if (countdownTimerRef.current) {
        window.clearInterval(countdownTimerRef.current);
      }
    };
  }, []);

  const buildInitialCueStatuses = useCallback(() => {
    const map: Record<string, 'unchecked'> = {};
    movement.checkpoints.forEach((cp) => {
      map[cp.id] = 'unchecked';
    });
    return map;
  }, [movement]);

  const buildSessionFromCapturedClip = useCallback(
    (clip: CapturedClipPreview): RecordedSession => {
      const avgStability = clip.stabilityPercent;
      const label: 'Steady' | 'Slight movement' | 'Unsteady' =
        avgStability >= 86
          ? 'Steady'
          : avgStability >= 70
          ? 'Slight movement'
          : 'Unsteady';

      // Always prefer the actual MediaPipe-detected movement when in Auto-detect mode
      // (even when unclear -> 'general'), instead of falling back to the default movementId.
      const effectiveMovementId: MovementId =
        clip.source === 'sample'
          ? movementId
          : selectionMode === 'auto' && clip.detectedExercise
          ? clip.detectedExercise.movementId
          : movementId;
      const effectiveMovement = getMovementById(effectiveMovementId);
      const effectiveCueStatuses: Record<string, 'unchecked'> = {};
      effectiveMovement.checkpoints.forEach((cp) => {
        effectiveCueStatuses[cp.id] = 'unchecked';
      });

      return {
        id: `clip_${Date.now()}`,
        movementId: effectiveMovementId,
        exerciseName:
          selectionMode === 'auto' && clip.detectedExercise
            ? clip.detectedExercise.exerciseName
            : effectiveMovement.name,
        source: clip.source,
        selectionMode,
        detectedExercise: clip.detectedExercise,
        repetitions: clip.detectedExercise?.estimatedReps,
        completionStatus: 'completed',
        createdAt: new Date().toISOString(),
        durationSec: Math.max(1.2, Number(clip.durationSec.toFixed(1))),
        stabilityPercent: avgStability,
        cameraSteadinessLabel: label,
        videoUrl: clip.videoUrl,
        sampleStartOffsetSec: clip.sampleStartOffsetSec,
        poseAnalysis: clip.poseAnalysis,
        replayPoseFrames: clip.replayPoseFrames,
        cueStatuses: effectiveCueStatuses,
        notes: '',
      };
    },
    [movementId, selectionMode]
  );

  const finalizeCapturedClip = useCallback(
    (durationSec: number, videoUrl?: string, sampleOffset?: number) => {
      clearTimers();
      isRecordingRef.current = false;
      setIsRecording(false);
      setElapsedSec(0);

      const samples = recordedStabilitySamplesRef.current;
      const avgStability =
        samples.length > 0
          ? Math.round(samples.reduce((a, b) => a + b, 0) / samples.length)
          : source === 'sample'
          ? 99
          : stabilityPercent;

      const poseAnalysis =
        source === 'sample'
          ? createSampleDemoAnalysis()
          : analyzeRecordedPoseFrames(recordedPoseFramesRef.current);

      let detectedExercise: ExerciseDetectionResult | undefined;
      let replayPoseFrames: CompactPoseFrame[] | undefined;
      if (source !== 'sample') {
        replayPoseFrames = downsamplePoseFramesForReplay(recordedPoseFramesRef.current);
        const features = recordedPoseFramesRef.current
          .map((f) => extractExerciseFeatures(f.landmarks, f.timeSec, f.confidencePercent))
          .filter((item): item is ExerciseFeatureFrame => item !== null);
        if (features.length > 0) {
          // Always preserve the actual movement classified by MediaPipe (never overwrite with default)
          detectedExercise = classifyExerciseWindow(features);
        }
      }

      setCapturedClip({
        source,
        durationSec: Math.max(1.2, Number(durationSec.toFixed(1))),
        videoUrl,
        sampleStartOffsetSec: sampleOffset,
        poseAnalysis,
        stabilityPercent: avgStability,
        detectedExercise,
        replayPoseFrames,
      });
      setIsReplaying(true);
      setReplayNonce((n) => n + 1);
    },
    [clearTimers, source, stabilityPercent]
  );

  const stopRecording = useCallback(() => {
    if (!isRecordingRef.current) return;
    clearTimers();
    isRecordingRef.current = false;

    if (source === 'sample') {
      const duration = Math.min(
        CLIP_RECORD_DURATION_SEC,
        Math.max(movement.cycleDurationSec, (performance.now() - recordingStartRef.current) / 1000)
      );
      finalizeCapturedClip(duration, undefined, sampleRecordStartOffsetRef.current);
      return;
    }

    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    } else {
      const duration = (performance.now() - recordingStartRef.current) / 1000;
      finalizeCapturedClip(duration);
    }
  }, [clearTimers, source, movement.cycleDurationSec, finalizeCapturedClip]);

  const beginCaptureNow = useCallback(() => {
    clearTimers();
    recordedStabilitySamplesRef.current = [];
    recordedPoseFramesRef.current = [];
    recordingStartRef.current = performance.now();
    setElapsedSec(0);
    isRecordingRef.current = true;
    setIsRecording(true);

    autoStopTimerRef.current = window.setTimeout(() => {
      stopRecording();
    }, CLIP_RECORD_DURATION_SEC * 1000);

    if (source === 'sample') {
      sampleRecordStartOffsetRef.current = sampleClockRef.current;
      return;
    }

    if (streamRef.current && typeof MediaRecorder !== 'undefined') {
      chunksRef.current = [];
      const preferredTypes = [
        'video/webm;codecs=vp9',
        'video/webm;codecs=vp8',
        'video/webm',
        'video/mp4',
      ];
      const mimeType = preferredTypes.find((t) => MediaRecorder.isTypeSupported(t));

      try {
        const recorder = mimeType
          ? new MediaRecorder(streamRef.current, { mimeType })
          : new MediaRecorder(streamRef.current);

        recorder.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) {
            chunksRef.current.push(e.data);
          }
        };

        recorder.onstop = () => {
          const duration = (performance.now() - recordingStartRef.current) / 1000;
          const blob = new Blob(chunksRef.current, {
            type: recorder.mimeType || 'video/webm',
          });
          const url = URL.createObjectURL(blob);
          finalizeCapturedClip(duration, url);
        };

        recorderRef.current = recorder;
        recorder.start(250);
      } catch {
        recorderRef.current = null;
      }
    }
  }, [clearTimers, source, stopRecording, finalizeCapturedClip]);

  const handleRetryPoseTracking = useCallback(() => {
    setShowPoseRetryBanner(false);
    setPoseQuality(INITIAL_POSE_QUALITY);
    if (cameraStatus === 'stopped' || cameraStatus === 'denied' || cameraStatus === 'unavailable') {
      startCamera();
    }
    if (modelStatus === 'error' || modelStatus === 'idle') {
      loadPoseModel();
    }
    setTrackingGeneration((prev) => prev + 1);
  }, [cameraStatus, modelStatus, startCamera, loadPoseModel]);

  const handleRecordButtonClick = () => {
    if (isRecording) {
      stopRecording();
      return;
    }

    // Cancel countdown if user taps again during countdown
    if (activeCountdown !== null) {
      clearTimers();
      setActiveCountdown(null);
      return;
    }

    if (source === 'camera' && cameraStatus !== 'ready') {
      startCamera();
      return;
    }

    if (countdownSetting === 0) {
      beginCaptureNow();
      return;
    }

    let remaining = countdownSetting;
    setActiveCountdown(remaining);
    countdownTimerRef.current = window.setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        if (countdownTimerRef.current) {
          window.clearInterval(countdownTimerRef.current);
          countdownTimerRef.current = null;
        }
        setActiveCountdown(null);
        beginCaptureNow();
      } else {
        setActiveCountdown(remaining);
      }
    }, 1000);
  };

  const handleReplayClip = () => {
    if (!capturedClip) return;
    if (capturedClip.source === 'camera' && replayVideoRef.current) {
      replayVideoRef.current.currentTime = 0;
      replayVideoRef.current.play().catch(() => {});
    }
    setIsReplaying(true);
    setReplayNonce((n) => n + 1);
  };

  const handleAnalyzeClip = () => {
    if (!capturedClip) return;
    if (capturedClip.videoUrl) {
      handedOffUrlRef.current = capturedClip.videoUrl;
    }
    const session = buildSessionFromCapturedClip(capturedClip);
    onRecordingComplete(session);
  };

  const handleDiscardCapturedClip = () => {
    if (capturedClip?.videoUrl && capturedClip.videoUrl !== handedOffUrlRef.current) {
      URL.revokeObjectURL(capturedClip.videoUrl);
    }
    setCapturedClip(null);
    setIsReplaying(false);
  };

  const cycleCountdown = () => {
    if (isRecording || activeCountdown !== null) return;
    setCountdownSetting((prev) => (prev === 0 ? 3 : prev === 3 ? 5 : 0));
  };

  const clearUploadOverlay = useCallback(() => {
    const canvas = uploadOverlayCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  }, []);

  const drawUploadFrameSkeleton = useCallback(
    (landmarks: NormalizedLandmark[] | null, videoWidth: number, videoHeight: number) => {
      const canvas = uploadOverlayCanvasRef.current;
      if (!canvas || videoWidth <= 0 || videoHeight <= 0) return;

      if (canvas.width !== videoWidth || canvas.height !== videoHeight) {
        canvas.width = videoWidth;
        canvas.height = videoHeight;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      if (landmarks && showSkeleton) {
        const drawingUtils = new DrawingUtils(ctx);
        drawPoseSkeleton(drawingUtils, landmarks);
      }
    },
    [showSkeleton]
  );

  const handleRemoveUploadedVideo = useCallback(() => {
    uploadAbortRef.current?.abort();
    uploadAbortRef.current = null;
    setIsAnalyzingUpload(false);
    setUploadProgress(null);
    setUploadLowConfidenceResult(null);
    uploadedPoseFramesRef.current = [];
    clearUploadOverlay();

    if (uploadedVideoUrlRef.current && uploadedVideoUrlRef.current !== handedOffUrlRef.current) {
      URL.revokeObjectURL(uploadedVideoUrlRef.current);
    }
    if (uploadFileInputRef.current) {
      uploadFileInputRef.current.value = '';
    }
    setUploadedFile(null);
    setUploadedVideoUrl(null);
    setUploadedDurationSec(0);
    setUploadCurrentSec(0);
    setIsUploadPlaying(false);
    setIsUploadReady(false);
    setUploadError('');
  }, [clearUploadOverlay]);

  const handleSelectedVideoFile = useCallback(
    (file: File | null | undefined) => {
      if (!file) return;

      uploadAbortRef.current?.abort();
      uploadAbortRef.current = null;
      setIsAnalyzingUpload(false);
      setUploadProgress(null);
      setUploadLowConfidenceResult(null);
      uploadedPoseFramesRef.current = [];
      clearUploadOverlay();

      const validationError = validateUploadedVideoFile(file);
      if (validationError) {
        if (uploadedVideoUrlRef.current && uploadedVideoUrlRef.current !== handedOffUrlRef.current) {
          URL.revokeObjectURL(uploadedVideoUrlRef.current);
        }
        setUploadedFile(null);
        setUploadedVideoUrl(null);
        setUploadedDurationSec(0);
        setUploadCurrentSec(0);
        setIsUploadPlaying(false);
        setIsUploadReady(false);
        setUploadError(validationError);
        return;
      }

      if (uploadedVideoUrlRef.current && uploadedVideoUrlRef.current !== handedOffUrlRef.current) {
        URL.revokeObjectURL(uploadedVideoUrlRef.current);
      }

      const objectUrl = URL.createObjectURL(file);
      setUploadedFile(file);
      setUploadedVideoUrl(objectUrl);
      setUploadedDurationSec(0);
      setUploadCurrentSec(0);
      setIsUploadPlaying(false);
      setIsUploadReady(false);
      setUploadError('');
    },
    [clearUploadOverlay]
  );

  const handleUploadFileInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    handleSelectedVideoFile(file);
    e.target.value = '';
  };

  const handleUploadDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingFile(false);
    if (isAnalyzingUpload) return;
    const file = e.dataTransfer.files?.[0];
    handleSelectedVideoFile(file);
  };

  const handleToggleUploadPlayback = () => {
    const video = uploadVideoRef.current;
    if (!video || !isUploadReady) return;
    if (video.paused || video.ended) {
      if (video.ended) {
        video.currentTime = 0;
      }
      video.play().catch(() => {});
    } else {
      video.pause();
    }
  };

  const handleReplayUploadedVideo = () => {
    const video = uploadVideoRef.current;
    if (!video || !isUploadReady) return;
    video.currentTime = 0;
    setUploadCurrentSec(0);
    video.play().catch(() => {});
  };

  const syncUploadedSkeletonAtTime = useCallback(
    (timeSec: number) => {
      const video = uploadVideoRef.current;
      const frames = uploadedPoseFramesRef.current;
      if (!video || frames.length === 0) return;

      if (!showSkeleton) {
        clearUploadOverlay();
        return;
      }

      let nearest: RecordedPoseFrame | null = null;
      let bestDiff = Infinity;
      for (const frame of frames) {
        const diff = Math.abs(frame.timeSec - timeSec);
        if (diff < bestDiff) {
          bestDiff = diff;
          nearest = frame;
        }
      }

      if (nearest && bestDiff <= 0.25) {
        drawUploadFrameSkeleton(nearest.landmarks, video.videoWidth, video.videoHeight);
      } else {
        clearUploadOverlay();
      }
    },
    [showSkeleton, clearUploadOverlay, drawUploadFrameSkeleton]
  );

  const openUploadedSessionInReview = useCallback(
    (result: UploadedVideoAnalysisResult) => {
      if (!uploadedVideoUrl) return;
      handedOffUrlRef.current = uploadedVideoUrl;

      const features = result.recordedFrames
        .map((f) => extractExerciseFeatures(f.landmarks, f.timeSec, f.confidencePercent))
        .filter((item): item is ExerciseFeatureFrame => item !== null);
      const classified =
        features.length > 0 ? classifyExerciseWindow(features) : undefined;
      // Always store the actual MediaPipe-detected movement when in Auto-detect mode
      // (including 'general' when unclear) instead of the default movementId.
      const effectiveMovementId: MovementId =
        selectionMode === 'auto' && classified
          ? classified.movementId
          : movementId;
      const effectiveMovement = getMovementById(effectiveMovementId);
      const effectiveCueStatuses: Record<string, 'unchecked'> = {};
      effectiveMovement.checkpoints.forEach((cp) => {
        effectiveCueStatuses[cp.id] = 'unchecked';
      });

      // Preserve the raw MediaPipe classification without overwriting it with the default/manual selection
      const detectedExercise: ExerciseDetectionResult | undefined = classified;

      const session: RecordedSession = {
        id: `clip_${Date.now()}`,
        movementId: effectiveMovementId,
        exerciseName:
          selectionMode === 'auto' && classified
            ? classified.exerciseName
            : effectiveMovement.name,
        source: 'upload',
        selectionMode,
        detectedExercise,
        repetitions: detectedExercise?.estimatedReps,
        completionStatus: 'completed',
        createdAt: new Date().toISOString(),
        durationSec: Math.max(1.2, result.durationSec),
        stabilityPercent: result.analysis.avgConfidencePercent || 95,
        cameraSteadinessLabel: 'Steady',
        videoUrl: uploadedVideoUrl,
        poseAnalysis: result.analysis,
        replayPoseFrames: downsamplePoseFramesForReplay(result.recordedFrames),
        cueStatuses: effectiveCueStatuses,
        notes: '',
      };

      onRecordingComplete(session);
    },
    [uploadedVideoUrl, movementId, selectionMode, onRecordingComplete]
  );

  const handleAnalyzeUploadedVideo = async () => {
    if (!uploadedVideoUrl || isAnalyzingUpload || !isUploadReady) return;

    if (uploadVideoRef.current && !uploadVideoRef.current.paused) {
      uploadVideoRef.current.pause();
    }

    uploadAbortRef.current?.abort();
    const controller = new AbortController();
    uploadAbortRef.current = controller;

    setUploadError('');
    setUploadLowConfidenceResult(null);
    setIsAnalyzingUpload(true);
    setUploadProgress({
      stage: 'loading_model',
      percent: 5,
      currentFrame: 0,
      totalFrames: 0,
      message: 'Loading MediaPipe Pose Landmarker model…',
    });

    try {
      const result = await analyzeUploadedVideoFile({
        videoUrl: uploadedVideoUrl,
        signal: controller.signal,
        onProgress: (prog) => setUploadProgress(prog),
        onFrameSkeleton: (landmarks, vw, vh) => {
          drawUploadFrameSkeleton(landmarks, vw, vh);
        },
      });

      uploadedPoseFramesRef.current = result.recordedFrames;
      setIsAnalyzingUpload(false);
      setUploadProgress(null);

      if (!result.analysis.hasLowerBodyData) {
        setUploadLowConfidenceResult(result);
        return;
      }

      openUploadedSessionInReview(result);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      setIsAnalyzingUpload(false);
      setUploadProgress(null);
      clearUploadOverlay();
      setUploadError(
        err instanceof Error
          ? err.message
          : 'Could not read or analyze this video. Please choose another MP4 or MOV file.'
      );
    }
  };

  const handleCancelUploadAnalysis = () => {
    uploadAbortRef.current?.abort();
    uploadAbortRef.current = null;
    setIsAnalyzingUpload(false);
    setUploadProgress(null);
    clearUploadOverlay();
  };

  const handleSwitchSource = (next: PreviewSource) => {
    if (isRecording || activeCountdown !== null || isAnalyzingUpload) return;
    if (capturedClip) {
      handleDiscardCapturedClip();
    }
    onChangeSource(next);
  };

  const handleLoadSampleClip = () => {
    if (isRecording || activeCountdown !== null) return;
    if (source !== 'sample') {
      onChangeSource('sample');
    }
    setCapturedClip({
      source: 'sample',
      durationSec: Number((movement.cycleDurationSec * 1.5).toFixed(1)),
      sampleStartOffsetSec: 0,
      poseAnalysis: createSampleDemoAnalysis(),
      stabilityPercent: 99,
    });
    setIsReplaying(true);
    setReplayNonce((n) => n + 1);
  };

  const isCameraBlocked =
    capturedClip === null &&
    source === 'camera' &&
    (cameraStatus === 'denied' || cameraStatus === 'unavailable');
  const isCameraStopped =
    capturedClip === null && source === 'camera' && cameraStatus === 'stopped';
  const showCameraOverlay =
    capturedClip === null && source !== 'upload' && !isCameraBlocked && !isCameraStopped;

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-4 sm:pt-7 pb-10">
      <input
        ref={uploadFileInputRef}
        type="file"
        accept={UPLOAD_ACCEPT_ATTRIBUTE}
        onChange={handleUploadFileInputChange}
        className="hidden"
        aria-label="Select a recorded movement video"
      />

      {/* Compact studio header row */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4 sm:mb-6">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onBack}
            disabled={isRecording || isAnalyzingUpload}
            className="min-h-[44px] min-w-[44px] -ml-2 rounded-xl inline-flex items-center justify-center text-[#525E6C] hover:text-[#11161C] hover:bg-white transition-colors disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#11161C]"
            aria-label="Back to movement selection"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <h1 className="font-display text-xl sm:text-2xl font-semibold text-[#11161C] tracking-tight truncate">
              {movement.name} setup
            </h1>
            <p className="text-xs text-[#525E6C] truncate">
              {movement.recommendedAngle} · {movement.framingDistance}
            </p>
          </div>
        </div>

        {/* Source Segmented Control: Use Live Camera, Upload Video, or Sample Demo */}
        <div
          className="inline-flex flex-wrap items-center p-1 rounded-xl bg-[#EAECEF] border border-[#DFE3E8] max-w-full"
          role="group"
          aria-label="Input source"
        >
          <button
            type="button"
            onClick={() => handleSwitchSource('camera')}
            disabled={isRecording || isAnalyzingUpload}
            className={`min-h-[40px] px-3 py-2 rounded-lg text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 ${
              source === 'camera'
                ? 'bg-white text-[#11161C] shadow-xs'
                : 'text-[#525E6C] hover:text-[#11161C]'
            }`}
          >
            <Camera className="w-4 h-4" aria-hidden="true" />
            <span>Use live camera</span>
          </button>
          <button
            type="button"
            onClick={() => handleSwitchSource('upload')}
            disabled={isRecording || isAnalyzingUpload}
            className={`min-h-[40px] px-3 py-2 rounded-lg text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 ${
              source === 'upload'
                ? 'bg-white text-[#11161C] shadow-xs'
                : 'text-[#525E6C] hover:text-[#11161C]'
            }`}
          >
            <Upload className="w-4 h-4" aria-hidden="true" />
            <span>Upload a recorded video</span>
          </button>
          <button
            type="button"
            onClick={() => handleSwitchSource('sample')}
            disabled={isRecording || isAnalyzingUpload}
            className={`min-h-[40px] px-3 py-2 rounded-lg text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 ${
              source === 'sample'
                ? 'bg-white text-[#11161C] shadow-xs'
                : 'text-[#525E6C] hover:text-[#11161C]'
            }`}
          >
            <Film className="w-4 h-4" aria-hidden="true" />
            <span>Sample</span>
          </button>
        </div>
      </div>

      {/* Main 2-column Studio Workspace (Stacks cleanly on mobile with Viewfinder first!) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-7 items-start">
        {/* LEFT / PRIMARY: Live Preview & Capture Viewfinder */}
        <div className="lg:col-span-7">
          <div className="rounded-3xl overflow-hidden bg-[#0E1114] border border-[#1E242B] shadow-sm">
            {/* Viewfinder Canvas */}
            <div className="relative aspect-[3/4] sm:aspect-[4/4.6] max-h-[68vh] w-full bg-[#0E1114] overflow-hidden">
              {capturedClip !== null ? (
                <>
                  {capturedClip.source === 'camera' && capturedClip.videoUrl ? (
                    <video
                      ref={replayVideoRef}
                      src={capturedClip.videoUrl}
                      autoPlay
                      playsInline
                      muted
                      onEnded={() => setIsReplaying(false)}
                      onPlay={() => setIsReplaying(true)}
                      className={`w-full h-full object-cover ${
                        facingMode === 'user' ? 'scale-x-[-1]' : ''
                      }`}
                    />
                  ) : (
                    <canvas
                      ref={replayCanvasRef}
                      className="w-full h-full block"
                      aria-label={`Captured ${movement.name} clip preview`}
                    />
                  )}

                  <div className="absolute top-0 inset-x-0 px-4 pt-3.5 pb-8 bg-gradient-to-b from-black/80 via-black/40 to-transparent flex items-center justify-between gap-2 text-white pointer-events-none">
                    <div className="flex items-center gap-2 text-xs font-medium min-w-0">
                      <CheckCircle2 className="w-4 h-4 text-[#4ADE80] shrink-0" aria-hidden="true" />
                      <span className="truncate">
                        {capturedClip.source === 'sample'
                          ? `Sample ${movement.shortName} clip`
                          : `Captured ${movement.shortName} clip`}
                      </span>
                    </div>
                    <span className="font-mono text-xs text-white/85 tabular-nums shrink-0">
                      {capturedClip.durationSec.toFixed(1)}s · {isReplaying ? 'Playing' : 'Ready'}
                    </span>
                  </div>

                  <div className="absolute inset-x-4 bottom-4 rounded-2xl bg-[#13171C]/90 border border-white/15 p-3.5 text-white backdrop-blur-sm">
                    <p className="text-xs text-white/85 leading-relaxed">
                      {capturedClip.poseAnalysis.summary}
                    </p>
                  </div>
                </>
              ) : source === 'camera' ? (
                <>
                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    className={`w-full h-full object-cover ${
                      facingMode === 'user' ? 'scale-x-[-1]' : ''
                    } ${cameraStatus === 'ready' ? 'opacity-100' : 'opacity-0'}`}
                  />

                  <canvas
                    ref={poseCanvasRef}
                    aria-label="Detected pose skeleton overlay"
                    className={`absolute inset-0 w-full h-full object-cover pointer-events-none ${
                      facingMode === 'user' ? 'scale-x-[-1]' : ''
                    } ${cameraStatus === 'ready' ? 'opacity-100' : 'opacity-0'}`}
                  />

                  {cameraStatus === 'requesting' && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center text-white">
                      <RefreshCw className="w-7 h-7 animate-spin text-white/70 mb-3" aria-hidden="true" />
                      <p className="font-display text-base font-medium">Requesting camera permission…</p>
                      <p className="mt-1 text-xs text-white/70 max-w-xs">
                        Allow camera access in your browser prompt to start live pose tracking.
                      </p>
                      {modelStatus === 'loading' && (
                        <p className="mt-3 text-xs text-[#4ADE80] font-medium">
                          Loading MediaPipe Pose Landmarker model…
                        </p>
                      )}
                    </div>
                  )}

                  {cameraStatus === 'ready' && modelStatus === 'loading' && (
                    <div
                      role="status"
                      aria-live="polite"
                      className="absolute inset-0 bg-black/55 backdrop-blur-[2px] flex flex-col items-center justify-center p-6 text-center text-white"
                    >
                      <RefreshCw className="w-7 h-7 animate-spin text-[#4ADE80] mb-3" aria-hidden="true" />
                      <p className="font-display text-base font-semibold">
                        Loading Pose Landmarker model…
                      </p>
                      <p className="mt-1.5 text-xs text-white/75 max-w-xs leading-relaxed">
                        Preparing single-person skeleton tracking in your browser. Video stays local and is never uploaded or saved.
                      </p>
                    </div>
                  )}

                  {cameraStatus === 'ready' && modelStatus === 'error' && (
                    <div
                      role="alert"
                      className="absolute inset-x-4 bottom-4 rounded-2xl bg-[#13171C]/95 border border-red-400/30 p-4 text-white shadow-lg"
                    >
                      <div className="flex items-start gap-3">
                        <AlertTriangle className="w-5 h-5 text-[#F87171] shrink-0 mt-0.5" aria-hidden="true" />
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-semibold">Pose model could not load</p>
                          <p className="mt-1 text-xs text-white/75 leading-relaxed">
                            {modelError}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={loadPoseModel}
                          className="min-h-[38px] px-3 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors shrink-0"
                        >
                          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Retry</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {cameraStatus === 'ready' && modelStatus === 'ready' && showPoseRetryBanner && (
                    <div
                      role="status"
                      aria-live="polite"
                      className="absolute inset-x-4 bottom-4 z-10 rounded-2xl bg-[#13171C]/92 border border-[#FBBF24]/45 p-3.5 sm:p-4 text-white shadow-lg backdrop-blur-sm"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <AlertTriangle className="w-5 h-5 text-[#FBBF24] shrink-0 mt-0.5" aria-hidden="true" />
                          <div className="min-w-0">
                            <p className="text-xs sm:text-sm font-semibold text-white">
                              {poseQuality.status === 'out_of_frame'
                                ? 'Step into full frame'
                                : poseQuality.status === 'missing'
                                ? 'No person detected'
                                : 'Low tracking confidence'}
                            </p>
                            <p className="mt-0.5 text-xs text-white/80 leading-relaxed">
                              {poseQuality.message}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={handleRetryPoseTracking}
                          className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#E84A27] hover:bg-[#CF3D1D] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors shrink-0"
                        >
                          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Retry</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {isCameraStopped && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center text-white bg-[#13171C]">
                      <div className="w-12 h-12 rounded-2xl bg-white/10 flex items-center justify-center mb-4">
                        <VideoOff className="w-6 h-6 text-white/80" aria-hidden="true" />
                      </div>
                      <h2 className="font-display text-lg font-semibold">
                        Camera stopped
                      </h2>
                      <p className="mt-2 text-sm text-white/75 max-w-sm leading-relaxed">
                        Live camera feed and pose tracking are paused. No video was uploaded or saved.
                      </p>
                      <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
                        <button
                          type="button"
                          onClick={startCamera}
                          className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#E84A27] hover:bg-[#CF3D1D] text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap"
                        >
                          <Video className="w-4 h-4" aria-hidden="true" />
                          <span>Start Camera</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSwitchSource('upload')}
                          className="min-h-[44px] px-4 py-2.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap"
                        >
                          <Upload className="w-4 h-4" aria-hidden="true" />
                          <span>Upload Video</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSwitchSource('sample')}
                          className="min-h-[44px] px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-white text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap"
                        >
                          <Film className="w-4 h-4" aria-hidden="true" />
                          <span>Use Sample Video</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {isCameraBlocked && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center text-white bg-[#13171C]">
                      <div className="w-12 h-12 rounded-2xl bg-white/10 flex items-center justify-center mb-4">
                        <Camera className="w-6 h-6 text-white/80" aria-hidden="true" />
                      </div>
                      <h2 className="font-display text-lg font-semibold">
                        Camera preview unavailable
                      </h2>
                      <p className="mt-2 text-sm text-white/75 max-w-sm leading-relaxed">
                        {cameraError}
                      </p>
                      <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
                        <button
                          type="button"
                          onClick={() => handleSwitchSource('upload')}
                          className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#E84A27] hover:bg-[#CF3D1D] text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap"
                        >
                          <Upload className="w-4 h-4" aria-hidden="true" />
                          <span>Upload a Recorded Video</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSwitchSource('sample')}
                          className="min-h-[44px] px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-white text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap"
                        >
                          <Film className="w-4 h-4" aria-hidden="true" />
                          <span>Use Sample Video</span>
                        </button>
                        <button
                          type="button"
                          onClick={startCamera}
                          className="min-h-[44px] px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-white text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap"
                        >
                          <RefreshCw className="w-4 h-4" aria-hidden="true" />
                          <span>Retry Camera</span>
                        </button>
                      </div>
                    </div>
                  )}
                </>
              ) : source === 'upload' ? (
                uploadedVideoUrl ? (
                  <>
                    <video
                      ref={uploadVideoRef}
                      src={uploadedVideoUrl}
                      playsInline
                      preload="metadata"
                      onClick={handleToggleUploadPlayback}
                      onLoadedMetadata={(e) => {
                        const vid = e.currentTarget;
                        if (
                          !Number.isFinite(vid.duration) ||
                          vid.duration < 0.2 ||
                          vid.videoWidth === 0 ||
                          vid.videoHeight === 0
                        ) {
                          setIsUploadReady(false);
                          setUploadError(
                            'This video file appears unreadable or too short to analyze. Replace or remove it to try another file.'
                          );
                          return;
                        }
                        setUploadedDurationSec(vid.duration);
                        setIsUploadReady(true);
                        setUploadError('');
                      }}
                      onTimeUpdate={(e) => {
                        const t = e.currentTarget.currentTime;
                        setUploadCurrentSec(t);
                        syncUploadedSkeletonAtTime(t);
                      }}
                      onSeeked={(e) => {
                        const t = e.currentTarget.currentTime;
                        setUploadCurrentSec(t);
                        syncUploadedSkeletonAtTime(t);
                      }}
                      onPlay={() => setIsUploadPlaying(true)}
                      onPause={() => setIsUploadPlaying(false)}
                      onEnded={() => setIsUploadPlaying(false)}
                      onError={() => {
                        setIsUploadReady(false);
                        setIsUploadPlaying(false);
                        setUploadError(
                          'This video could not be decoded by your browser. Try exporting it as standard H.264 MP4/MOV or choose another video.'
                        );
                      }}
                      className="w-full h-full object-contain bg-[#0E1114] cursor-pointer"
                    />

                    <canvas
                      ref={uploadOverlayCanvasRef}
                      aria-label="Uploaded video pose skeleton overlay"
                      className="absolute inset-0 w-full h-full object-contain pointer-events-none"
                    />

                    {/* Top scrim bar showing filename & duration */}
                    <div className="absolute top-0 inset-x-0 px-4 pt-3.5 pb-8 bg-gradient-to-b from-black/80 via-black/40 to-transparent flex items-center justify-between gap-2 text-white pointer-events-none">
                      <div className="flex items-center gap-2 text-xs font-medium min-w-0">
                        <Upload className="w-4 h-4 text-[#4ADE80] shrink-0" aria-hidden="true" />
                        <span className="truncate">{uploadedFile?.name ?? 'Selected video'}</span>
                      </div>
                      <span className="font-mono text-xs text-white/85 tabular-nums shrink-0">
                        {uploadedDurationSec > 0 ? `${uploadedDurationSec.toFixed(1)}s` : 'Loading…'}
                      </span>
                    </div>

                    {/* Processing Progress Overlay */}
                    {isAnalyzingUpload && uploadProgress && (
                      <div
                        role="status"
                        aria-live="polite"
                        className="absolute inset-x-4 bottom-4 z-20 rounded-2xl bg-[#13171C]/95 border border-white/15 p-4 text-white shadow-lg backdrop-blur-sm space-y-3"
                      >
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <RefreshCw
                              className="w-4 h-4 animate-spin text-[#4ADE80] shrink-0"
                              aria-hidden="true"
                            />
                            <p className="text-xs sm:text-sm font-semibold truncate">
                              {uploadProgress.message}
                            </p>
                          </div>
                          <span className="font-mono text-xs text-white/85 tabular-nums shrink-0">
                            {uploadProgress.percent}%
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-white/15 overflow-hidden">
                          <div
                            className="h-full bg-[#4ADE80] transition-[width] duration-150"
                            style={{ width: `${uploadProgress.percent}%` }}
                          />
                        </div>
                        <div className="flex items-center justify-between gap-2 text-[11px] text-white/70">
                          <span>Processing locally in your browser</span>
                          <button
                            type="button"
                            onClick={handleCancelUploadAnalysis}
                            className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white font-medium transition-colors"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Unreadable / Decoding Error Overlay */}
                    {!isAnalyzingUpload && uploadError && (
                      <div
                        role="alert"
                        className="absolute inset-x-4 bottom-4 z-20 rounded-2xl bg-[#13171C]/95 border border-red-400/40 p-4 text-white shadow-lg"
                      >
                        <div className="flex items-start gap-2.5">
                          <AlertTriangle className="w-5 h-5 text-[#F87171] shrink-0 mt-0.5" aria-hidden="true" />
                          <div className="min-w-0 flex-1">
                            <p className="text-xs sm:text-sm font-semibold">Unreadable video</p>
                            <p className="mt-1 text-xs text-white/80 leading-relaxed">{uploadError}</p>
                            <div className="mt-3 flex flex-wrap gap-2">
                              <button
                                type="button"
                                onClick={() => uploadFileInputRef.current?.click()}
                                className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#E84A27] hover:bg-[#CF3D1D] text-white text-xs font-semibold transition-colors"
                              >
                                Replace video
                              </button>
                              <button
                                type="button"
                                onClick={handleRemoveUploadedVideo}
                                className="min-h-[38px] px-3 py-1.5 rounded-xl bg-white/12 hover:bg-white/20 text-white text-xs font-medium transition-colors"
                              >
                                Remove
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Low-Confidence Tracking Warning Banner */}
                    {!isAnalyzingUpload && !uploadError && uploadLowConfidenceResult && (
                      <div
                        role="status"
                        className="absolute inset-x-4 bottom-4 z-20 rounded-2xl bg-[#13171C]/95 border border-[#FBBF24]/50 p-4 text-white shadow-lg backdrop-blur-sm"
                      >
                        <div className="flex items-start gap-2.5">
                          <AlertTriangle className="w-5 h-5 text-[#FBBF24] shrink-0 mt-0.5" aria-hidden="true" />
                          <div className="min-w-0 flex-1">
                            <p className="text-xs sm:text-sm font-semibold">
                              Low-confidence pose tracking
                            </p>
                            <p className="mt-1 text-xs text-white/80 leading-relaxed">
                              {uploadLowConfidenceResult.analysis.summary}
                            </p>
                            <div className="mt-3 flex flex-wrap gap-2">
                              <button
                                type="button"
                                onClick={() => uploadFileInputRef.current?.click()}
                                className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#E84A27] hover:bg-[#CF3D1D] text-white text-xs font-semibold transition-colors"
                              >
                                Replace video
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  openUploadedSessionInReview(uploadLowConfidenceResult)
                                }
                                className="min-h-[38px] px-3 py-1.5 rounded-xl bg-white/14 hover:bg-white/22 text-white text-xs font-medium transition-colors"
                              >
                                View observations anyway
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    )}
                  </>
                ) : (
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setIsDraggingFile(true);
                    }}
                    onDragLeave={() => setIsDraggingFile(false)}
                    onDrop={handleUploadDrop}
                    className={`absolute inset-0 flex flex-col items-center justify-center p-6 text-center text-white transition-colors ${
                      isDraggingFile ? 'bg-[#1A2129] border-2 border-dashed border-[#4ADE80]' : 'bg-[#13171C]'
                    }`}
                  >
                    <div className="w-12 h-12 rounded-2xl bg-white/10 flex items-center justify-center mb-4">
                      <Upload className="w-6 h-6 text-white/85" aria-hidden="true" />
                    </div>
                    <h2 className="font-display text-lg font-semibold">
                      Upload a recorded video
                    </h2>
                    <p className="mt-2 text-sm text-white/75 max-w-sm leading-relaxed">
                      Choose a clip from your phone or computer. Supports MP4, MOV, M4V, and WebM.
                    </p>

                    {uploadError && (
                      <div
                        role="alert"
                        className="mt-4 max-w-sm rounded-xl bg-red-500/15 border border-red-400/40 px-3.5 py-2.5 text-xs text-red-100 leading-relaxed"
                      >
                        {uploadError}
                      </div>
                    )}

                    <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
                      <button
                        type="button"
                        onClick={() => uploadFileInputRef.current?.click()}
                        className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#E84A27] hover:bg-[#CF3D1D] text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap"
                      >
                        <Upload className="w-4 h-4" aria-hidden="true" />
                        <span>{uploadError ? 'Choose another video' : 'Select video'}</span>
                      </button>
                    </div>

                    <p className="mt-4 text-[11px] text-white/55">
                      Stays in your browser — video is never uploaded or saved
                    </p>
                  </div>
                )
              ) : (
                <canvas
                  ref={canvasRef}
                  className="w-full h-full block"
                  aria-label={`Sample movement video preview of ${movement.name}`}
                />
              )}

              {/* Full-Body Framing Guide Overlay */}
              {showCameraOverlay && (
                <FramingGuideOverlay
                  visible={showGuides}
                  angleLabel={movement.recommendedAngle}
                />
              )}

              {/* Top Scrim Bar: Pose Tracking Status & Stability Readout */}
              {showCameraOverlay && (
                <div className="absolute top-0 inset-x-0 px-4 pt-3.5 pb-8 bg-gradient-to-b from-black/75 via-black/35 to-transparent flex items-center justify-between gap-2 text-white pointer-events-none">
                  <div className="flex items-center gap-2 text-xs font-medium min-w-0">
                    {source === 'sample' ? (
                      <>
                        <CheckCircle2 className="w-4 h-4 text-[#4ADE80] shrink-0" aria-hidden="true" />
                        <span className="truncate">Sample · {samplePhaseLabel}</span>
                      </>
                    ) : modelStatus === 'loading' ? (
                      <>
                        <RefreshCw className="w-4 h-4 animate-spin text-[#4ADE80] shrink-0" aria-hidden="true" />
                        <span className="truncate">Loading pose model…</span>
                      </>
                    ) : poseQuality.status === 'ok' ? (
                      <>
                        <CheckCircle2 className="w-4 h-4 text-[#4ADE80] shrink-0" aria-hidden="true" />
                        <span className="truncate">
                          Pose tracked · {stabilityLabel === 'Steady' ? 'Phone steady' : 'Hold phone still'}
                        </span>
                      </>
                    ) : (
                      <>
                        <AlertTriangle className="w-4 h-4 text-[#FBBF24] shrink-0" aria-hidden="true" />
                        <span className="truncate">
                          {poseQuality.status === 'out_of_frame'
                            ? 'Adjust framing'
                            : poseQuality.status === 'missing'
                            ? 'Waiting for person in frame'
                            : 'Low tracking confidence'}
                        </span>
                      </>
                    )}
                  </div>

                  {isRecording ? (
                    <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-[#E84A27] text-white font-mono text-xs font-semibold tabular-nums shrink-0">
                      <span className="w-2 h-2 rounded-full bg-white animate-pulse" aria-hidden="true" />
                      <span>
                        REC {formatElapsed(Math.min(elapsedSec, CLIP_RECORD_DURATION_SEC))} / {CLIP_RECORD_DURATION_SEC}.0s
                      </span>
                    </div>
                  ) : (
                    <span className="font-mono text-xs text-white/85 tabular-nums shrink-0">
                      {source === 'sample'
                        ? sampleAngleReadout
                        : modelStatus === 'ready' && poseQuality.status === 'ok'
                        ? `${poseQuality.confidencePercent}% pose · ${stabilityPercent}% steady`
                        : `${stabilityPercent}% steady`}
                    </span>
                  )}
                </div>
              )}

              {/* Short clip recording progress bar */}
              {isRecording && (
                <div className="absolute bottom-0 inset-x-0 h-1.5 bg-white/15 z-20" aria-hidden="true">
                  <div
                    className="h-full bg-[#E84A27] transition-[width] duration-100"
                    style={{
                      width: `${Math.min(100, (elapsedSec / CLIP_RECORD_DURATION_SEC) * 100)}%`,
                    }}
                  />
                </div>
              )}

              {/* Giant Countdown Overlay (lets user step back before short jump-landing clip!) */}
              {activeCountdown !== null && (
                <div className="absolute inset-0 bg-black/55 backdrop-blur-[2px] flex flex-col items-center justify-center text-white p-6 text-center z-20">
                  <span className="font-display text-7xl sm:text-8xl font-bold tabular-nums leading-none">
                    {activeCountdown}
                  </span>
                  <p className="mt-3 text-sm font-medium text-white/90">
                    Step back — recording {CLIP_RECORD_DURATION_SEC}s {movement.name.toLowerCase()} clip next
                  </p>
                  <button
                    type="button"
                    onClick={handleRecordButtonClick}
                    className="mt-5 min-h-[44px] px-4 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-semibold transition-colors"
                  >
                    Cancel countdown
                  </button>
                </div>
              )}
            </div>

            {/* Thumb-Zone Bottom Capture Deck */}
            <div className="px-4 sm:px-6 py-4 bg-[#12161B] border-t border-white/10">
              {capturedClip !== null ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={handleDiscardCapturedClip}
                      className="min-h-[44px] px-3.5 rounded-xl bg-white/8 hover:bg-white/14 text-white text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      <Camera className="w-4 h-4 text-white/80" aria-hidden="true" />
                      <span>New Clip</span>
                    </button>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handleReplayClip}
                        className="min-h-[44px] px-4 py-2 rounded-xl bg-white/14 hover:bg-white/22 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                      >
                        <RotateCcw className="w-4 h-4" aria-hidden="true" />
                        <span>Replay</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleAnalyzeClip}
                        className="min-h-[44px] px-5 py-2 rounded-xl bg-[#E84A27] hover:bg-[#CF3D1D] text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                      >
                        <Sparkles className="w-4 h-4" aria-hidden="true" />
                        <span>Analyze</span>
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-center gap-1.5 text-[11px] text-white/65">
                    <ShieldCheck className="w-3.5 h-3.5 text-[#4ADE80] shrink-0" aria-hidden="true" />
                    <span>Clip stays in browser memory only · Never uploaded or saved to disk</span>
                  </div>
                </div>
              ) : source === 'camera' ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    {/* Left Utility Controls: Timer, Skeleton & Guide */}
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={cycleCountdown}
                        disabled={isRecording || activeCountdown !== null}
                        className="min-h-[44px] min-w-[44px] px-2.5 rounded-xl bg-white/8 hover:bg-white/14 text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-40 whitespace-nowrap"
                        aria-label={`Self timer ${countdownSetting === 0 ? 'off' : `${countdownSetting} seconds`}`}
                      >
                        <Timer className="w-4 h-4 text-white/80" aria-hidden="true" />
                        <span className="font-mono tabular-nums">
                          {countdownSetting === 0 ? '0s' : `${countdownSetting}s`}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setShowSkeleton((s) => !s)}
                        className={`min-h-[44px] px-2.5 rounded-xl text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                          showSkeleton
                            ? 'bg-white/18 text-white'
                            : 'bg-white/6 text-white/65 hover:bg-white/12 hover:text-white'
                        }`}
                        aria-pressed={showSkeleton}
                        aria-label="Toggle pose skeleton overlay"
                      >
                        <Activity className="w-4 h-4 text-[#4ADE80]" aria-hidden="true" />
                        <span className="hidden sm:inline">Skeleton</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setShowGuides((g) => !g)}
                        className={`min-h-[44px] px-2.5 rounded-xl text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                          showGuides
                            ? 'bg-white/18 text-white'
                            : 'bg-white/6 text-white/65 hover:bg-white/12 hover:text-white'
                        }`}
                        aria-pressed={showGuides}
                        aria-label="Toggle full-body framing guide"
                      >
                        <Grid className="w-4 h-4" aria-hidden="true" />
                        <span className="hidden sm:inline">Guide</span>
                      </button>
                    </div>

                    {/* Center/Primary Action: Record short clip + Stop/Start Camera */}
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleRecordButtonClick}
                        disabled={cameraStatus !== 'ready' && !isRecording && activeCountdown === null}
                        className={`min-h-[44px] px-4 py-2 rounded-xl text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
                          isRecording
                            ? 'bg-white text-[#11161C] hover:bg-white/90'
                            : 'bg-[#E84A27] hover:bg-[#CF3D1D]'
                        }`}
                      >
                        {isRecording ? (
                          <>
                            <Square className="w-4 h-4 fill-[#E84A27] text-[#E84A27]" aria-hidden="true" />
                            <span>Stop ({Math.max(0, CLIP_RECORD_DURATION_SEC - elapsedSec).toFixed(1)}s)</span>
                          </>
                        ) : activeCountdown !== null ? (
                          <>
                            <Square className="w-4 h-4" aria-hidden="true" />
                            <span>Cancel ({activeCountdown})</span>
                          </>
                        ) : (
                          <>
                            <Circle className="w-3.5 h-3.5 fill-white text-white" aria-hidden="true" />
                            <span>Record ({CLIP_RECORD_DURATION_SEC}s)</span>
                          </>
                        )}
                      </button>

                      {cameraStatus === 'ready' || cameraStatus === 'requesting' ? (
                        <button
                          type="button"
                          onClick={stopCamera}
                          className="min-h-[44px] px-3 py-2 rounded-xl bg-white/12 hover:bg-white/20 text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                          aria-label="Stop Camera"
                        >
                          <VideoOff className="w-4 h-4 text-white/85" aria-hidden="true" />
                          <span>Stop Camera</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={startCamera}
                          className="min-h-[44px] px-3 py-2 rounded-xl bg-white/12 hover:bg-white/20 text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                        >
                          <Video className="w-4 h-4 text-white/85" aria-hidden="true" />
                          <span>Start Camera</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() =>
                          setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))
                        }
                        disabled={cameraStatus === 'stopped' || isRecording || activeCountdown !== null}
                        className="min-h-[44px] px-3 rounded-xl bg-white/8 hover:bg-white/14 text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-40 whitespace-nowrap"
                        aria-label="Switch front or rear camera"
                      >
                        <SwitchCamera className="w-4 h-4 text-white/85" aria-hidden="true" />
                        <span className="hidden sm:inline">Flip</span>
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-white/65">
                    <span className="inline-flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5 text-[#4ADE80] shrink-0" aria-hidden="true" />
                      <span>Processed locally in your browser · Video is never uploaded or saved</span>
                    </span>
                    <button
                      type="button"
                      onClick={handleLoadSampleClip}
                      disabled={isRecording || activeCountdown !== null}
                      className="text-white/85 hover:text-white underline underline-offset-2 font-medium disabled:opacity-40"
                    >
                      Try Sample Clip
                    </button>
                  </div>
                </div>
              ) : source === 'upload' ? (
                uploadedVideoUrl ? (
                  <div className="space-y-3">
                    {/* Scrubber */}
                    <div>
                      <input
                        type="range"
                        min={0}
                        max={Math.max(0.1, uploadedDurationSec)}
                        step={0.05}
                        value={Math.min(uploadCurrentSec, Math.max(0.1, uploadedDurationSec))}
                        disabled={!isUploadReady || isAnalyzingUpload}
                        onChange={(e) => {
                          const nextTime = parseFloat(e.target.value);
                          setUploadCurrentSec(nextTime);
                          if (uploadVideoRef.current) {
                            uploadVideoRef.current.currentTime = nextTime;
                          }
                        }}
                        aria-label="Scrub uploaded video timeline"
                        className="w-full accent-[#E84A27] h-2 bg-white/15 rounded-lg cursor-pointer disabled:opacity-40"
                      />
                      <div className="mt-1 flex items-center justify-between text-[11px] font-mono text-white/65 tabular-nums">
                        <span>{uploadCurrentSec.toFixed(1)}s</span>
                        <span>{uploadedDurationSec.toFixed(1)}s</span>
                      </div>
                    </div>

                    {/* Playback, Replace/Remove, and Analyze controls */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={handleToggleUploadPlayback}
                          disabled={!isUploadReady || isAnalyzingUpload}
                          className="min-h-[44px] px-3.5 rounded-xl bg-white text-[#11161C] hover:bg-white/90 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-40 whitespace-nowrap"
                        >
                          {isUploadPlaying ? (
                            <>
                              <Pause className="w-4 h-4" aria-hidden="true" />
                              <span>Pause</span>
                            </>
                          ) : (
                            <>
                              <Play className="w-4 h-4" aria-hidden="true" />
                              <span>Play</span>
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={handleReplayUploadedVideo}
                          disabled={!isUploadReady || isAnalyzingUpload}
                          className="min-h-[44px] px-3 rounded-xl bg-white/10 hover:bg-white/18 text-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors disabled:opacity-40 whitespace-nowrap"
                          aria-label="Replay uploaded video"
                        >
                          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Replay</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => uploadFileInputRef.current?.click()}
                          disabled={isAnalyzingUpload}
                          className="min-h-[44px] px-3 rounded-xl bg-white/8 hover:bg-white/14 text-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors disabled:opacity-40 whitespace-nowrap"
                        >
                          <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Replace</span>
                        </button>

                        <button
                          type="button"
                          onClick={handleRemoveUploadedVideo}
                          disabled={isAnalyzingUpload}
                          className="min-h-[44px] px-3 rounded-xl bg-white/8 hover:bg-white/14 text-white/85 hover:text-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors disabled:opacity-40 whitespace-nowrap"
                          aria-label="Remove selected video"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Remove</span>
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={handleAnalyzeUploadedVideo}
                        disabled={!isUploadReady || isAnalyzingUpload || Boolean(uploadError)}
                        className="min-h-[44px] px-5 py-2 rounded-xl bg-[#E84A27] hover:bg-[#CF3D1D] text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-40 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                      >
                        <Sparkles className="w-4 h-4" aria-hidden="true" />
                        <span>{isAnalyzingUpload ? 'Analyzing…' : 'Analyze Video'}</span>
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-white/65">
                      <span className="inline-flex items-center gap-1.5">
                        <ShieldCheck className="w-3.5 h-3.5 text-[#4ADE80] shrink-0" aria-hidden="true" />
                        <span>Analyzed locally in your browser · Video is never uploaded or saved</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowSkeleton((s) => !s)}
                        className="text-white/80 hover:text-white underline underline-offset-2 font-medium"
                      >
                        {showSkeleton ? 'Hide skeleton' : 'Show skeleton'}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-white/65">
                    <span className="inline-flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5 text-[#4ADE80] shrink-0" aria-hidden="true" />
                      <span>Accepted formats: MP4, MOV, M4V, WebM · Processed in browser only</span>
                    </span>
                    <button
                      type="button"
                      onClick={handleLoadSampleClip}
                      className="text-white/85 hover:text-white underline underline-offset-2 font-medium"
                    >
                      Try Sample Clip
                    </button>
                  </div>
                )
              ) : (
                <div className="grid grid-cols-3 items-center gap-2">
                  {/* Left Utility Controls */}
                  <div className="flex items-center gap-1.5 sm:gap-2">
                    <button
                      type="button"
                      onClick={cycleCountdown}
                      disabled={isRecording || activeCountdown !== null}
                      className="min-h-[44px] min-w-[44px] px-2.5 rounded-xl bg-white/8 hover:bg-white/14 text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-40 whitespace-nowrap"
                      aria-label={`Self timer ${countdownSetting === 0 ? 'off' : `${countdownSetting} seconds`}`}
                    >
                      <Timer className="w-4 h-4 text-white/80" aria-hidden="true" />
                      <span className="font-mono tabular-nums">
                        {countdownSetting === 0 ? '0s' : `${countdownSetting}s`}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowGuides((g) => !g)}
                      className={`min-h-[44px] min-w-[44px] px-2.5 rounded-xl text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                        showGuides
                          ? 'bg-white/18 text-white'
                          : 'bg-white/6 text-white/65 hover:bg-white/12 hover:text-white'
                      }`}
                      aria-pressed={showGuides}
                      aria-label="Toggle full-body framing guide"
                    >
                      <Grid className="w-4 h-4" aria-hidden="true" />
                      <span className="hidden sm:inline">Guide</span>
                    </button>
                  </div>

                  {/* Center Primary Sample Record Shutter Button */}
                  <div className="flex flex-col items-center justify-center">
                    <button
                      type="button"
                      onClick={handleRecordButtonClick}
                      className={`group relative min-h-[64px] min-w-[64px] rounded-full flex items-center justify-center transition-transform active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#12161B] ${
                        isRecording
                          ? 'border-[3px] border-[#E84A27] bg-[#E84A27]/15'
                          : 'border-[3px] border-white/90 bg-transparent hover:border-white'
                      }`}
                      aria-label={
                        isRecording
                          ? 'Stop sample recording'
                          : activeCountdown !== null
                          ? 'Cancel countdown'
                          : 'Record sample clip'
                      }
                    >
                      {isRecording ? (
                        <Square className="w-6 h-6 fill-[#E84A27] text-[#E84A27] rounded-[3px]" aria-hidden="true" />
                      ) : (
                        <span className="w-12 h-12 rounded-full bg-[#E84A27] group-hover:bg-[#F15836] transition-colors flex items-center justify-center">
                          <Circle className="w-4 h-4 text-white/0" aria-hidden="true" />
                        </span>
                      )}
                    </button>
                    <span className="mt-1.5 text-[11px] font-medium text-white/85 whitespace-nowrap">
                      {isRecording
                        ? 'Stop'
                        : activeCountdown !== null
                        ? 'Cancel'
                        : `Record (${CLIP_RECORD_DURATION_SEC}s)`}
                    </span>
                  </div>

                  {/* Right Utility Control: Instant Demo Sample Clip */}
                  <div className="flex items-center justify-end">
                    <button
                      type="button"
                      onClick={handleLoadSampleClip}
                      disabled={isRecording || activeCountdown !== null}
                      className="min-h-[44px] px-3 rounded-xl bg-white/12 hover:bg-white/20 text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-40 whitespace-nowrap"
                    >
                      <Play className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Sample Clip</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* RIGHT / SECONDARY: Camera Setup Instructions & Movement Switcher */}
        <div className="lg:col-span-5 space-y-5">
          {/* Camera Setup Checklist Card */}
          <section
            aria-labelledby="camera-setup-heading"
            className="rounded-2xl bg-white border border-[#E4E8ED] p-5 sm:p-6"
          >
            <h2
              id="camera-setup-heading"
              className="font-display text-lg font-semibold text-[#11161C]"
            >
              Camera setup checklist
            </h2>
            <p className="mt-1 text-sm text-[#525E6C]">
              {source === 'camera'
                ? 'Quick checks for clear on-device pose tracking and full-body framing.'
                : source === 'upload'
                ? 'Tips for getting the clearest pose tracking from an uploaded video.'
                : 'Quick checks before you review a sample clip.'}
            </p>

            <ol className="mt-5 space-y-4">
              <li className="flex items-start gap-3.5">
                <div className="w-9 h-9 rounded-xl bg-[#F2F4F7] text-[#11161C] flex items-center justify-center shrink-0">
                  <Smartphone className="w-4 h-4" aria-hidden="true" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-[#11161C]">
                    1. Keep the phone still
                  </h3>
                  <p className="mt-0.5 text-sm text-[#525E6C] leading-relaxed">
                    Prop your phone upright on a steady surface, wall, or tripod. Avoid handheld filming — use the 3s or 5s timer to step back cleanly.
                  </p>
                </div>
              </li>

              <li className="flex items-start gap-3.5">
                <div className="w-9 h-9 rounded-xl bg-[#F2F4F7] text-[#11161C] flex items-center justify-center shrink-0">
                  <Maximize2 className="w-4 h-4" aria-hidden="true" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-[#11161C]">
                    2. Keep your full body visible
                  </h3>
                  <p className="mt-0.5 text-sm text-[#525E6C] leading-relaxed">
                    Step back {movement.framingDistance} so your head, reaching hands, and feet stay inside the top and bottom guide lines through every rep.
                  </p>
                </div>
              </li>

              <li className="flex items-start gap-3.5">
                <div className="w-9 h-9 rounded-xl bg-[#F2F4F7] text-[#11161C] flex items-center justify-center shrink-0">
                  <Compass className="w-4 h-4" aria-hidden="true" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-[#11161C]">
                    3. Angle for {movement.name.toLowerCase()}
                  </h3>
                  <p className="mt-0.5 text-sm text-[#525E6C] leading-relaxed">
                    {movement.angleTip} {movement.cameraHeightTip}
                  </p>
                </div>
              </li>

              <li className="flex items-start gap-3.5">
                <div className="w-9 h-9 rounded-xl bg-[#F2F4F7] text-[#11161C] flex items-center justify-center shrink-0">
                  <Sun className="w-4 h-4" aria-hidden="true" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-[#11161C]">
                    4. Clear lighting and space
                  </h3>
                  <p className="mt-0.5 text-sm text-[#525E6C] leading-relaxed">
                    Keep windows or bright lights in front of you rather than behind you so your posture and feet stand out clearly.
                  </p>
                </div>
              </li>
            </ol>
          </section>

          {/* Auto-Detect Exercise Status & Manual Switcher */}
          <section
            aria-label="Exercise detection and selection"
            className="rounded-2xl bg-white border border-[#E4E8ED] p-5 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-sm font-semibold text-[#11161C]">
                  Exercise detection
                </h2>
                <p className="text-xs text-[#525E6C]">
                  Auto-detect via MediaPipe or pick manually
                </p>
              </div>
              <div
                role="group"
                aria-label="Exercise selection mode"
                className="inline-flex p-0.5 rounded-xl bg-[#F2F4F7]"
              >
                <button
                  type="button"
                  onClick={() => {
                    setSelectionMode('auto');
                    exerciseStabilizerRef.current.reset();
                  }}
                  className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold transition-colors ${
                    selectionMode === 'auto'
                      ? 'bg-white text-[#11161C] shadow-xs'
                      : 'text-[#525E6C] hover:text-[#11161C]'
                  }`}
                >
                  Auto-detect
                </button>
                <button
                  type="button"
                  onClick={() => setSelectionMode('manual')}
                  className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold transition-colors ${
                    selectionMode === 'manual'
                      ? 'bg-white text-[#11161C] shadow-xs'
                      : 'text-[#525E6C] hover:text-[#11161C]'
                  }`}
                >
                  Manual
                </button>
              </div>
            </div>

            {selectionMode === 'auto' && (
              <div className="rounded-xl bg-[#F7F8F9] border border-[#E4E8ED] p-3.5 text-xs space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[#11161C]">
                    {liveDetection.status === 'detected'
                      ? `Detected: ${liveDetection.exerciseName}`
                      : 'Exercise not yet confirmed'}
                  </span>
                  <span className="font-mono tabular-nums text-[#525E6C]">
                    {liveDetection.confidencePercent > 0
                      ? `${liveDetection.confidencePercent}% conf.`
                      : 'Waiting'}
                  </span>
                </div>
                <p className="text-[#525E6C] leading-relaxed">
                  {liveDetection.movementStatus} — {liveDetection.message}
                </p>
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              {MOVEMENTS.map((m) => {
                const active = m.id === movementId;
                return (
                  <button
                    key={m.id}
                    type="button"
                    disabled={isRecording || activeCountdown !== null || isAnalyzingUpload}
                    onClick={() => {
                      setSelectionMode('manual');
                      onChangeMovement(m.id);
                    }}
                    className={`min-h-[44px] px-3.5 py-2 rounded-xl text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 ${
                      active
                        ? 'bg-[#11161C] text-white'
                        : 'bg-[#F3F5F7] text-[#11161C] hover:bg-[#E6EAEF]'
                    }`}
                  >
                    {m.name}
                  </button>
                );
              })}
            </div>
          </section>

          {/* Non-medical coaching reminder */}
          <p className="text-xs text-[#525E6C] leading-relaxed px-1">
            Visual form guidance only — not a medical assessment or diagnosis. Move within a comfortable, pain-free range.
          </p>
        </div>
      </div>
    </div>
  );
}
