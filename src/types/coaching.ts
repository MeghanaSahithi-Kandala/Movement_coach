export type MovementId =
  | 'squat'
  | 'jump_landing'
  | 'lunge'
  | 'running'
  | 'general';

export type AppView = 'select' | 'capture' | 'review' | 'sessions';

export type PreviewSource = 'camera' | 'sample';

export type CueReviewStatus = 'unchecked' | 'solid' | 'focus';

export interface MovementPhase {
  id: string;
  label: string;
  /** Normalized progress within a single cycle (0 to 1) */
  atProgress: number;
  summary: string;
}

export interface CoachingCheckpoint {
  id: string;
  title: string;
  lookFor: string;
  cue: string;
}

export interface MovementDefinition {
  id: MovementId;
  name: string;
  shortName: string;
  tagline: string;
  recommendedAngle: string;
  framingDistance: string;
  clipLengthHint: string;
  imageUrl: string;
  imageAlt: string;
  cameraHeightTip: string;
  angleTip: string;
  framingGuideMode: 'front-angle' | 'side-profile' | 'front';
  cycleDurationSec: number;
  phases: MovementPhase[];
  checkpoints: CoachingCheckpoint[];
  practiceDrill: {
    title: string;
    description: string;
  };
}

export interface RecordedSession {
  id: string;
  movementId: MovementId;
  source: PreviewSource;
  createdAt: string;
  durationSec: number;
  stabilityPercent: number;
  cameraSteadinessLabel: 'Steady' | 'Slight movement' | 'Unsteady';
  /** Ephemeral object URL when recorded live in current session */
  videoUrl?: string;
  /** Duration of the recorded clip for sample playback */
  sampleStartOffsetSec?: number;
  cueStatuses: Record<string, CueReviewStatus>;
  notes: string;
}
