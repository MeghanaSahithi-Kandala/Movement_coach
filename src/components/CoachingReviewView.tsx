import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Grid,
  RotateCcw,
  Check,
  Target,
  BookmarkCheck,
  ShieldAlert,
  ChevronLeft,
  Sparkles,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { getMovementById } from '../data/movements';
import {
  CoachingFeedbackResult,
  CueReviewStatus,
  DiscomfortLevel,
  HealthProfile,
  RecordedSession,
  RecoveryPlan,
} from '../types/coaching';
import {
  assessMovementSafety,
  CONCERNING_SYMPTOMS,
  evaluateDiscomfortSafety,
} from '../utils/healthPersonalization';
import { requestAdaptionCoaching } from '../utils/adaptionCoaching';
import { drawSampleMovementFrame } from '../utils/sampleMotionRenderer';
import {
  buildFormWarningsAndFixes,
  drawRecordedPoseFrame,
  interpolatePoseFrames,
} from '../utils/poseReplay';

interface CoachingReviewViewProps {
  session: RecordedSession;
  healthProfile?: HealthProfile | null;
  recoveryPlan?: RecoveryPlan | null;
  onUpdateSession: (updated: RecordedSession) => void;
  onRecordAgain: () => void;
  onChangeMovement: () => void;
}

const SPEEDS = [0.25, 0.5, 1] as const;

