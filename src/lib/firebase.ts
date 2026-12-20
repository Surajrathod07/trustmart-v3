import { initializeApp, getApps, type FirebaseOptions } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  setPersistence,
  inMemoryPersistence,
  type Auth,
} from 'firebase/auth';

const configModules = import.meta.glob<{ default: FirebaseOptions }>(
  '../../firebase-applet-config.json',
  { eager: true }
);

function resolveClientFirebaseConfig(): FirebaseOptions | null {
  const fileConfig = Object.values(configModules)[0]?.default;
  if (fileConfig?.apiKey && fileConfig?.projectId) {
    return fileConfig;
  }

  const apiKey = import.meta.env.VITE_FIREBASE_API_KEY?.trim();
  const authDomain = import.meta.env.VITE_FIREBASE_AUTH_DOMAIN?.trim();
  const projectId = import.meta.env.VITE_FIREBASE_PROJECT_ID?.trim();
  const appId = import.meta.env.VITE_FIREBASE_APP_ID?.trim();

  if (apiKey && projectId) {
    return {
      apiKey,
      authDomain: authDomain || `${projectId}.firebaseapp.com`,
      projectId,
      ...(appId ? { appId } : {}),
    };
  }

  return null;
}

const firebaseConfig = resolveClientFirebaseConfig();
const app = firebaseConfig
  ? getApps().length
    ? getApps()[0]
    : initializeApp(firebaseConfig)
  : null;

export const isFirebaseClientConfigured = app !== null;
export const auth: Auth | null = app ? getAuth(app) : null;

if (auth) {
  // Never store long-lived auth tokens in localStorage; server manages HttpOnly DB session cookies.
  void setPersistence(auth, inMemoryPersistence).catch(() => undefined);
}

export const googleAuthProvider: GoogleAuthProvider | null = app
  ? (() => {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      return provider;
    })()
  : null;

export function formatFirebaseAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  switch (code) {
    case 'auth/popup-closed-by-user':
      return 'Google Sign-In was cancelled before completion.';
    case 'auth/popup-blocked':
      return 'Sign-in popup was blocked by your browser. Please allow popups for TrustMart and try again.';
    case 'auth/cancelled-popup-request':
      return 'Another sign-in window is already open. Please complete or close it first.';
    case 'auth/network-request-failed':
      return 'Network error while contacting Google Sign-In. Check your connection and try again.';
    case 'auth/unauthorized-domain':
      return 'This domain is not yet authorized in Firebase Authentication settings.';
    case 'auth/web-storage-unsupported':
      return 'Browser cookies or storage are blocked. Enable cookies for TrustMart to sign in.';
    case 'auth/user-disabled':
      return 'This Google account has been disabled.';
    default:
      return err instanceof Error && err.message
        ? err.message
        : 'Unable to complete Google Sign-In. Please try again.';
  }
}
