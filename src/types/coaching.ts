export type MovementId =
  | 'squat'
  | 'jump_landing'
  | 'lunge'
  | 'running'
  | 'general';

export type AppView =
  | 'dashboard'
  | 'programs'
  | 'select'
  | 'capture'
  | 'review'
  | 'performance'
  | 'sessions'
  | 'recovery'
  | 'recovery_progress'
  | 'health'
  | 'profile';

export type GenderOption = 'male' | 'female' | 'prefer_not_to_say' | 'other';
export type FitnessExperience = 'beginner' | 'intermediate' | 'advanced';
export type FitnessGoal =
  | 'general_fitness'
  | 'strength'
  | 'fat_loss_conditioning'
  | 'muscle_endurance'
  | 'flexibility_mobility';
export type ActivityLevel = 'sedentary' | 'light' | 'moderate' | 'active';
export type EquipmentOption =
  | 'none'
  | 'dumbbells'
  | 'resistance_bands'
  | 'bench_chair'
  | 'pullup_bar'
  | 'full_gym';
export type ExerciseCategoryTag =
  | 'general_fitness'
  | 'strength'
  | 'fat_loss_conditioning'
  | 'muscle_endurance'
  | 'flexibility_mobility'
  | 'lower_body'
  | 'upper_body'
  | 'core'
  | 'male_oriented'
  | 'female_oriented'
  | 'beginner'
  | 'intermediate'
  | 'advanced';

export interface FitnessPreferences {
  gender: GenderOption;
  age?: number;
  heightCm?: number;
  weightKg?: number;
  experience: FitnessExperience;
  goal: FitnessGoal;
  activityLevel: ActivityLevel;
  preferredDurationMin: number;
  availableEquipment: EquipmentOption[];
  updatedAt: string;
}

export interface LibraryExercise {
  id: string;
  name: string;
  movementId?: MovementId;
  categories: ExerciseCategoryTag[];
  targetBodyArea: string;
  requiredEquipment: EquipmentOption[];
  difficulty: FitnessExperience;
  instructions: string;
  jointMovements: string[];
  mobilityRequired: string;
  muscleGroups: string[];
  contraindications: string[];
  prerequisites: string[];
  applicableRecoveryProtocols: string[];
  requiresProfessionalApproval: boolean;
  protocolSource: string;
  defaultSetsRange: [number, number];
  defaultRepsLabel: string;
  restSec: number;
}

export interface QualityComponents {
  consistency: number;
  control: number;
  range: number;
  symmetry: number;
  phaseCompletion: number;
}

export interface ExerciseQualityScore {
  status: 'scored' | 'insufficient_data';
  overallScore?: number;
  components?: QualityComponents;
  exerciseType: MovementId;
  reason?: string;
  note: string;
  leftRightSymmetryPct?: number;
}

export interface InjuryEntry {
  id: string;
  injuryType: string;
  affectedBodyPart: string;
  affectedSide: AffectedSide;
  injuryDate?: string;
  surgeryPerformed: boolean;
  surgeryType?: string;
  recoveryStage: RecoveryStage;
  symptoms: string[];
  mobilityLimitations: string;
  discomfortMovements: string[];
  restrictedMovements: string[];
  approvedMovements: string[];
  clearanceStatus: MedicalClearanceStatus;
  instructions: string;
}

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
  injuries?: InjuryEntry[];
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

export interface PhysioRoutineDay {
  id: string;
  day: string;
  focus: string;
  exercise: string;
  repsOrDuration: string;
  reminder: string;
  completed: boolean;
  completedAt?: string;
}

export interface PhysioAiPlan {
  problemDescription: string;
  generatedAt: string;
  modelName: string;
  summary: string;
  safetyWarning: string;
  redFlagsToStop: string[];
  dailyRoutine: PhysioRoutineDay[];
  dailyReminders: string[];
  weeklyMilestone: string;
  reminderTime?: string;
  remindersEnabled?: boolean;
}

export interface RecoveryPlan {
  exercises: RecoveryPlanItem[];
  permittedMovements: string[];
  restrictedMovements: string[];
  professionalInstructions: string;
  injuries?: InjuryEntry[];
  physioAiPlan?: PhysioAiPlan;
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

export interface CompactPoseFrame {
  t: number;
  /** Flat [x0, y0, v0, x1, y1, v1, ...] array for up to 33 MediaPipe landmarks (Firestore-safe, no nested arrays) */
  pts: number[];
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
  /** Compact real MediaPipe landmark snapshots for session replay (no raw video saved) */
  replayPoseFrames?: CompactPoseFrame[];
  qualityScore?: ExerciseQualityScore;
  setsCompleted?: number;
  weightKg?: number;
  difficulty?: 'easy' | 'moderate' | 'hard';
  coachingFeedback?: CoachingFeedbackResult;
  discomfortReport?: DiscomfortReport;
  cueStatuses: Record<string, CueReviewStatus>;
  notes: string;
}