export function CoachingReviewView({
  session,
  healthProfile = null,
  recoveryPlan = null,
  onUpdateSession,
  onRecordAgain,
  onChangeMovement,
}: CoachingReviewViewProps) {
  const movement = getMovementById(session.movementId);
  const safetyCheck = assessMovementSafety(
    session.movementId,
    healthProfile,
    recoveryPlan
  );
  const discomfortGuidance = evaluateDiscomfortSafety(session.discomfortReport);

  const [isPlaying, setIsPlaying] = useState<boolean>(true);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(0.5);
  const [showOverlay, setShowOverlay] = useState<boolean>(true);
  const [showReferenceForm, setShowReferenceForm] = useState<boolean>(false);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [videoDuration, setVideoDuration] = useState<number>(session.durationSec);
  const [activePhaseLabel, setActivePhaseLabel] = useState<string>(movement.phases[0]?.label ?? '');
  const [angleReadout, setAngleReadout] = useState<string>('');
  const [savedToast, setSavedToast] = useState<boolean>(false);
  const [coachingFeedback, setCoachingFeedback] = useState<CoachingFeedbackResult | null>(
    session.coachingFeedback ?? null
  );
  const [isLoadingCoaching, setIsLoadingCoaching] = useState<boolean>(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const refCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const sampleTimeRef = useRef<number>(0);
  const fetchedSessionIdRef = useRef<string | null>(null);

  const hasLiveVideo =
    (session.source === 'camera' || session.source === 'upload') &&
    Boolean(session.videoUrl);
  const hasRealPoseReplay =
    !hasLiveVideo &&
    Array.isArray(session.replayPoseFrames) &&
    session.replayPoseFrames.length > 0;
  const isSampleDemo = session.source === 'sample';
  const formWarnings = buildFormWarningsAndFixes(
    session.poseAnalysis,
    session.movementId,
    session.detectedExercise?.movementStatus
  );

  const fetchModelCoaching = useCallback(
    async (labels: string[]) => {
      setIsLoadingCoaching(true);
      const result = await requestAdaptionCoaching(labels);
      setCoachingFeedback(result);
      setIsLoadingCoaching(false);
      onUpdateSession({
        ...session,
        coachingFeedback: result,
      });
    },
    [session, onUpdateSession]
  );

  // Send detected movement labels ONLY (never video) to the trained Adaption model
  useEffect(() => {
    const labels = session.poseAnalysis?.observationLabels;
    if (!labels || labels.length === 0) return;

    if (session.coachingFeedback) {
      setCoachingFeedback(session.coachingFeedback);
      return;
    }

    if (fetchedSessionIdRef.current === session.id) return;
    fetchedSessionIdRef.current = session.id;
    fetchModelCoaching(labels);
  }, [session.id, session.poseAnalysis, session.coachingFeedback, fetchModelCoaching]);

  // Sync live video playback speed & play/pause
  useEffect(() => {
    if (!hasLiveVideo || !videoRef.current) return;
    videoRef.current.playbackRate = speed;
    if (isPlaying) {
      videoRef.current.play().catch(() => {});
    } else {
      videoRef.current.pause();
    }
  }, [hasLiveVideo, speed, isPlaying]);

  // Real extracted MediaPipe skeleton replay (for saved sessions without raw video)
  // OR sample demo animation ONLY when session.source === 'sample'.
  useEffect(() => {
    if (hasLiveVideo || (!hasRealPoseReplay && !isSampleDemo)) return;

    let rafId = 0;
    let lastTs = performance.now();
    let lastUiSync = 0;

    const replayFrames = session.replayPoseFrames ?? [];
    const maxReplayTime =
      hasRealPoseReplay && replayFrames.length > 0
        ? Math.max(0.5, replayFrames[replayFrames.length - 1].t)
        : Math.max(movement.cycleDurationSec, session.durationSec);

    const canvas = canvasRef.current;
    const syncCanvasSize = () => {
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(320, Math.round(rect.width * dpr));
      const h = Math.max(400, Math.round(rect.height * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
    };
    syncCanvasSize();
    const ro = typeof ResizeObserver !== 'undefined' && canvas ? new ResizeObserver(syncCanvasSize) : null;
    if (ro && canvas) ro.observe(canvas);

    const drawFrame = (now: number) => {
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;

      if (isPlaying) {
        sampleTimeRef.current = (sampleTimeRef.current + dt * speed) % maxReplayTime;
      }

      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          if (hasRealPoseReplay && replayFrames.length > 0) {
            const smoothFrame = interpolatePoseFrames(replayFrames, sampleTimeRef.current);
            drawRecordedPoseFrame(ctx, canvas.width, canvas.height, smoothFrame, {
              showGuides: showOverlay,
              color: '#4ADE80',
            });
            if (now - lastUiSync > 90) {
              lastUiSync = now;
              setCurrentTime(sampleTimeRef.current);
              setActivePhaseLabel('Your extracted MediaPipe skeleton');
              setAngleReadout(`${sampleTimeRef.current.toFixed(1)}s / ${maxReplayTime.toFixed(1)}s`);
            }
          } else {
            const offset = session.sampleStartOffsetSec ?? 0;
            const info = drawSampleMovementFrame(
              ctx,
              canvas.width,
              canvas.height,
              session.movementId,
              offset + sampleTimeRef.current,
              {
                showGuides: showOverlay,
                showKinematics: showOverlay,
              }
            );
            if (now - lastUiSync > 90) {
              lastUiSync = now;
              setCurrentTime(sampleTimeRef.current);
              setActivePhaseLabel(`Sample demo · ${info.phaseLabel}`);
              setAngleReadout(`${info.keyAngleLabel} ${info.keyAngleDeg}°`);
            }
          }
        }
      }

      rafId = requestAnimationFrame(drawFrame);
    };

    rafId = requestAnimationFrame(drawFrame);
    return () => {
      cancelAnimationFrame(rafId);
      ro?.disconnect();
    };
  }, [hasLiveVideo, hasRealPoseReplay, isSampleDemo, isPlaying, speed, showOverlay, session, movement.cycleDurationSec]);

  // Separate Reference Form Guide skeleton loop (explicitly toggled by user)
  useEffect(() => {
    if (!showReferenceForm) return;
    let rafId = 0;
    let lastTs = performance.now();
    let clock = 0;

    const renderRef = (now: number) => {
      const dt = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;
      if (isPlaying) {
        clock += dt * speed;
      }
      const canvas = refCanvasRef.current;
      if (canvas) {
        const rect = canvas.getBoundingClientRect();
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const w = Math.max(240, Math.round(rect.width * dpr));
        const h = Math.max(300, Math.round(rect.height * dpr));
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w;
          canvas.height = h;
        }
        const ctx = canvas.getContext('2d');
        if (ctx) {
          drawSampleMovementFrame(ctx, canvas.width, canvas.height, session.movementId, clock, {
            showGuides: true,
            showKinematics: true,
          });
        }
      }
      rafId = requestAnimationFrame(renderRef);
    };
    rafId = requestAnimationFrame(renderRef);
    return () => cancelAnimationFrame(rafId);
  }, [showReferenceForm, isPlaying, speed, session.movementId]);

  const effectiveDuration = Math.max(1, hasLiveVideo ? videoDuration : Math.max(movement.cycleDurationSec, session.durationSec));

  const seekTo = (timeSec: number) => {
    const clamped = Math.max(0, Math.min(effectiveDuration, timeSec));
    setCurrentTime(clamped);
    if (hasLiveVideo && videoRef.current) {
      videoRef.current.currentTime = clamped;
    } else {
      sampleTimeRef.current = clamped;
    }
  };

  const stepFrame = (dir: -1 | 1) => {
    setIsPlaying(false);
    seekTo(currentTime + dir * 0.08);
  };

  const handleReplay = () => {
    seekTo(0);
    setIsPlaying(true);
    if (hasLiveVideo && videoRef.current) {
      videoRef.current.play().catch(() => {});
    }
  };

  const jumpToPhase = (atProgress: number) => {
    setIsPlaying(false);
    const cycleTarget = atProgress * (hasLiveVideo ? effectiveDuration : movement.cycleDurationSec);
    seekTo(cycleTarget);
  };

  const setCueStatus = (checkpointId: string, nextStatus: CueReviewStatus) => {
    const current = session.cueStatuses[checkpointId] ?? 'unchecked';
    const toggled: CueReviewStatus = current === nextStatus ? 'unchecked' : nextStatus;
    onUpdateSession({
      ...session,
      cueStatuses: {
        ...session.cueStatuses,
        [checkpointId]: toggled,
      },
    });
  };

  const handleNotesChange = (notes: string) => {
    onUpdateSession({
      ...session,
      notes,
    });
  };

  const handleSaveAck = () => {
    onUpdateSession(session);
    setSavedToast(true);
    window.setTimeout(() => setSavedToast(false), 2200);
  };

  const handleDiscomfortLevel = (level: DiscomfortLevel) => {
    onUpdateSession({
      ...session,
      discomfortReport: {
        level,
        symptoms: session.discomfortReport?.symptoms ?? [],
        notes: session.discomfortReport?.notes ?? '',
        reportedAt: new Date().toISOString(),
      },
    });
  };

  const toggleSymptom = (symptom: string) => {
    const current = session.discomfortReport?.symptoms ?? [];
    const next = current.includes(symptom)
      ? current.filter((s) => s !== symptom)
      : [...current, symptom];
    onUpdateSession({
      ...session,
      discomfortReport: {
        level: session.discomfortReport?.level ?? 'mild',
        symptoms: next,
        notes: session.discomfortReport?.notes ?? '',
        reportedAt: new Date().toISOString(),
      },
    });
  };

  const focusCount = Object.values(session.cueStatuses).filter((s) => s === 'focus').length;
  const solidCount = Object.values(session.cueStatuses).filter((s) => s === 'solid').length;

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-4 sm:pt-7 pb-14">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onRecordAgain}
            className="min-h-[44px] min-w-[44px] -ml-2 rounded-xl inline-flex items-center justify-center text-[#525E6C] hover:text-[#11161C] hover:bg-white transition-colors"
            aria-label="Back to camera setup"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <h1 className="font-display text-xl sm:text-2xl font-semibold text-[#11161C] tracking-tight truncate">
              {movement.name} coaching review
            </h1>
            <p className="text-xs text-[#525E6C] tabular-nums">
              {session.source === 'camera'
                ? 'Recorded clip'
                : session.source === 'upload'
                ? 'Uploaded clip'
                : 'Sample clip'}{' '}
              · {session.durationSec.toFixed(1)}s ·{' '}
              {session.source === 'upload'
                ? 'Browser-local analysis'
                : `Camera ${session.cameraSteadinessLabel.toLowerCase()} (${session.stabilityPercent}%)`}
              {session.detectedExercise?.status === 'detected'
                ? ` · Auto-detected (${session.detectedExercise.confidencePercent}% conf.)`
                : ''}
              {typeof session.repetitions === 'number' && session.repetitions > 0
                ? ` · ~${session.repetitions} rep${session.repetitions === 1 ? '' : 's'}`
                : ''}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onRecordAgain}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-[#E84A27] hover:bg-[#CF3D1D] text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-4 h-4" aria-hidden="true" />
            <span>Record Another Rep</span>
          </button>
        </div>
      </div>

      {/* Main 2-column Review Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT: Interactive Slow-Mo Playback Viewport */}
        <div className="lg:col-span-6 space-y-4">
          <div className="rounded-3xl overflow-hidden bg-[#0E1114] border border-[#1E242B]">
            <div className="relative aspect-[3/4] sm:aspect-[4/4.5] max-h-[62vh] w-full bg-[#0E1114]">
              {hasLiveVideo ? (
                <video
                  ref={videoRef}
                  src={session.videoUrl}
                  loop
                  playsInline
                  muted
                  onLoadedMetadata={(e) => {
                    const dur = e.currentTarget.duration;
                    if (Number.isFinite(dur) && dur > 0) {
                      setVideoDuration(dur);
                    }
                  }}
                  onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
                  className={`w-full h-full ${
                    session.source === 'upload' ? 'object-contain bg-[#0E1114]' : 'object-cover'
                  }`}
                />
              ) : hasRealPoseReplay || isSampleDemo ? (
                <canvas
                  ref={canvasRef}
                  className="w-full h-full block"
                  aria-label={
                    hasRealPoseReplay
                      ? `Real extracted MediaPipe skeleton replay of ${movement.name}`
                      : `Sample demo clip of ${movement.name}`
                  }
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center text-white/80 space-y-3">
                  <ShieldCheck className="w-8 h-8 text-[#4ADE80]" aria-hidden="true" />
                  <p className="text-sm font-semibold text-white">
                    Raw video is not saved for privacy
                  </p>
                  <p className="text-xs text-white/65 max-w-xs leading-relaxed">
                    This earlier session was recorded before compact MediaPipe skeleton replay was enabled. All real metrics and observations below are from your session. Re-record to replay your extracted skeleton.
                  </p>
                  <button
                    type="button"
                    onClick={() => setShowReferenceForm(true)}
                    className="min-h-[38px] px-4 py-1.5 rounded-xl bg-[#E84A27] hover:bg-[#CF3D1D] text-white text-xs font-semibold transition-colors"
                  >
                    Show Reference Form Skeleton
                  </button>
                </div>
              )}

              {/* Optional alignment grid overlay on live video */}
              {hasLiveVideo && showOverlay && (
                <svg
                  viewBox="0 0 360 480"
                  preserveAspectRatio="none"
                  className="pointer-events-none absolute inset-0 w-full h-full"
                  aria-hidden="true"
                >
                  <line x1="180" y1="24" x2="180" y2="456" stroke="rgba(232,74,39,0.65)" strokeWidth="1.2" strokeDasharray="5 5" />
                  <line x1="24" y1="160" x2="336" y2="160" stroke="rgba(255,255,255,0.22)" strokeWidth="1" />
                  <line x1="24" y1="260" x2="336" y2="260" stroke="rgba(255,255,255,0.22)" strokeWidth="1" />
                  <line x1="24" y1="360" x2="336" y2="360" stroke="rgba(255,255,255,0.22)" strokeWidth="1" />
                </svg>
              )}

              {/* Subtle playback top overlay */}
              <div className="absolute top-0 inset-x-0 px-4 pt-3 pb-7 bg-gradient-to-b from-black/70 to-transparent flex items-center justify-between text-xs text-white">
                <span className="font-medium">
                  {hasLiveVideo ? 'Slow-motion review' : `Phase: ${activePhaseLabel}`}
                </span>
                <span className="font-mono tabular-nums text-white/85">
                  {hasLiveVideo
                    ? `${currentTime.toFixed(1)}s / ${effectiveDuration.toFixed(1)}s`
                    : angleReadout}
                </span>
              </div>
            </div>

            {/* Scrubber & Playback Controls */}
            <div className="p-4 bg-[#12161B] border-t border-white/10 space-y-3">
              <div>
                <input
                  type="range"
                  min={0}
                  max={effectiveDuration}
                  step={0.02}
                  value={Math.min(currentTime, effectiveDuration)}
                  onChange={(e) => {
                    setIsPlaying(false);
                    seekTo(parseFloat(e.target.value));
                  }}
                  aria-label="Scrub movement timeline"
                  className="w-full accent-[#E84A27] h-2 bg-white/15 rounded-lg cursor-pointer"
                />
                <div className="mt-1.5 flex items-center justify-between text-[11px] font-mono text-white/65 tabular-nums">
                  <span>{currentTime.toFixed(1)}s</span>
                  <span>{effectiveDuration.toFixed(1)}s</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                {/* Transport controls */}
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => stepFrame(-1)}
                    className="min-h-[44px] min-w-[44px] rounded-xl bg-white/8 hover:bg-white/15 text-white flex items-center justify-center transition-colors"
                    aria-label="Step back one frame"
                  >
                    <SkipBack className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsPlaying((p) => !p)}
                    className="min-h-[44px] px-4 rounded-xl bg-white text-[#11161C] hover:bg-white/90 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                  >
                    {isPlaying ? (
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
                    onClick={() => stepFrame(1)}
                    className="min-h-[44px] min-w-[44px] rounded-xl bg-white/8 hover:bg-white/15 text-white flex items-center justify-center transition-colors"
                    aria-label="Step forward one frame"
                  >
                    <SkipForward className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={handleReplay}
                    className="min-h-[44px] px-3 rounded-xl bg-white/10 hover:bg-white/18 text-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                    aria-label="Replay clip from start"
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Replay</span>
                  </button>
                </div>

                {/* Speed & Guide Overlay */}
                <div className="flex items-center gap-1.5">
                  <div className="inline-flex items-center p-0.5 rounded-xl bg-white/8" role="group" aria-label="Playback speed">
                    {SPEEDS.map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setSpeed(s)}
                        className={`min-h-[38px] px-2.5 rounded-lg font-mono text-xs tabular-nums transition-colors ${
                          speed === s
                            ? 'bg-[#E84A27] text-white font-semibold'
                            : 'text-white/75 hover:text-white'
                        }`}
                      >
                        {s}×
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowOverlay((v) => !v)}
                    aria-pressed={showOverlay}
                    aria-label="Toggle alignment overlay"
                    className={`min-h-[42px] min-w-[42px] rounded-xl flex items-center justify-center transition-colors ${
                      showOverlay
                        ? 'bg-white/18 text-white'
                        : 'bg-white/8 text-white/60 hover:text-white'
                    }`}
                  >
                    <Grid className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Side-by-side Correct Form Reference Skeleton Toggle */}
          <div className="rounded-2xl bg-white border border-[#E4E8ED] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-sm font-semibold text-[#11161C]">
                  Correct form reference skeleton
                </h2>
                <p className="text-xs text-[#525E6C]">
                  Separate technique guide — never mixed with your real MediaPipe extraction.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowReferenceForm((v) => !v)}
                className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold transition-colors ${
                  showReferenceForm
                    ? 'bg-[#11161C] text-white'
                    : 'bg-[#F2F4F7] hover:bg-[#E6EAEF] text-[#11161C]'
                }`}
              >
                {showReferenceForm ? 'Hide reference' : 'Compare correct form'}
              </button>
            </div>
            {showReferenceForm && (
              <div className="rounded-2xl overflow-hidden bg-[#0E1114] border border-[#1E242B]">
                <div className="px-3 py-2 bg-black/50 text-[11px] font-medium text-white/85 flex items-center justify-between">
                  <span>Reference guide: {movement.name}</span>
                  <span className="text-[#4ADE80]">Correct-form example</span>
                </div>
                <canvas
                  ref={refCanvasRef}
                  className="w-full aspect-[4/3] block"
                  aria-label={`Correct form reference skeleton for ${movement.name}`}
                />
              </div>
            )}
          </div>

          {/* Clickable Phase Jump Bar */}
          <section
            aria-label="Movement phase checkpoints"
            className="rounded-2xl bg-white border border-[#E4E8ED] p-4 sm:p-5"
          >
            <h2 className="font-display text-sm font-semibold text-[#11161C] mb-3">
              Jump to phase
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {movement.phases.map((phase) => (
                <button
                  key={phase.id}
                  type="button"
                  onClick={() => jumpToPhase(phase.atProgress)}
                  className="min-h-[44px] px-3 py-2 rounded-xl bg-[#F3F5F7] hover:bg-[#E7EBF0] text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#11161C]"
                >
                  <span className="block text-xs font-semibold text-[#11161C] truncate">
                    {phase.label}
                  </span>
                </button>
              ))}
            </div>
          </section>
        </div>

        {/* RIGHT: Coaching Cues, Self-Check & Practice Drill */}
        <div className="lg:col-span-6 space-y-5">
          {/* Trained Adaption Model Coaching Card (sends observation labels only, never video) */}
          {session.poseAnalysis && session.poseAnalysis.observationLabels.length > 0 && (
            <section className="rounded-2xl bg-white border border-[#E4E8ED] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#E84A27] shrink-0" aria-hidden="true" />
                  <h2 className="font-display text-base font-semibold text-[#11161C]">
                    Coaching feedback
                  </h2>
                </div>

                {isLoadingCoaching ? (
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#525E6C]">
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    <span>Querying Adaption model…</span>
                  </span>
                ) : coachingFeedback ? (
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                      coachingFeedback.source === 'model'
                        ? 'bg-[#DCFCE7] text-[#166534]'
                        : 'bg-[#FEF3C7] text-[#92400E]'
                    }`}
                  >
                    {coachingFeedback.source === 'model'
                      ? 'Trained Adaption model'
                      : 'Reviewed fallback'}
                  </span>
                ) : null}
              </div>

              {/* Observation labels sent (labels only, no video) */}
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#525E6C] mr-1">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#157F55]" aria-hidden="true" />
                  <span>Labels sent (no video):</span>
                </span>
                {session.poseAnalysis.observationLabels.map((label) => (
                  <code
                    key={label}
                    className="px-2 py-0.5 rounded-md bg-[#F2F4F7] border border-[#E4E8ED] text-[11px] font-mono text-[#11161C]"
                  >
                    {label}
                  </code>
                ))}
              </div>

              {isLoadingCoaching && !coachingFeedback ? (
                <div className="rounded-xl bg-[#F7F8FA] border border-[#E4E8ED] p-4 text-xs text-[#525E6C]">
                  Sending detected movement labels to our trained Adaption model…
                </div>
              ) : coachingFeedback ? (
                <div className="space-y-3">
                  <div className="rounded-xl bg-[#F7F8FA] border border-[#E4E8ED] p-3.5 space-y-2.5">
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-[#525E6C]">
                        Summary
                      </p>
                      <p className="mt-0.5 text-sm text-[#11161C] leading-relaxed">
                        {coachingFeedback.response.summary}
                      </p>
                    </div>
                    <div className="pt-2 border-t border-[#E4E8ED]">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-[#525E6C]">
                        Tip
                      </p>
                      <p className="mt-0.5 text-sm text-[#11161C] leading-relaxed">
                        {coachingFeedback.response.tip}
                      </p>
                    </div>
                    <div className="pt-2 border-t border-[#E4E8ED]">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-[#E84A27]">
                        Exercise
                      </p>
                      <p className="mt-0.5 text-sm text-[#11161C] leading-relaxed">
                        {coachingFeedback.response.exercise}
                      </p>
                    </div>
                  </div>

                  {coachingFeedback.source === 'fallback' && (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#525E6C]">
                      <span>
                        Showing reviewed fallback coaching ({coachingFeedback.fallbackReason})
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          fetchModelCoaching(session.poseAnalysis!.observationLabels)
                        }
                        disabled={isLoadingCoaching}
                        className="min-h-[34px] px-3 py-1 rounded-lg bg-[#F2F4F7] hover:bg-[#E5E9EF] text-[#11161C] font-medium inline-flex items-center gap-1.5 transition-colors disabled:opacity-50"
                      >
                        <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Retry Model</span>
                      </button>
                    </div>
                  )}
                </div>
              ) : null}
            </section>
          )}

          {/* Pose & Jump-Landing Observations Card (computed in-browser; observations + confidence only) */}
          {session.poseAnalysis && (
            <section className="rounded-2xl bg-white border border-[#E4E8ED] p-5 space-y-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="font-display text-base font-semibold text-[#11161C]">
                  Landing movement observations
                </h2>
                <span className="text-xs font-medium text-[#525E6C] tabular-nums">
                  {session.poseAnalysis.sourceLabel} · {session.poseAnalysis.avgConfidencePercent}% confidence
                </span>
              </div>

              <p className="text-sm text-[#11161C] leading-relaxed">
                {session.poseAnalysis.summary}
              </p>

              <dl className="grid grid-cols-3 gap-3 pt-3 border-t border-[#ECEFF3]">
                <div>
                  <dt className="text-xs text-[#525E6C]">Landing frames</dt>
                  <dd className="mt-1 font-display text-base font-semibold text-[#11161C] tabular-nums">
                    {session.poseAnalysis.landingFramesAnalyzed}
                  </dd>
                  <dd className="text-xs text-[#525E6C]">Clear frames used</dd>
                </div>
                <div>
                  <dt className="text-xs text-[#525E6C]">Filtered out</dt>
                  <dd className="mt-1 font-display text-base font-semibold text-[#11161C] tabular-nums">
                    {session.poseAnalysis.ignoredLowConfidenceFrames}
                  </dd>
                  <dd className="text-xs text-[#525E6C]">Low-conf ignored</dd>
                </div>
                <div>
                  <dt className="text-xs text-[#525E6C]">Tracking conf</dt>
                  <dd className="mt-1 font-display text-base font-semibold text-[#11161C] tabular-nums">
                    {session.poseAnalysis.avgConfidencePercent}%
                  </dd>
                  <dd className="text-xs text-[#525E6C]">Avg clear frame</dd>
                </div>
              </dl>

              {session.poseAnalysis.hasLowerBodyData && (
                <div className="space-y-3 pt-3 border-t border-[#ECEFF3]">
                  {session.poseAnalysis.kneeBendCheck && (
                    <div className="rounded-xl bg-[#F7F8FA] border border-[#E4E8ED] p-3.5">
                      <div className="flex items-baseline justify-between gap-2">
                        <h3 className="text-xs font-semibold text-[#525E6C] uppercase tracking-wide">
                          {session.poseAnalysis.kneeBendCheck.label}
                        </h3>
                        <span className="text-xs font-semibold text-[#11161C]">
                          {session.poseAnalysis.kneeBendCheck.status}
                        </span>
                      </div>
                      <p className="mt-1 text-xs sm:text-sm text-[#11161C] leading-relaxed">
                        {session.poseAnalysis.kneeBendCheck.explanation}
                      </p>
                    </div>
                  )}

                  {session.poseAnalysis.inwardKneeCheck && (
                    <div className="rounded-xl bg-[#F7F8FA] border border-[#E4E8ED] p-3.5">
                      <div className="flex items-baseline justify-between gap-2">
                        <h3 className="text-xs font-semibold text-[#525E6C] uppercase tracking-wide">
                          {session.poseAnalysis.inwardKneeCheck.label}
                        </h3>
                        <span className="text-xs font-semibold text-[#11161C]">
                          {session.poseAnalysis.inwardKneeCheck.status}
                        </span>
                      </div>
                      <p className="mt-1 text-xs sm:text-sm text-[#11161C] leading-relaxed">
                        {session.poseAnalysis.inwardKneeCheck.explanation}
                      </p>
                    </div>
                  )}
                </div>
              )}

              <p className="text-[11px] text-[#525E6C] leading-relaxed">
                Movement observations and pose tracking confidence only — does not calculate injury risk or diagnose any injury.
              </p>
            </section>
          )}

          {/* Capture Quality Summary (Real measured metrics, no fake AI scores) */}
          <section className="rounded-2xl bg-white border border-[#E4E8ED] p-5">
            <h2 className="font-display text-base font-semibold text-[#11161C]">
              Clip overview
            </h2>
            <dl className="mt-3 grid grid-cols-3 gap-3 pt-3 border-t border-[#ECEFF3]">
              <div>
                <dt className="text-xs text-[#525E6C]">Camera steadiness</dt>
                <dd className="mt-1 font-display text-base sm:text-lg font-semibold text-[#11161C] tabular-nums">
                  {session.stabilityPercent}%
                </dd>
                <dd className="text-xs text-[#525E6C]">{session.cameraSteadinessLabel}</dd>
              </div>
              <div>
                <dt className="text-xs text-[#525E6C]">Clip length</dt>
                <dd className="mt-1 font-display text-base sm:text-lg font-semibold text-[#11161C] tabular-nums">
                  {session.durationSec.toFixed(1)}s
                </dd>
                <dd className="text-xs text-[#525E6C]">{movement.recommendedAngle}</dd>
              </div>
              <div>
                <dt className="text-xs text-[#525E6C]">Self-check</dt>
                <dd className="mt-1 font-display text-base sm:text-lg font-semibold text-[#11161C] tabular-nums">
                  {solidCount + focusCount}/{movement.checkpoints.length}
                </dd>
                <dd className="text-xs text-[#525E6C]">
                  {focusCount > 0 ? `${focusCount} to focus on` : 'Cues reviewed'}
                </dd>
              </div>
            </dl>
          </section>

          {/* Interactive Movement Coaching Checkpoints */}
          <section className="rounded-2xl bg-white border border-[#E4E8ED] p-5 sm:p-6">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="font-display text-lg font-semibold text-[#11161C]">
                Coaching cues to check
              </h2>
              <span className="text-xs text-[#525E6C]">Pause video at key phases</span>
            </div>

            <div className="mt-4 divide-y divide-[#ECEFF3]">
              {movement.checkpoints.map((cp, index) => {
                const status = session.cueStatuses[cp.id] ?? 'unchecked';
                return (
                  <div key={cp.id} className="py-4 first:pt-1 last:pb-1">
                    <h3 className="text-sm font-semibold text-[#11161C]">
                      {index + 1}. {cp.title}
                    </h3>
                    <p className="mt-1 text-sm text-[#525E6C] leading-relaxed">
                      <span className="font-medium text-[#11161C]">Look for:</span> {cp.lookFor}
                    </p>
                    <p className="mt-1.5 text-sm text-[#11161C] leading-relaxed">
                      <span className="font-medium text-[#E84A27]">Try next rep:</span> {cp.cue}
                    </p>

                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setCueStatus(cp.id, 'solid')}
                        aria-pressed={status === 'solid'}
                        className={`min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 border transition-colors ${
                          status === 'solid'
                            ? 'bg-[#157F55] text-white border-[#157F55]'
                            : 'bg-white text-[#11161C] border-[#DCE1E8] hover:bg-[#F4F6F8]'
                        }`}
                      >
                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Looks solid</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setCueStatus(cp.id, 'focus')}
                        aria-pressed={status === 'focus'}
                        className={`min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 border transition-colors ${
                          status === 'focus'
                            ? 'bg-[#11161C] text-white border-[#11161C]'
                            : 'bg-white text-[#11161C] border-[#DCE1E8] hover:bg-[#F4F6F8]'
                        }`}
                      >
                        <Target className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Practice next</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Practice Drill & Notes */}
          <section className="rounded-2xl bg-white border border-[#E4E8ED] p-5 sm:p-6 space-y-4">
            <div>
              <p className="text-xs font-medium text-[#525E6C]">Recommended practice drill</p>
              <h2 className="mt-0.5 font-display text-base font-semibold text-[#11161C]">
                {movement.practiceDrill.title}
              </h2>
              <p className="mt-1 text-sm text-[#525E6C] leading-relaxed">
                {movement.practiceDrill.description}
              </p>
            </div>

            <div className="pt-4 border-t border-[#ECEFF3]">
              <label
                htmlFor="session-note"
                className="block text-xs font-semibold text-[#11161C] mb-1.5"
              >
                Personal coaching note (saved locally)
              </label>
              <textarea
                id="session-note"
                rows={2}
                value={session.notes}
                onChange={(e) => handleNotesChange(e.target.value)}
                placeholder="e.g., Slow down the first half of the descent on the next set…"
                className="w-full rounded-xl border border-[#DCE1E8] bg-[#F9FAFB] px-3.5 py-2.5 text-sm text-[#11161C] placeholder:text-[#7D8998] focus:bg-white focus:border-[#11161C] focus:outline-none"
              />

              <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={handleSaveAck}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-[#11161C] hover:bg-[#242C36] text-white text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap"
                >
                  <BookmarkCheck className="w-4 h-4" aria-hidden="true" />
                  <span>{savedToast ? 'Saved to Sessions' : 'Save Note'}</span>
                </button>

                <button
                  type="button"
                  onClick={onChangeMovement}
                  className="min-h-[44px] px-3.5 py-2 rounded-xl text-sm font-medium text-[#525E6C] hover:text-[#11161C] transition-colors whitespace-nowrap"
                >
                  Switch movement
                </button>
              </div>
            </div>
          </section>

          {/* Health Profile / Recovery Plan Safety Check */}
          {safetyCheck.status !== 'permitted' && (
            <div
              role="alert"
              className={`rounded-2xl border p-4 text-xs sm:text-sm space-y-1 ${
                safetyCheck.status === 'restricted'
                  ? 'bg-[#FEF3F2] border-[#FECDCA] text-[#B42318]'
                  : 'bg-[#FFF8F1] border-[#FED7AA] text-[#9A3412]'
              }`}
            >
              <p className="font-semibold">{safetyCheck.headline}</p>
              {safetyCheck.reasons.map((r) => (
                <p key={r} className="leading-relaxed">{r}</p>
              ))}
              <p className="font-medium pt-0.5">{safetyCheck.recommendedAction}</p>
            </div>
          )}

          {/* Post-exercise Discomfort Check */}
          <section className="rounded-2xl bg-white border border-[#E4E8ED] p-5 space-y-3">
            <div>
              <h2 className="font-display text-sm font-semibold text-[#11161C]">
                Post-exercise discomfort check (optional)
              </h2>
              <p className="text-xs text-[#525E6C] mt-0.5">
                Saved privately with this session. Never push through pain.
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              {(['none', 'mild', 'moderate', 'severe'] as DiscomfortLevel[]).map((lvl) => {
                const active = (session.discomfortReport?.level ?? 'none') === lvl;
                return (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => handleDiscomfortLevel(lvl)}
                    className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold capitalize border transition-colors ${
                      active
                        ? lvl === 'severe' || lvl === 'moderate'
                          ? 'bg-[#B42318] text-white border-[#B42318]'
                          : 'bg-[#11161C] text-white border-[#11161C]'
                        : 'bg-[#F3F5F7] text-[#11161C] border-transparent hover:bg-[#E6EAEF]'
                    }`}
                  >
                    {lvl}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap gap-1.5">
              {CONCERNING_SYMPTOMS.map((symptom) => {
                const checked = session.discomfortReport?.symptoms?.includes(symptom) ?? false;
                return (
                  <button
                    key={symptom}
                    type="button"
                    onClick={() => toggleSymptom(symptom)}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-medium border transition-colors ${
                      checked
                        ? 'bg-[#FEF3F2] border-[#FECDCA] text-[#B42318]'
                        : 'bg-white border-[#E4E8ED] text-[#525E6C] hover:text-[#11161C]'
                    }`}
                  >
                    {symptom}
                  </button>
                );
              })}
            </div>

            {discomfortGuidance.severity !== 'ok' && (
              <div
                role="alert"
                className={`rounded-xl border p-3 text-xs leading-relaxed ${
                  discomfortGuidance.severity === 'urgent' ||
                  discomfortGuidance.severity === 'stop'
                    ? 'bg-[#FEF3F2] border-[#FECDCA] text-[#B42318]'
                    : 'bg-[#FFF8F1] border-[#FED7AA] text-[#9A3412]'
                }`}
              >
                <p className="font-semibold">{discomfortGuidance.title}</p>
                <p className="mt-0.5">{discomfortGuidance.message}</p>
              </div>
            )}
          </section>

          {/* Real MediaPipe Form Warnings & How to Do It Right */}
          <section
            aria-label="Form warnings and corrective guidance"
            className="rounded-2xl bg-white border border-[#E4E8ED] p-5 space-y-3"
          >
            <div>
              <h2 className="font-display text-sm font-semibold text-[#11161C]">
                Form warnings & how to do it right
              </h2>
              <p className="text-xs text-[#525E6C] mt-0.5">
                Generated directly from your extracted MediaPipe pose analysis (not mock data).
              </p>
            </div>
            <div className="space-y-2.5">
              {formWarnings.map((w) => (
                <div
                  key={w.title}
                  className={`rounded-xl border p-3.5 text-xs space-y-1 ${
                    w.severity === 'warning'
                      ? 'bg-[#FFF8F1] border-[#FED7AA] text-[#9A3412]'
                      : w.severity === 'info'
                      ? 'bg-[#F0F6FF] border-[#BFDBFE] text-[#1E3A8A]'
                      : 'bg-[#ECFDF3] border-[#ABEFC6] text-[#065F46]'
                  }`}
                >
                  <p className="font-semibold">{w.title}</p>
                  <p className="leading-relaxed">
                    <strong>Right way:</strong> {w.fix}
                  </p>
                </div>
              ))}
            </div>
          </section>

          {/* Non-Medical Disclaimer */}
          <div className="rounded-2xl bg-[#F0F2F5] border border-[#E2E6EC] p-4 flex items-start gap-3 text-xs text-[#525E6C] leading-relaxed">
            <ShieldAlert className="w-4 h-4 text-[#525E6C] shrink-0 mt-0.5" aria-hidden="true" />
            <p>
              <strong className="font-semibold text-[#11161C]">Not medical advice or diagnosis.</strong>{' '}
              These movement cues support everyday exercise technique awareness only. They do not evaluate injuries or diagnose medical conditions. Stop immediately if you feel sharp pain and consult a qualified clinician.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
