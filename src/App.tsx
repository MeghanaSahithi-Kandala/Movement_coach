import { useEffect, useState } from 'react';
import { Compass, Camera, History } from 'lucide-react';
import { AppView, MovementId, PreviewSource, RecordedSession } from './types/coaching';
import { MovementPickerView } from './components/MovementPickerView';
import { CameraSetupView } from './components/CameraSetupView';
import { CoachingReviewView } from './components/CoachingReviewView';
import { SessionsView } from './components/SessionsView';
import { loadSavedSessions, saveSessionsList } from './utils/sessionStorage';

export default function App() {
  const [view, setView] = useState<AppView>('select');
  const [selectedMovementId, setSelectedMovementId] = useState<MovementId>('jump_landing');
  const [preferredSource, setPreferredSource] = useState<PreviewSource>('camera');
  const [sessions, setSessions] = useState<RecordedSession[]>(() => loadSavedSessions());
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);

  useEffect(() => {
    saveSessionsList(sessions);
  }, [sessions]);

  const activeSession = sessions.find((s) => s.id === activeSessionId) ?? null;

  const handleStartMovement = (movementId: MovementId, initialSource: PreviewSource = 'camera') => {
    setSelectedMovementId(movementId);
    setPreferredSource(initialSource);
    setView('capture');
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  };

  const handleRecordingComplete = (newSession: RecordedSession) => {
    setSessions((prev) => [newSession, ...prev]);
    setActiveSessionId(newSession.id);
    setView('review');
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  };

  const handleUpdateSession = (updated: RecordedSession) => {
    setSessions((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
  };

  const handleDeleteSession = (id: string) => {
    setSessions((prev) => {
      const target = prev.find((s) => s.id === id);
      if (target?.videoUrl) {
        URL.revokeObjectURL(target.videoUrl);
      }
      return prev.filter((s) => s.id !== id);
    });
    if (activeSessionId === id) {
      setActiveSessionId(null);
      setView('sessions');
    }
  };

  const handleOpenSession = (session: RecordedSession) => {
    setSelectedMovementId(session.movementId);
    setActiveSessionId(session.id);
    setView('review');
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  };

  const showMobileBottomNav = view === 'select' || view === 'sessions';

  return (
    <div className="min-h-screen flex flex-col bg-[#F7F8F9] text-[#11161C]">
      {/* Strict 3-Zone Top Bar (Compact 52px on mobile, clean 64px on desktop) */}
      <header className="sticky top-0 z-30 h-[52px] md:h-16 bg-[#F7F8F9]/90 backdrop-blur-md border-b border-[#E4E8ED]">
        <div className="max-w-6xl mx-auto h-full px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-8">
          {/* Zone 1: Single text wordmark */}
          <button
            type="button"
            onClick={() => setView('select')}
            className="font-display text-lg font-bold tracking-tight text-[#11161C] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E84A27] rounded-md"
          >
            Movement Coach
          </button>

          {/* Zone 2: Clean single-line text nav links */}
          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-[#525E6C]"
          >
            <button
              type="button"
              onClick={() => setView('select')}
              className={`py-1 transition-colors whitespace-nowrap shrink-0 hover:text-[#11161C] ${
                view === 'select'
                  ? 'text-[#11161C] underline underline-offset-8 decoration-2 decoration-[#E84A27]'
                  : ''
              }`}
            >
              Movements
            </button>
            <button
              type="button"
              onClick={() => setView('capture')}
              className={`py-1 transition-colors whitespace-nowrap shrink-0 hover:text-[#11161C] ${
                view === 'capture'
                  ? 'text-[#11161C] underline underline-offset-8 decoration-2 decoration-[#E84A27]'
                  : ''
              }`}
            >
              Camera Setup
            </button>
            <button
              type="button"
              onClick={() => setView('sessions')}
              className={`py-1 transition-colors whitespace-nowrap shrink-0 hover:text-[#11161C] ${
                view === 'sessions'
                  ? 'text-[#11161C] underline underline-offset-8 decoration-2 decoration-[#E84A27]'
                  : ''
              }`}
            >
              Sessions
            </button>
          </nav>

          {/* Zone 3: Single primary CTA */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => {
                setPreferredSource('camera');
                setView('capture');
              }}
              className="min-h-[38px] md:min-h-[40px] px-3.5 md:px-4 py-2 rounded-xl bg-[#11161C] hover:bg-[#242C36] text-white text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0"
            >
              Open Camera
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1">
        {view === 'select' && (
          <MovementPickerView
            selectedMovementId={selectedMovementId}
            onStartMovement={handleStartMovement}
          />
        )}

        {view === 'capture' && (
          <CameraSetupView
            movementId={selectedMovementId}
            source={preferredSource}
            onChangeSource={setPreferredSource}
            onChangeMovement={(id) => setSelectedMovementId(id)}
            onBack={() => setView('select')}
            onRecordingComplete={handleRecordingComplete}
          />
        )}

        {view === 'review' && activeSession && (
          <CoachingReviewView
            session={activeSession}
            onUpdateSession={handleUpdateSession}
            onRecordAgain={() => {
              setPreferredSource(activeSession.source);
              setView('capture');
            }}
            onChangeMovement={() => setView('select')}
          />
        )}

        {view === 'sessions' && (
          <SessionsView
            sessions={sessions}
            onOpenSession={handleOpenSession}
            onDeleteSession={handleDeleteSession}
            onStartNewMovement={(id) => handleStartMovement(id, 'camera')}
          />
        )}
      </main>

      {/* Mobile Bottom Tab Bar (Shown only on browsing views to keep sticky surface <= 15% and leave full thumb space for camera shutter) */}
      {showMobileBottomNav && (
        <nav
          aria-label="Mobile navigation"
          className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur-md border-t border-[#E4E8ED] pb-safe"
        >
          <div className="grid grid-cols-3 h-14 items-center">
            <button
              type="button"
              onClick={() => setView('select')}
              className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
                view === 'select' ? 'text-[#E84A27]' : 'text-[#525E6C]'
              }`}
            >
              <Compass className="w-5 h-5" aria-hidden="true" />
              <span>Movements</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setPreferredSource('camera');
                setView('capture');
              }}
              className="min-h-[48px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-[#525E6C] hover:text-[#11161C] transition-colors"
            >
              <Camera className="w-5 h-5" aria-hidden="true" />
              <span>Camera</span>
            </button>

            <button
              type="button"
              onClick={() => setView('sessions')}
              className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
                view === 'sessions' ? 'text-[#E84A27]' : 'text-[#525E6C]'
              }`}
            >
              <History className="w-5 h-5" aria-hidden="true" />
              <span>Sessions</span>
            </button>
          </div>
        </nav>
      )}
    </div>
  );
}
