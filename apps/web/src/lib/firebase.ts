import { initializeApp, type FirebaseApp } from 'firebase/app';
import {
  browserLocalPersistence,
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile as firebaseUpdateProfile,
  type Auth,
  type Unsubscribe,
  type User,
} from 'firebase/auth';

/**
 * Firebase Authentication (browser) wrapper.
 *
 * Only PUBLIC web config (VITE_FIREBASE_*) is used here — these values
 * identify the project and are safe to ship; authorization is enforced by
 * the backend with the Admin SDK, never by hiding this config. If the
 * public config is missing/placeholder the app fails closed: auth UI shows
 * a configuration notice instead of pretending to sign in.
 */
export interface AuthUserLike {
  uid: string;
  email: string;
  displayName: string | null;
  photoURL: string | null;
  emailVerified: boolean;
}

export class UnconfiguredAuthError extends Error {
  readonly code = 'auth/unconfigured';
  constructor() {
    super('Firebase authentication is not configured for this deployment.');
    this.name = 'UnconfiguredAuthError';
  }
}

const config = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

function isUsable(value: string | undefined): boolean {
  return (
    Boolean(value) && !value!.toLowerCase().includes('placeholder') && value !== 'your-project-id'
  );
}

export const isFirebaseConfigured: boolean =
  isUsable(config.apiKey) &&
  isUsable(config.authDomain) &&
  isUsable(config.projectId) &&
  isUsable(config.appId);

let app: FirebaseApp | null = null;
let auth: Auth | null = null;

function getAuthInstance(): Auth {
  if (!isFirebaseConfigured) throw new UnconfiguredAuthError();
  if (!auth) {
    app = initializeApp({
      ...(config.apiKey ? { apiKey: config.apiKey } : {}),
      ...(config.authDomain ? { authDomain: config.authDomain } : {}),
      ...(config.projectId ? { projectId: config.projectId } : {}),
      ...(config.storageBucket ? { storageBucket: config.storageBucket } : {}),
      ...(config.messagingSenderId ? { messagingSenderId: config.messagingSenderId } : {}),
      ...(config.appId ? { appId: config.appId } : {}),
    });
    auth = getAuth(app);
    // Local development / e2e only: point the SDK at the Firebase Auth
    // emulator when explicitly configured. Never set in production builds.
    const emulatorUrl = import.meta.env.VITE_FIREBASE_AUTH_EMULATOR_URL;
    if (emulatorUrl) {
      try {
        connectAuthEmulator(auth, emulatorUrl, { disableWarnings: true });
      } catch {
        // Already connected (HMR re-entry) — keep the existing connection.
      }
    }
    // Supported SDK persistence (indexedDB/local) — tokens are never copied
    // into our own insecure storage.
    void setPersistence(auth, browserLocalPersistence).catch(() => undefined);
  }
  return auth;
}

function toAuthUserLike(user: User): AuthUserLike {
  return {
    uid: user.uid,
    email: user.email ?? '',
    displayName: user.displayName,
    photoURL: user.photoURL,
    emailVerified: user.emailVerified,
  };
}

export function subscribeToAuthChanges(callback: (user: AuthUserLike | null) => void): Unsubscribe {
  if (!isFirebaseConfigured) return () => undefined;
  return onAuthStateChanged(getAuthInstance(), (user) => {
    callback(user ? toAuthUserLike(user) : null);
  });
}

export async function signInWithEmail(email: string, password: string): Promise<AuthUserLike> {
  const credential = await signInWithEmailAndPassword(getAuthInstance(), email, password);
  return toAuthUserLike(credential.user);
}

export async function registerWithEmail(
  email: string,
  password: string,
  fullName: string,
): Promise<AuthUserLike> {
  const credential = await createUserWithEmailAndPassword(getAuthInstance(), email, password);
  if (fullName.trim()) {
    await firebaseUpdateProfile(credential.user, { displayName: fullName.trim() }).catch(
      () => undefined,
    );
  }
  await sendEmailVerification(credential.user).catch(() => undefined);
  return toAuthUserLike(credential.user);
}

export async function signInWithGoogle(): Promise<AuthUserLike> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const credential = await signInWithPopup(getAuthInstance(), provider);
  return toAuthUserLike(credential.user);
}

export async function sendVerificationEmail(): Promise<void> {
  const user = getAuthInstance().currentUser;
  if (!user) throw new Error('No signed-in user to verify.');
  await sendEmailVerification(user);
}

export async function sendPasswordReset(email: string): Promise<void> {
  await sendPasswordResetEmail(getAuthInstance(), email);
}

export async function reloadCurrentUser(): Promise<AuthUserLike | null> {
  const user = getAuthInstance().currentUser;
  if (!user) return null;
  await user.reload();
  return toAuthUserLike(user);
}

export async function getCurrentUserIdToken(): Promise<string | null> {
  const user = getAuthInstance().currentUser;
  return user ? user.getIdToken(false) : null;
}

export async function signOutCurrentUser(): Promise<void> {
  setTokenGetterReset();
  await signOut(getAuthInstance());
}

// Indirection kept tiny: AuthContext registers the real getter; this reset
// hook prevents a stale token being attached after sign-out begins.
type ResetHook = () => void;
let resetHook: ResetHook = () => undefined;
export function onSignOutReset(hook: ResetHook): void {
  resetHook = hook;
}
function setTokenGetterReset(): void {
  resetHook();
}
