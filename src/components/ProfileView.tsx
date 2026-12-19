import { useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Database,
  LogOut,
  Save,
  ShieldCheck,
  User as UserIcon,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';

interface ProfileViewProps {
  localSessionCount: number;
  cloudSessionCount: number;
  onMigrateLocalSessions?: () => Promise<number>;
}

export function ProfileView({
  localSessionCount,
  cloudSessionCount,
  onMigrateLocalSessions,
}: ProfileViewProps) {
  const { user, profile, isConfigured, logout, updateDisplayName } = useAuth();
  const [displayName, setDisplayName] = useState(
    profile?.displayName || user?.displayName || ''
  );
  const [saving, setSaving] = useState(false);
  const [migrating, setMigrating] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const handleSaveName = async (e: FormEvent) => {
    e.preventDefault();
    if (!displayName.trim()) {
      setError('Display name cannot be empty.');
      return;
    }
    setSaving(true);
    setError('');
    setMessage('');
    try {
      await updateDisplayName(displayName.trim());
      setMessage('Profile updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update profile.');
    } finally {
      setSaving(false);
    }
  };

  const handleMigrate = async () => {
    if (!onMigrateLocalSessions) return;
    setMigrating(true);
    setError('');
    setMessage('');
    try {
      const migrated = await onMigrateLocalSessions();
      setMessage(
        migrated > 0
          ? `Imported ${migrated} local session${migrated === 1 ? '' : 's'} into your private account. Original local data was preserved.`
          : 'No new local sessions needed importing.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to migrate local sessions.');
    } finally {
      setMigrating(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 sm:pt-10 pb-28 md:pb-14 space-y-6">
      <div className="pb-4 border-b border-[#E4E8ED]">
        <h1 className="font-display text-2xl sm:text-3xl font-semibold text-[#11161C] tracking-tight">
          Account & privacy
        </h1>
        <p className="mt-1 text-sm text-[#525E6C]">
          Manage your profile, session storage, and privacy preferences.
        </p>
      </div>

      {/* Profile Card */}
      <section className="rounded-2xl bg-white border border-[#E4E8ED] p-5 sm:p-6 space-y-5">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-[#F2F4F7] text-[#11161C] flex items-center justify-center">
            <UserIcon className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h2 className="font-display text-lg font-semibold text-[#11161C] truncate">
              {profile?.displayName || user?.displayName || 'Local Preview User'}
            </h2>
            <p className="text-xs text-[#525E6C] truncate">
              {user?.email || 'No Firebase account connected'}
            </p>
          </div>
        </div>

        {user && (
          <form onSubmit={handleSaveName} className="space-y-3 pt-2 border-t border-[#E4E8ED]">
            <div>
              <label
                htmlFor="profile-name"
                className="block text-xs font-semibold text-[#11161C] mb-1.5"
              >
                Display name
              </label>
              <input
                id="profile-name"
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#DCE1E8] bg-white text-sm text-[#11161C] focus:outline-none focus:ring-2 focus:ring-[#E84A27]"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-[11px] font-mono text-[#525E6C] truncate">
                UID: {user.uid}
              </p>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-[#11161C] hover:bg-[#242C36] disabled:opacity-50 text-white text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 transition-colors"
              >
                <Save className="w-4 h-4" aria-hidden="true" />
                <span>{saving ? 'Saving…' : 'Save name'}</span>
              </button>
            </div>
          </form>
        )}

        {message && (
          <div
            role="status"
            className="rounded-xl bg-[#ECFDF3] border border-[#ABEFC6] px-3.5 py-2.5 text-xs text-[#067647] flex items-center gap-2"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{message}</span>
          </div>
        )}
        {error && (
          <div
            role="alert"
            className="rounded-xl bg-[#FEF3F2] border border-[#FECDCA] px-3.5 py-2.5 text-xs text-[#B42318]"
          >
            {error}
          </div>
        )}
      </section>

      {/* Storage & Migration Card */}
      <section className="rounded-2xl bg-white border border-[#E4E8ED] p-5 sm:p-6 space-y-4">
        <div className="flex items-start gap-3">
          <Database className="w-5 h-5 text-[#E84A27] shrink-0 mt-0.5" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-base font-semibold text-[#11161C]">
              Workout history storage
            </h2>
            <p className="mt-1 text-xs sm:text-sm text-[#525E6C] leading-relaxed">
              {isConfigured && user
                ? `Synced to your private Firestore path (users/${user.uid}/sessions). Saved sessions: ${cloudSessionCount}.`
                : 'Currently running in local-only mode. Add VITE_FIREBASE_* keys to .env to enable private cloud sync.'}
            </p>
          </div>
        </div>

        {isConfigured && user && localSessionCount > 0 && onMigrateLocalSessions && (
          <div className="rounded-xl bg-[#F7F8F9] border border-[#E4E8ED] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs text-[#525E6C]">
              Found <strong className="text-[#11161C]">{localSessionCount}</strong> session
              {localSessionCount === 1 ? '' : 's'} saved locally on this browser. Importing copies them to your account without deleting the local copy.
            </div>
            <button
              type="button"
              onClick={handleMigrate}
              disabled={migrating}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-[#E84A27] hover:bg-[#CF3D1D] disabled:opacity-50 text-white text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
            >
              {migrating ? 'Importing…' : 'Import local sessions'}
            </button>
          </div>
        )}
      </section>

      {/* Privacy Notice */}
      <section className="rounded-2xl bg-white border border-[#E4E8ED] p-5 sm:p-6 flex items-start gap-3">
        <ShieldCheck className="w-5 h-5 text-[#157F55] shrink-0 mt-0.5" aria-hidden="true" />
        <div className="text-xs sm:text-sm text-[#525E6C] leading-relaxed">
          <strong className="text-[#11161C]">Pose-derived privacy model:</strong> Camera frames are processed locally inside your browser with MediaPipe PoseLandmarker. Original camera videos are never uploaded or saved in Firestore, and only derived movement observation labels are sent to the coaching endpoint. Firestore security rules restrict all reads and writes to your authenticated UID.
        </div>
      </section>

      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => logout()}
          className="min-h-[44px] px-5 py-2.5 rounded-xl bg-white hover:bg-[#FEF3F2] border border-[#E4E8ED] hover:border-[#FECDCA] text-[#B42318] text-sm font-semibold inline-flex items-center gap-2 transition-colors"
        >
          <LogOut className="w-4 h-4" aria-hidden="true" />
          <span>{user ? 'Log out' : 'Exit preview mode'}</span>
        </button>
      </div>
    </div>
  );
}
