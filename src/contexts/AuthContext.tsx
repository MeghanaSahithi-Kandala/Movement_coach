import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import {
  auth,
  db,
  isFirebaseConfigured,
  missingFirebaseEnvKeys,
} from '../lib/firebase';
import type { UserProfile } from '../types/coaching';

interface AuthContextValue {
  user: User | null;
  profile: UserProfile | null;
  loading: boolean;
  isConfigured: boolean;
  missingEnvKeys: string[];
  /** Allows previewing local-only features ONLY when Firebase env keys are not yet configured */
  isLocalPreviewMode: boolean;
  enterLocalPreviewMode: () => void;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (name: string, email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  updateDisplayName: (name: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function formatFirebaseAuthError(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code: unknown }).code)
      : '';

  switch (code) {
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/user-not-found':
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return 'Incorrect email or password. Please try again.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Try signing in instead.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters long.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a moment before trying again.';
    case 'auth/network-request-failed':
      return 'Network error. Check your internet connection and try again.';
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not enabled in your Firebase project settings.';
    default:
      if (error instanceof Error && error.message.trim()) {
        return error.message;
      }
      return 'Authentication failed. Please try again.';
  }
}

async function ensureUserProfileDoc(firebaseUser: User, explicitName?: string): Promise<UserProfile> {
  const now = new Date().toISOString();
  const fallbackName =
    explicitName?.trim() ||
    firebaseUser.displayName?.trim() ||
    firebaseUser.email?.split('@')[0] ||
    'Athlete';

  const baseProfile: UserProfile = {
    uid: firebaseUser.uid,
    displayName: fallbackName,
    email: firebaseUser.email ?? '',
    createdAt: now,
    updatedAt: now,
  };

  if (!db) {
    return baseProfile;
  }

  const ref = doc(db, 'users', firebaseUser.uid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data() as Partial<UserProfile>;
      const merged: UserProfile = {
        uid: firebaseUser.uid,
        displayName: explicitName?.trim() || data.displayName || fallbackName,
        email: data.email || firebaseUser.email || '',
        createdAt: data.createdAt || now,
        updatedAt: explicitName?.trim() ? now : data.updatedAt || now,
        migratedLocalSessions: data.migratedLocalSessions ?? false,
      };
      if (explicitName?.trim() && explicitName.trim() !== data.displayName) {
        await setDoc(ref, merged, { merge: true });
      }
      return merged;
    }

    await setDoc(ref, baseProfile, { merge: true });
    return baseProfile;
  } catch {
    return baseProfile;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState<boolean>(isFirebaseConfigured);
  const [isLocalPreviewMode, setIsLocalPreviewMode] = useState<boolean>(false);

  useEffect(() => {
    if (!isFirebaseConfigured || !auth) {
      setLoading(false);
      return;
    }

    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      if (nextUser) {
        setIsLocalPreviewMode(false);
        const loadedProfile = await ensureUserProfileDoc(nextUser);
        setProfile(loadedProfile);
      } else {
        setProfile(null);
      }
      setLoading(false);
    });

    return () => unsubscribe();
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    if (!auth) {
      throw new Error('Firebase is not configured. Add VITE_FIREBASE_* values to .env first.');
    }
    const credential = await signInWithEmailAndPassword(auth, email.trim(), password);
    const loadedProfile = await ensureUserProfileDoc(credential.user);
    setProfile(loadedProfile);
  }, []);

  const signUp = useCallback(async (name: string, email: string, password: string) => {
    if (!auth) {
      throw new Error('Firebase is not configured. Add VITE_FIREBASE_* values to .env first.');
    }
    const cleanName = name.trim();
    const credential = await createUserWithEmailAndPassword(auth, email.trim(), password);
    if (cleanName) {
      await updateProfile(credential.user, { displayName: cleanName });
    }
    const createdProfile = await ensureUserProfileDoc(credential.user, cleanName);
    setProfile(createdProfile);
  }, []);

  const logout = useCallback(async () => {
    if (!auth) {
      setIsLocalPreviewMode(false);
      setUser(null);
      setProfile(null);
      return;
    }
    await signOut(auth);
    setUser(null);
    setProfile(null);
  }, []);

  const resetPassword = useCallback(async (email: string) => {
    if (!auth) {
      throw new Error('Firebase is not configured. Add VITE_FIREBASE_* values to .env first.');
    }
    await sendPasswordResetEmail(auth, email.trim());
  }, []);

  const updateDisplayName = useCallback(
    async (name: string) => {
      const cleanName = name.trim();
      if (!cleanName || !user) return;
      if (auth) {
        await updateProfile(user, { displayName: cleanName });
      }
      const nextProfile: UserProfile = {
        uid: user.uid,
        displayName: cleanName,
        email: profile?.email || user.email || '',
        createdAt: profile?.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        migratedLocalSessions: profile?.migratedLocalSessions,
      };
      if (db) {
        await setDoc(doc(db, 'users', user.uid), nextProfile, { merge: true });
      }
      setProfile(nextProfile);
    },
    [user, profile]
  );

  const enterLocalPreviewMode = useCallback(() => {
    if (!isFirebaseConfigured) {
      setIsLocalPreviewMode(true);
    }
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      profile,
      loading,
      isConfigured: isFirebaseConfigured,
      missingEnvKeys: missingFirebaseEnvKeys,
      isLocalPreviewMode,
      enterLocalPreviewMode,
      signIn,
      signUp,
      logout,
      resetPassword,
      updateDisplayName,
    }),
    [
      user,
      profile,
      loading,
      isLocalPreviewMode,
      enterLocalPreviewMode,
      signIn,
      signUp,
      logout,
      resetPassword,
      updateDisplayName,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside an AuthProvider.');
  }
  return ctx;
}
