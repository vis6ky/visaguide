import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  getAuth,
  signInWithPopup,
  signOut,
  type Auth,
} from 'firebase/auth';
import firebaseConfig from '../../../firebase-applet-config.json';

let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;

export function isFirebaseAuthConfigured(): boolean {
  return Boolean(
    firebaseConfig &&
      typeof firebaseConfig.apiKey === 'string' &&
      firebaseConfig.apiKey.length > 0 &&
      typeof firebaseConfig.projectId === 'string' &&
      firebaseConfig.projectId.length > 0 &&
      typeof firebaseConfig.appId === 'string' &&
      firebaseConfig.appId.length > 0
  );
}

function resolveFirebaseAuth(): Auth | null {
  if (!isFirebaseAuthConfigured() || typeof window === 'undefined') {
    return null;
  }
  try {
    if (!cachedApp) {
      cachedApp = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
    }
    if (!cachedAuth) {
      cachedAuth = getAuth(cachedApp);
    }
    return cachedAuth;
  } catch {
    return null;
  }
}

export async function signInWithGooglePopup(): Promise<{
  idToken: string;
  email: string | null;
  displayName: string | null;
}> {
  const auth = resolveFirebaseAuth();
  if (!auth) {
    throw new Error('Google Sign-In is not available in this environment.');
  }
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const credential = await signInWithPopup(auth, provider);
  const idToken = await credential.user.getIdToken();
  return {
    idToken,
    email: credential.user.email,
    displayName: credential.user.displayName,
  };
}

export async function signOutFirebaseSession(): Promise<void> {
  const auth = resolveFirebaseAuth();
  if (!auth) return;
  try {
    await signOut(auth);
  } catch {
    // Non-fatal if no active Firebase browser session exists
  }
}
