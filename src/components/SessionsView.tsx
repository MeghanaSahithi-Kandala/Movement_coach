import { Trash2, Video, ArrowRight, History } from 'lucide-react';
import { getMovementById } from '../data/movements';
import { MovementId, RecordedSession } from '../types/coaching';

interface SessionsViewProps {
  sessions: RecordedSession[];
  onOpenSession: (session: RecordedSession) => void;
  onDeleteSession: (id: string) => void;
  onStartNewMovement: (movementId: MovementId) => void;
}

function formatSessionDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return 'Recent session';
  }
}

export function SessionsView({
  sessions,
  onOpenSession,
  onDeleteSession,
  onStartNewMovement,
}: SessionsViewProps) {
  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 sm:pt-10 pb-28 md:pb-14">
      <div className="flex flex-wrap items-end justify-between gap-4 pb-4 border-b border-[#E4E8ED]">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold text-[#11161C] tracking-tight">
            Practice sessions
          </h1>
          <p className="mt-1 text-sm text-[#525E6C]">
            Saved coaching notes and form checks stored locally on this device.
          </p>
        </div>
        <span className="text-xs text-[#525E6C] tabular-nums">
          {sessions.length} {sessions.length === 1 ? 'session' : 'sessions'}
        </span>
      </div>

      {sessions.length === 0 ? (
        <div className="mt-8 rounded-2xl bg-white border border-[#E4E8ED] p-8 sm:p-10 text-center">
          <div className="w-12 h-12 rounded-2xl bg-[#F2F4F7] text-[#525E6C] mx-auto flex items-center justify-center mb-4">
            <History className="w-5 h-5" aria-hidden="true" />
          </div>
          <h2 className="font-display text-lg font-semibold text-[#11161C]">
            No practice clips yet
          </h2>
          <p className="mt-1.5 text-sm text-[#525E6C] max-w-md mx-auto">
            Record a live movement clip or review a sample video to log your form cues and next-rep focus notes here.
          </p>
          <button
            type="button"
            onClick={() => onStartNewMovement('squat')}
            className="mt-5 min-h-[44px] px-5 py-2.5 rounded-xl bg-[#E84A27] hover:bg-[#CF3D1D] text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap"
          >
            <Video className="w-4 h-4" aria-hidden="true" />
            <span>Start a Movement Check</span>
          </button>
        </div>
      ) : (
        <div className="mt-5 divide-y divide-[#E4E8ED] rounded-2xl bg-white border border-[#E4E8ED] overflow-hidden">
          {sessions.map((session) => {
            const movement = getMovementById(session.movementId);
            const focusCues = movement.checkpoints.filter(
              (c) => session.cueStatuses[c.id] === 'focus'
            );

            return (
              <div
                key={session.id}
                className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-[#FAFBFD] transition-colors"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <h2 className="font-display text-base font-semibold text-[#11161C]">
                      {session.exerciseName || movement.name}
                      {session.detectedExercise && (
                        <span className="ml-2 text-[11px] font-medium text-[#157F55]">
                          {session.detectedExercise.status === 'detected'
                            ? `Detected (${session.detectedExercise.confidencePercent}%)`
                            : `MediaPipe: ${session.detectedExercise.exerciseName}`}
                        </span>
                      )}
                    </h2>
                    <span className="text-xs text-[#525E6C] tabular-nums">
                      {formatSessionDate(session.createdAt)} · {session.durationSec.toFixed(1)}s ·{' '}
                      {session.source === 'camera'
                        ? 'Live camera'
                        : session.source === 'upload'
                        ? 'Uploaded video'
                        : 'Sample video'}{' '}
                      · {session.stabilityPercent}% steady
                    </span>
                  </div>

                  {focusCues.length > 0 && (
                    <p className="mt-1.5 text-xs text-[#11161C]">
                      <span className="text-[#525E6C]">Focus next:</span>{' '}
                      {focusCues.map((c) => c.title).join(' · ')}
                    </p>
                  )}

                  {session.notes.trim() && (
                    <p className="mt-1.5 text-sm text-[#525E6C] line-clamp-2">
                      “{session.notes.trim()}”
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onOpenSession(session)}
                    className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#F2F4F7] hover:bg-[#E6EAEF] text-[#11161C] text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                  >
                    <span>Review</span>
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>

                  <button
                    type="button"
                    onClick={() => onDeleteSession(session.id)}
                    aria-label={`Delete ${movement.name} session`}
                    className="min-h-[44px] min-w-[44px] rounded-xl text-[#525E6C] hover:text-[#B42318] hover:bg-[#FEF3F2] flex items-center justify-center transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
