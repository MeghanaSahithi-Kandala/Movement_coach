import { useState, type FormEvent } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  KeyRound,
  Lock,
  Mail,
  ShieldCheck,
  User,
} from 'lucide-react';
import { formatFirebaseAuthError, useAuth } from '../contexts/AuthContext';

type AuthMode = 'login' | 'signup' | 'reset';

export function AuthView() {
  const {
    isConfigured,
    missingEnvKeys,
    signIn,
    signUp,
    resetPassword,
    enterLocalPreviewMode,
  } = useAuth();

  const [mode, setMode] = useState<AuthMode>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setError('');
    setNotice('');
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');

    if (!isConfigured) {
      setError('Firebase is not configured yet. Add the required VITE_FIREBASE_* variables to .env and restart Vite.');
      return;
    }

    if (!email.trim()) {
      setError('Please enter your email address.');
      return;
    }

    if (mode === 'signup' && !name.trim()) {
      setError('Please enter your name.');
      return;
    }

    if (mode !== 'reset' && password.length < 6) {
      setError('Password must be at least 6 characters long.');
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'login') {
        await signIn(email, password);
      } else if (mode === 'signup') {
        await signUp(name, email, password);
      } else {
        await resetPassword(email);
        setNotice(
          'Password reset email sent. Check your inbox (and spam folder) for a link to reset your password.'
        );
      }
    } catch (err) {
      setError(formatFirebaseAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F7F8F9] text-[#11161C] flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10 items-stretch">
        {/* Left Branding Panel */}
        <section className="lg:col-span-6 rounded-3xl bg-[#11161C] text-white p-7 sm:p-10 flex flex-col justify-between">
          <div>
            <div className="inline-flex items-center gap-2.5 text-sm font-semibold text-white/90">
              <span className="w-9 h-9 rounded-xl bg-[#E84A27] flex items-center justify-center">
                <Activity className="w-5 h-5 text-white" aria-hidden="true" />
              </span>
              <span className="font-display text-lg tracking-tight">Movement Coach</span>
            </div>

            <h1 className="mt-8 font-display text-3xl sm:text-4xl font-semibold tracking-tight leading-[1.15]">
              Your private AI movement studio
            </h1>
            <p className="mt-3 text-sm sm:text-base text-white/75 leading-relaxed max-w-md">
              Sign in to access your personal workout dashboard, automatic exercise detection, and coaching progress — all linked securely to your account.
            </p>
          </div>

          <div className="mt-8 space-y-3.5 text-sm text-white/80">
            <div className="flex items-start gap-3">
              <ShieldCheck className="w-4 h-4 text-[#4ADE80] shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                Camera video is processed locally with MediaPipe PoseLandmarker — raw videos are never uploaded or saved.
              </span>
            </div>
            <div className="flex items-start gap-3">
              <CheckCircle2 className="w-4 h-4 text-[#4ADE80] shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                Each account only sees its own pose-derived observations, workout stats, and coaching feedback.
              </span>
            </div>
          </div>
        </section>

        {/* Right Auth Card */}
        <section className="lg:col-span-6 rounded-3xl bg-white border border-[#E4E8ED] p-6 sm:p-9 flex flex-col justify-center">
          {!isConfigured && (
            <div
              role="alert"
              className="mb-5 rounded-2xl bg-[#FFF8F1] border border-[#FED7AA] p-4 text-xs text-[#9A3412] space-y-2"
            >
              <div className="flex items-start gap-2 font-semibold">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>Firebase is not configured yet</span>
              </div>
              <p className="leading-relaxed">
                Add these environment variables to <code className="font-mono font-semibold">.env</code> in the project root and restart Vite to enable live accounts and Firestore sync:
              </p>
              <ul className="font-mono text-[11px] space-y-0.5 pl-4 list-disc">
                {missingEnvKeys.map((key) => (
                  <li key={key}>{key}</li>
                ))}
              </ul>
              <button
                type="button"
                onClick={enterLocalPreviewMode}
                className="mt-2 min-h-[40px] px-3.5 py-2 rounded-xl bg-[#11161C] hover:bg-[#242C36] text-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors"
              >
                <span>Continue in local preview (no account)</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          {/* Mode Tabs */}
          {mode !== 'reset' && (
            <div
              role="tablist"
              aria-label="Authentication mode"
              className="grid grid-cols-2 p-1 rounded-2xl bg-[#F2F4F7] mb-6"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'login'}
                onClick={() => switchMode('login')}
                className={`min-h-[42px] rounded-xl text-sm font-semibold transition-colors ${
                  mode === 'login'
                    ? 'bg-white text-[#11161C] shadow-xs'
                    : 'text-[#525E6C] hover:text-[#11161C]'
                }`}
              >
                Log in
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'signup'}
                onClick={() => switchMode('signup')}
                className={`min-h-[42px] rounded-xl text-sm font-semibold transition-colors ${
                  mode === 'signup'
                    ? 'bg-white text-[#11161C] shadow-xs'
                    : 'text-[#525E6C] hover:text-[#11161C]'
                }`}
              >
                Create account
              </button>
            </div>
          )}

          <div className="mb-5">
            <h2 className="font-display text-2xl font-semibold text-[#11161C] tracking-tight">
              {mode === 'login'
                ? 'Welcome back'
                : mode === 'signup'
                ? 'Create your account'
                : 'Reset your password'}
            </h2>
            <p className="mt-1 text-sm text-[#525E6C]">
              {mode === 'login'
                ? 'Log in to view your dashboard and workout history.'
                : mode === 'signup'
                ? 'Start tracking your movement sessions privately under your own profile.'
                : 'Enter the email associated with your account and we will send a reset link.'}
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'signup' && (
              <div>
                <label
                  htmlFor="auth-name"
                  className="block text-xs font-semibold text-[#11161C] mb-1.5"
                >
                  Full name
                </label>
                <div className="relative">
                  <User
                    className="w-4 h-4 text-[#525E6C] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    id="auth-name"
                    type="text"
                    autoComplete="name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Alex Morgan"
                    className="w-full min-h-[46px] pl-10 pr-4 rounded-xl border border-[#DCE1E8] bg-white text-sm text-[#11161C] placeholder:text-[#8A95A5] focus:outline-none focus:ring-2 focus:ring-[#E84A27] focus:border-transparent"
                  />
                </div>
              </div>
            )}

            <div>
              <label
                htmlFor="auth-email"
                className="block text-xs font-semibold text-[#11161C] mb-1.5"
              >
                Email address
              </label>
              <div className="relative">
                <Mail
                  className="w-4 h-4 text-[#525E6C] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="auth-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full min-h-[46px] pl-10 pr-4 rounded-xl border border-[#DCE1E8] bg-white text-sm text-[#11161C] placeholder:text-[#8A95A5] focus:outline-none focus:ring-2 focus:ring-[#E84A27] focus:border-transparent"
                />
              </div>
            </div>

            {mode !== 'reset' && (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="auth-password"
                    className="block text-xs font-semibold text-[#11161C]"
                  >
                    Password
                  </label>
                  {mode === 'login' && (
                    <button
                      type="button"
                      onClick={() => switchMode('reset')}
                      className="text-xs font-medium text-[#E84A27] hover:text-[#CF3D1D]"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <Lock
                    className="w-4 h-4 text-[#525E6C] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    id="auth-password"
                    type="password"
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="At least 6 characters"
                    className="w-full min-h-[46px] pl-10 pr-4 rounded-xl border border-[#DCE1E8] bg-white text-sm text-[#11161C] placeholder:text-[#8A95A5] focus:outline-none focus:ring-2 focus:ring-[#E84A27] focus:border-transparent"
                  />
                </div>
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

            {notice && (
              <div
                role="status"
                className="rounded-xl bg-[#ECFDF3] border border-[#ABEFC6] px-3.5 py-2.5 text-xs text-[#067647]"
              >
                {notice}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || !isConfigured}
              className="w-full min-h-[48px] px-5 py-2.5 rounded-xl bg-[#E84A27] hover:bg-[#CF3D1D] disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
            >
              {mode === 'reset' ? (
                <KeyRound className="w-4 h-4" aria-hidden="true" />
              ) : (
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              )}
              <span>
                {submitting
                  ? 'Please wait…'
                  : mode === 'login'
                  ? 'Log in'
                  : mode === 'signup'
                  ? 'Create account'
                  : 'Send reset link'}
              </span>
            </button>
          </form>

          {mode === 'reset' && (
            <button
              type="button"
              onClick={() => switchMode('login')}
              className="mt-4 text-xs font-medium text-[#525E6C] hover:text-[#11161C] text-center"
            >
              Back to log in
            </button>
          )}
        </section>
      </div>
    </div>
  );
}
