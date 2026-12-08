import { useEffect, useRef, useState, useCallback } from 'react';
import {
  Camera,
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
} from 'lucide-react';
import { MOVEMENTS, getMovementById } from '../data/movements';
import { MovementId, PreviewSource, RecordedSession } from '../types/coaching';
import { drawSampleMovementFrame } from '../utils/sampleMotionRenderer';
import { CameraStabilityMonitor } from '../utils/stabilityMonitor';
import { FramingGuideOverlay } from './FramingGuideOverlay';

interface CameraSetupViewProps {
  movementId: MovementId;
  source: PreviewSource;
  onChangeSource: (source: PreviewSource) => void;
  onChangeMovement: (id: MovementId) => void;
  onBack: () => void;
  onRecordingComplete: (session: RecordedSession) => void;
}

type CameraStatus = 'idle' | 'requesting' | 'ready' | 'denied' | 'unavailable';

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
  const [showGuides, setShowGuides] = useState<boolean>(true);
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
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const stabilityMonitorRef = useRef<CameraStabilityMonitor | null>(null);
  const recordedStabilitySamplesRef = useRef<number[]>([]);
  const recordingStartRef = useRef<number>(0);
  const sampleClockRef = useRef<number>(0);
  const sampleRecordStartOffsetRef = useRef<number>(0);
  const countdownTimerRef = useRef<number | null>(null);

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const startCamera = useCallback(async () => {
    stopStream();

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraStatus('unavailable');
      setCameraError('Camera access is not supported in this browser environment.');
      return;
    }

    setCameraStatus('requesting');
    setCameraError('');

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: facingMode },
          width: { ideal: 1080 },
          height: { ideal: 1440 },
        },
        audio: false,
      });

      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      stabilityMonitorRef.current?.reset();
      setCameraStatus('ready');
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setCameraStatus('denied');
        setCameraError('Camera permission was declined. Allow camera access or switch to Sample Video below.');
      } else {
        setCameraStatus('unavailable');
        setCameraError('No active camera was detected. You can practice and record using Sample Video right now.');
      }
    }
  }, [facingMode, stopStream]);

  // Manage live camera lifecycle when source === 'camera'
  useEffect(() => {
    if (source === 'camera') {
      startCamera();
    } else {
      stopStream();
      setCameraStatus('idle');
      setStabilityPercent(99);
      setStabilityLabel('Steady');
    }

    return () => {
      stopStream();
    };
  }, [source, startCamera, stopStream]);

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
    recordedStabilitySamplesRef.current = [];
    recordingStartRef.current = performance.now();
    setElapsedSec(0);
    setIsRecording(true);

    if (source === 'sample') {
      sampleRecordStartOffsetRef.current = sampleClockRef.current;
      return;
    }

    // Live camera recording via MediaRecorder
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
          finishRecordingSession(duration, url);
        };

        recorderRef.current = recorder;
        recorder.start(250);
      } catch {
        // Fallback if MediaRecorder fails to start on an unusual stream
        recorderRef.current = null;
      }
    }
  }, [source, finishRecordingSession]);

  const stopRecording = useCallback(() => {
    if (!isRecording) return;

    if (source === 'sample') {
      const duration = Math.max(movement.cycleDurationSec, (performance.now() - recordingStartRef.current) / 1000);
      finishRecordingSession(duration, undefined, sampleRecordStartOffsetRef.current);
      return;
    }

    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    } else {
      const duration = (performance.now() - recordingStartRef.current) / 1000;
      finishRecordingSession(duration);
    }
  }, [isRecording, source, movement.cycleDurationSec, finishRecordingSession]);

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

                  {cameraStatus === 'requesting' && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center text-white">
                      <RefreshCw className="w-7 h-7 animate-spin text-white/70 mb-3" aria-hidden="true" />
                      <p className="font-display text-base font-medium">Starting camera preview…</p>
                      <p className="mt-1 text-xs text-white/65 max-w-xs">
                        Allow camera permission in your browser prompt to preview your framing.
                      </p>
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
              {!isCameraBlocked && (
                <FramingGuideOverlay
                  visible={showGuides}
                  angleLabel={movement.recommendedAngle}
                />
              )}

              {/* Top Scrim Bar: Real Stability Indicator & Recording Timer */}
              {!isCameraBlocked && (
                <div className="absolute top-0 inset-x-0 px-4 pt-3.5 pb-8 bg-gradient-to-b from-black/75 via-black/35 to-transparent flex items-center justify-between gap-2 text-white">
                  <div className="flex items-center gap-2 text-xs font-medium min-w-0">
                    {stabilityLabel === 'Steady' ? (
                      <CheckCircle2 className="w-4 h-4 text-[#4ADE80] shrink-0" aria-hidden="true" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-[#FBBF24] shrink-0" aria-hidden="true" />
                    )}
                    <span className="truncate">
                      {source === 'sample'
                        ? `Sample · ${samplePhaseLabel}`
                        : stabilityLabel === 'Steady'
                        ? 'Phone steady'
                        : 'Hold phone still — movement detected'}
                    </span>
                  </div>

                  {isRecording ? (
                    <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-[#E84A27] text-white font-mono text-xs font-semibold tabular-nums shrink-0">
                      <span className="w-2 h-2 rounded-full bg-white animate-pulse" aria-hidden="true" />
                      <span>REC {formatElapsed(elapsedSec)}</span>
                    </div>
                  ) : (
                    <span className="font-mono text-xs text-white/80 tabular-nums shrink-0">
                      {source === 'sample' ? sampleAngleReadout : `${stabilityPercent}% steady`}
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

                {/* Center Primary Record Shutter Button */}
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
                        ? 'Stop recording'
                        : activeCountdown !== null
                        ? 'Cancel countdown'
                        : 'Record movement'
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
                      : 'Record'}
                  </span>
                </div>

                {/* Right Utility Control: Flip Camera or Quick Sample Review */}
                <div className="flex items-center justify-end">
                  {source === 'camera' ? (
                    <button
                      type="button"
                      onClick={() =>
                        setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))
                      }
                      disabled={isRecording || activeCountdown !== null}
                      className="min-h-[44px] px-3 rounded-xl bg-white/8 hover:bg-white/14 text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-40 whitespace-nowrap"
                      aria-label="Switch front or rear camera"
                    >
                      <SwitchCamera className="w-4 h-4 text-white/85" aria-hidden="true" />
                      <span className="hidden sm:inline">Flip</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleQuickSampleReview}
                      disabled={isRecording || activeCountdown !== null}
                      className="min-h-[44px] px-3 rounded-xl bg-white/12 hover:bg-white/20 text-white text-xs font-medium inline-flex items-center justify-center transition-colors disabled:opacity-40 whitespace-nowrap"
                    >
                      Review Clip
                    </button>
                  )}
                </div>
              </div>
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
              Quick checks before you hit Record so your movement is clear to review.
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
