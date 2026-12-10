import { useEffect, useRef, useState, useCallback } from 'react';
import {
  Camera,
  Video,
  VideoOff,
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
} from 'lucide-react';
import { DrawingUtils, PoseLandmarker } from '@mediapipe/tasks-vision';
import { MOVEMENTS, getMovementById } from '../data/movements';
import { MovementId, PreviewSource, RecordedSession } from '../types/coaching';
import { drawSampleMovementFrame } from '../utils/sampleMotionRenderer';
import { CameraStabilityMonitor } from '../utils/stabilityMonitor';
import {
  createVideoPoseLandmarker,
  drawPoseSkeleton,
  evaluatePoseTrackingQuality,
  PoseQualityEvaluation,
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
  const [countdownSetting, setCountdownSetting] = useState<0 | 3 | 5>(3);
  const [activeCountdown, setActiveCountdown] = useState<number | null>(null);
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [elapsedSec, setElapsedSec] = useState<number>(0);

  // Real camera steadiness tracking
  const [stabilityPercent, setStabilityPercent] = useState<number>(98);
  const [stabilityLabel, setStabilityLabel] = useState<'Steady' | 'Slight movement' | 'Unsteady'>('Steady');
  const [samplePhaseLabel, setSamplePhaseLabel] = useState<string>(movement.phases[0]?.label ?? 'Ready');
  const [sampleAngleReadout, setSampleAngleReadout] = useState<string>('');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const poseCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const cameraRequestIdRef = useRef<number>(0);
  const poseLandmarkerRef = useRef<PoseLandmarker | null>(null);
  const modelLoadPromiseRef = useRef<Promise<PoseLandmarker> | null>(null);
  const stabilityMonitorRef = useRef<CameraStabilityMonitor | null>(null);
  const recordedStabilitySamplesRef = useRef<number[]>([]);
  const recordingStartRef = useRef<number>(0);
  const sampleClockRef = useRef<number>(0);
  const sampleRecordStartOffsetRef = useRef<number>(0);
  const countdownTimerRef = useRef<number | null>(null);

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
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    clearPoseCanvas();
  }, [clearPoseCanvas]);

  const stopCamera = useCallback(() => {
    stopStream();
    setCameraStatus('stopped');
    setShowPoseRetryBanner(false);
    setPoseQuality(INITIAL_POSE_QUALITY);
  }, [stopStream]);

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

  // Close PoseLandmarker instance when leaving the camera setup view
  useEffect(() => {
    return () => {
      if (poseLandmarkerRef.current) {
        poseLandmarkerRef.current.close();
        poseLandmarkerRef.current = null;
      }
      modelLoadPromiseRef.current = null;
    };
  }, []);

  // Manage live camera lifecycle and model initialization when source === 'camera'
  useEffect(() => {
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
  }, [source, startCamera, loadPoseModel, stopStream]);

  // Real-time single-person MediaPipe Pose Landmarker tracking loop (in-browser only)
  useEffect(() => {
    if (source !== 'camera' || cameraStatus !== 'ready' || modelStatus !== 'ready') {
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
            if (evaluation.status === 'ok') {
              consecutiveIssueFrames = 0;
            } else {
              consecutiveIssueFrames += 1;
            }

            if (nowMs - lastUiUpdateMs > 150) {
              lastUiUpdateMs = nowMs;
              setPoseQuality(evaluation);
              setShowPoseRetryBanner(consecutiveIssueFrames >= 8);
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
  }, [source, cameraStatus, modelStatus, showSkeleton, trackingGeneration, clearPoseCanvas]);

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
    if (source !== 'sample') return;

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
  }, [source, movementId, showGuides]);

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

  const finishRecordingSession = useCallback(
    (durationSec: number, videoUrl?: string, sampleOffset?: number) => {
      const samples = recordedStabilitySamplesRef.current;
      const avgStability =
        samples.length > 0
          ? Math.round(samples.reduce((a, b) => a + b, 0) / samples.length)
          : source === 'sample'
          ? 99
          : stabilityPercent;

      const label: 'Steady' | 'Slight movement' | 'Unsteady' =
        avgStability >= 86
          ? 'Steady'
          : avgStability >= 70
          ? 'Slight movement'
          : 'Unsteady';

      const session: RecordedSession = {
        id: `clip_${Date.now()}`,
        movementId,
        source,
        createdAt: new Date().toISOString(),
        durationSec: Math.max(1.2, Number(durationSec.toFixed(1))),
        stabilityPercent: avgStability,
        cameraSteadinessLabel: label,
        videoUrl,
        sampleStartOffsetSec: sampleOffset,
        cueStatuses: buildInitialCueStatuses(),
        notes: '',
      };

      setIsRecording(false);
      setElapsedSec(0);
      onRecordingComplete(session);
    },
    [movementId, source, stabilityPercent, buildInitialCueStatuses, onRecordingComplete]
  );

  const beginCaptureNow = useCallback(() => {
    // Live camera video stays in-browser for real-time pose tracking only (never recorded or uploaded)
    if (source !== 'sample') {
      return;
    }

    recordedStabilitySamplesRef.current = [];
    recordingStartRef.current = performance.now();
    setElapsedSec(0);
    setIsRecording(true);
    sampleRecordStartOffsetRef.current = sampleClockRef.current;
  }, [source]);

  const stopRecording = useCallback(() => {
    if (!isRecording || source !== 'sample') return;
    const duration = Math.max(movement.cycleDurationSec, (performance.now() - recordingStartRef.current) / 1000);
    finishRecordingSession(duration, undefined, sampleRecordStartOffsetRef.current);
  }, [isRecording, source, movement.cycleDurationSec, finishRecordingSession]);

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
      if (countdownTimerRef.current) {
        window.clearInterval(countdownTimerRef.current);
        countdownTimerRef.current = null;
      }
      setActiveCountdown(null);
      return;
    }

    if (source === 'camera' && cameraStatus !== 'ready') {
      // Prompt camera retry if user taps record while camera is not ready
      startCamera();
      return;
    }

    if (countdownSetting === 0 || source === 'sample') {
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

  const cycleCountdown = () => {
    if (isRecording || activeCountdown !== null) return;
    setCountdownSetting((prev) => (prev === 0 ? 3 : prev === 3 ? 5 : 0));
  };

  const handleSwitchSource = (next: PreviewSource) => {
    if (isRecording || activeCountdown !== null) return;
    onChangeSource(next);
  };

  const handleQuickSampleReview = () => {
    if (isRecording || activeCountdown !== null) return;
    finishRecordingSession(movement.cycleDurationSec * 2, undefined, 0);
  };

  const isCameraBlocked = source === 'camera' && (cameraStatus === 'denied' || cameraStatus === 'unavailable');
  const isCameraStopped = source === 'camera' && cameraStatus === 'stopped';
  const showCameraOverlay = !isCameraBlocked && !isCameraStopped;

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-4 sm:pt-7 pb-10">
      {/* Compact studio header row */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4 sm:mb-6">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onBack}
            disabled={isRecording}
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

        {/* Source Segmented Control: Live Camera vs Sample Video */}
        <div
          className="inline-flex items-center p-1 rounded-xl bg-[#EAECEF] border border-[#DFE3E8]"
          role="group"
          aria-label="Preview source"
        >
          <button
            type="button"
            onClick={() => handleSwitchSource('camera')}
            disabled={isRecording}
            className={`min-h-[40px] px-3.5 py-2 rounded-lg text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
              source === 'camera'
                ? 'bg-white text-[#11161C] shadow-xs'
                : 'text-[#525E6C] hover:text-[#11161C]'
            }`}
          >
            <Camera className="w-4 h-4" aria-hidden="true" />
            <span>Live Camera</span>
          </button>
          <button
            type="button"
            onClick={() => handleSwitchSource('sample')}
            disabled={isRecording}
            className={`min-h-[40px] px-3.5 py-2 rounded-lg text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
              source === 'sample'
                ? 'bg-white text-[#11161C] shadow-xs'
                : 'text-[#525E6C] hover:text-[#11161C]'
            }`}
          >
            <Film className="w-4 h-4" aria-hidden="true" />
            <span>Sample Video</span>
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
              {source === 'camera' ? (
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
                          onClick={() => handleSwitchSource('sample')}
                          className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#E84A27] hover:bg-[#CF3D1D] text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap"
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
                      <span>REC {formatElapsed(elapsedSec)}</span>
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

              {/* Giant Countdown Overlay (lets user prop phone and step back!) */}
              {activeCountdown !== null && (
                <div className="absolute inset-0 bg-black/55 backdrop-blur-[2px] flex flex-col items-center justify-center text-white p-6 text-center">
                  <span className="font-display text-7xl sm:text-8xl font-bold tabular-nums leading-none">
                    {activeCountdown}
                  </span>
                  <p className="mt-3 text-sm font-medium text-white/90">
                    Step back so your full body is visible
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
              {source === 'camera' ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    {/* Left Utility Controls: Skeleton & Guide toggles */}
                    <div className="flex items-center gap-1.5 sm:gap-2">
                      <button
                        type="button"
                        onClick={() => setShowSkeleton((s) => !s)}
                        className={`min-h-[44px] px-3 rounded-xl text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                          showSkeleton
                            ? 'bg-white/18 text-white'
                            : 'bg-white/6 text-white/65 hover:bg-white/12 hover:text-white'
                        }`}
                        aria-pressed={showSkeleton}
                        aria-label="Toggle pose skeleton overlay"
                      >
                        <Activity className="w-4 h-4 text-[#4ADE80]" aria-hidden="true" />
                        <span>Skeleton</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setShowGuides((g) => !g)}
                        className={`min-h-[44px] px-3 rounded-xl text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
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

                    {/* Center/Primary Action: Stop Camera or Start Camera */}
                    <div className="flex items-center gap-2">
                      {cameraStatus === 'ready' || cameraStatus === 'requesting' ? (
                        <button
                          type="button"
                          onClick={stopCamera}
                          className="min-h-[44px] px-4 py-2 rounded-xl bg-[#E84A27] hover:bg-[#CF3D1D] text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                        >
                          <VideoOff className="w-4 h-4" aria-hidden="true" />
                          <span>Stop Camera</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={startCamera}
                          className="min-h-[44px] px-4 py-2 rounded-xl bg-[#E84A27] hover:bg-[#CF3D1D] text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                        >
                          <Video className="w-4 h-4" aria-hidden="true" />
                          <span>Start Camera</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() =>
                          setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))
                        }
                        disabled={cameraStatus === 'stopped'}
                        className="min-h-[44px] px-3 rounded-xl bg-white/8 hover:bg-white/14 text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-40 whitespace-nowrap"
                        aria-label="Switch front or rear camera"
                      >
                        <SwitchCamera className="w-4 h-4 text-white/85" aria-hidden="true" />
                        <span className="hidden sm:inline">Flip</span>
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-center gap-1.5 text-[11px] text-white/65">
                    <ShieldCheck className="w-3.5 h-3.5 text-[#4ADE80] shrink-0" aria-hidden="true" />
                    <span>Processed locally in your browser · Video is never uploaded or saved</span>
                  </div>
                </div>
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
                          ? 'Stop sample review'
                          : activeCountdown !== null
                          ? 'Cancel countdown'
                          : 'Capture sample clip'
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
                        ? 'Stop & Review'
                        : activeCountdown !== null
                        ? 'Cancel'
                        : 'Sample Clip'}
                    </span>
                  </div>

                  {/* Right Utility Control: Quick Sample Review */}
                  <div className="flex items-center justify-end">
                    <button
                      type="button"
                      onClick={handleQuickSampleReview}
                      disabled={isRecording || activeCountdown !== null}
                      className="min-h-[44px] px-3 rounded-xl bg-white/12 hover:bg-white/20 text-white text-xs font-medium inline-flex items-center justify-center transition-colors disabled:opacity-40 whitespace-nowrap"
                    >
                      Review Clip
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

          {/* Quick Movement Switcher */}
          <section
            aria-label="Switch movement"
            className="rounded-2xl bg-white border border-[#E4E8ED] p-5"
          >
            <div className="flex items-baseline justify-between gap-2 mb-3">
              <h2 className="font-display text-sm font-semibold text-[#11161C]">
                Switch movement
              </h2>
              <span className="text-xs text-[#525E6C]">Updates framing & sample</span>
            </div>

            <div className="flex flex-wrap gap-2">
              {MOVEMENTS.map((m) => {
                const active = m.id === movementId;
                return (
                  <button
                    key={m.id}
                    type="button"
                    disabled={isRecording || activeCountdown !== null}
                    onClick={() => onChangeMovement(m.id)}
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
