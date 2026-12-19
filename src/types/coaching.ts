export type MovementId =
  | 'squat'
  | 'jump_landing'
  | 'lunge'
  | 'running'
  | 'general';

export type AppView =
  | 'dashboard'
  | 'select'
  | 'capture'
  | 'review'
  | 'sessions'
  | 'recovery'
  | 'health'
  | 'profile';

export type HealthConditionCategory =
  | 'none'
  | 'fracture_recovery'
  | 'post_surgery'
  | 'knee_limitation'
  | 'wrist_limitation'
  | 'shoulder_limitation'
  | 'hip_limitation'
  | 'back_limitation'
  | 'balance_mobility'
  | 'other';

export type AffectedSide = 'left' | 'right' | 'both' | 'none';

export type RecoveryStage =
  | 'not_applicable'
  | 'acute'
  | 'early_recovery'
  | 'mid_recovery'
  | 'return_to_activity'
  | 'maintenance';

export type MedicalClearanceStatus =
  | 'not_specified'
  | 'cleared_full'
  | 'cleared_modified'
  | 'restricted_pending_clearance';

export type DiscomfortLevel = 'none' | 'mild' | 'moderate' | 'severe';

export interface HealthProfile {
  consentGiven: boolean;
  consentTimestamp?: string;
  age?: number;
  heightCm?: number;
  weightKg?: number;
  categories: HealthConditionCategory[];
  affectedBodyPart: string;
  affectedSide: AffectedSide;
  injuryOrSurgeryDate?: string;
  recoveryStage: RecoveryStage;
  mobilityLimitations: string;
  medicalClearanceStatus: MedicalClearanceStatus;
  approvedMovements: MovementId[];
  restrictedMovements: string[];
  professionalInstructions: string;
  updatedAt: string;
}

export interface RecoveryPlanItem {
  id: string;
  title: string;
  movementId?: MovementId;
  prescribedReps?: string;
  prescribedDuration?: string;
  notes?: string;
  completedCount: number;
  lastCompletedAt?: string;
}

export interface RecoveryPlan {
  exercises: RecoveryPlanItem[];
  permittedMovements: string[];
  restrictedMovements: string[];
  professionalInstructions: string;
  updatedAt: string;
}

export interface DiscomfortReport {
  level: DiscomfortLevel;
  bodyArea?: string;
  symptoms?: string[];
  notes?: string;
  reportedAt: string;
}

export type SessionCompletionStatus = 'completed' | 'incomplete';

export type ExerciseSelectionMode = 'auto' | 'manual';

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  createdAt: string;
  updatedAt: string;
  migratedLocalSessions?: boolean;
}

export interface ExerciseDetectionResult {
  movementId: MovementId;
  exerciseName: string;
  confidencePercent: number;
  status: 'detected' | 'unclear' | 'manual';
  movementStatus: string;
  message: string;
  framesEvaluated: number;
  estimatedReps?: number;
}

export type PreviewSource = 'camera' | 'upload' | 'sample';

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

export interface MovementObservationCheck {
  label: string;
  status: string;
  explanation: string;
}

export interface AdaptionCoachingResponse {
  summary: string;
  tip: string;
  exercise: string;
}

export interface CoachingFeedbackResult {
  source: 'model' | 'fallback';
  modelName?: string;
  fallbackReason?: string;
  observationsSent: string[];
  response: AdaptionCoachingResponse;
}

export interface PoseClipAnalysis {
  sourceLabel:
    | 'Live pose tracking'
    | 'Uploaded video pose tracking'
    | 'Sample demo clip';
  totalFrames: number;
  clearFramesUsed: number;
  ignoredLowConfidenceFrames: number;
  landingFramesAnalyzed: number;
  avgConfidencePercent: number;
  hasLowerBodyData: boolean;
  jumpDetected: boolean;
  peakLandingTimeSec?: number;
  kneeBendDeg?: number;
  leftKneeBendDeg?: number;
  rightKneeBendDeg?: number;
  kneeBendCheck?: MovementObservationCheck;
  inwardKneeCheck?: MovementObservationCheck;
  observationLabels: string[];
  summary: string;
}

export interface RecordedSession {
  id: string;
  /** Authenticated Firebase UID owner when synced to Firestore */
  uid?: string;
  movementId: MovementId;
  exerciseName?: string;
  source: PreviewSource;
  selectionMode?: ExerciseSelectionMode;
  detectedExercise?: ExerciseDetectionResult;
  repetitions?: number;
  completionStatus?: SessionCompletionStatus;
  createdAt: string;
  durationSec: number;
  stabilityPercent: number;
  cameraSteadinessLabel: 'Steady' | 'Slight movement' | 'Unsteady';
  /** Ephemeral object URL when recorded live in current session (NEVER uploaded or saved) */
  videoUrl?: string;
  /** Duration of the recorded clip for sample playback */
  sampleStartOffsetSec?: number;
  poseAnalysis?: PoseClipAnalysis;
  coachingFeedback?: CoachingFeedbackResult;
  discomfortReport?: DiscomfortReport;
  cueStatuses: Record<string, CueReviewStatus>;
  notes: string;
}
