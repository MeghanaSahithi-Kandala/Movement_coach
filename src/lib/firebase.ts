import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  browserLocalPersistence,
  setPersistence,
  type Auth,
} from 'firebase/auth';
import { getFirestore, type Firestore } from 'firebase/firestore';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY?.trim() ?? '',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN?.trim() ?? '',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID?.trim() ?? '',
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET?.trim() ?? '',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID?.trim() ?? '',
  appId: import.meta.env.VITE_FIREBASE_APP_ID?.trim() ?? '',
};

const REQUIRED_ENV_KEYS: Array<{ key: string; value: string }> = [
  { key: 'VITE_FIREBASE_API_KEY', value: firebaseConfig.apiKey },
  { key: 'VITE_FIREBASE_AUTH_DOMAIN', value: firebaseConfig.authDomain },
  { key: 'VITE_FIREBASE_PROJECT_ID', value: firebaseConfig.projectId },
  { key: 'VITE_FIREBASE_STORAGE_BUCKET', value: firebaseConfig.storageBucket },
  { key: 'VITE_FIREBASE_MESSAGING_SENDER_ID', value: firebaseConfig.messagingSenderId },
  { key: 'VITE_FIREBASE_APP_ID', value: firebaseConfig.appId },
];

export const missingFirebaseEnvKeys: string[] = REQUIRED_ENV_KEYS.filter(
  (entry) => !entry.value
).map((entry) => entry.key);

export const isFirebaseConfigured: boolean = missingFirebaseEnvKeys.length === 0;

let app: FirebaseApp | null = null;
let auth: Auth | null = null;
let db: Firestore | null = null;

if (isFirebaseConfigured) {
  app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
  auth = getAuth(app);
  db = getFirestore(app);

  // Persist user login session across browser reloads
  setPersistence(auth, browserLocalPersistence).catch(() => {
    // Gracefully fall back to default persistence if storage is restricted
  });
}

export { app, auth, db };
