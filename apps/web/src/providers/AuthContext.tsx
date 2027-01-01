import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { AuthProfile } from '@vozavira/shared';
import {
  getCurrentUserIdToken,
  isFirebaseConfigured,
  onSignOutReset,
  registerWithEmail,
  reloadCurrentUser,
  sendPasswordReset,
  sendVerificationEmail,
  signInWithEmail,
  signInWithGoogle,
  signOutCurrentUser,
  subscribeToAuthChanges,
  type AuthUserLike,
} from '@/lib/firebase';
import { fetchMe, syncProfile } from '@/services/api';
import { setTokenGetter } from '@/services/apiClient';
import { friendlyErrorMessage } from '@/utils/authErrors';

export type AuthStatus =
  'loading' | 'unconfigured' | 'unauthenticated' | 'syncing' | 'ready' | 'error';

export interface AuthContextValue {
  status: AuthStatus;
  user: AuthUserLike | null;
  profile: AuthProfile | null;
  error: string | null;
  signIn: (email: string, password: string) => Promise<AuthProfile>;
  register: (input: { fullName: string; email: string; password: string }) => Promise<AuthProfile>;
  signInWithGoogle: () => Promise<AuthProfile>;
  signOut: () => Promise<void>;
  sendPasswordResetEmail: (email: string) => Promise<void>;
  resendVerification: () => Promise<void>;
  refreshProfile: () => Promise<AuthProfile | null>;
  syncCurrentUser: () => Promise<AuthProfile>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}

/**
 * Authentication lifecycle (docs/AUTHENTICATION.md):
 *  Firebase Auth (browser) -> ID token -> POST /auth/sync on the backend ->
 *  authoritative VozAvira profile (roles resolved server-side from DB).
 * Concurrent syncs for the same Firebase user are de-duplicated through a
 * single in-flight promise, so React strict-mode double effects and rapid
 * navigation cannot stampede the sync endpoint.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>(
    isFirebaseConfigured ? 'loading' : 'unconfigured',
  );
  const [user, setUser] = useState<AuthUserLike | null>(null);
  const [profile, setProfile] = useState<AuthProfile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const syncInFlight = useRef<{ uid: string; promise: Promise<AuthProfile> } | null>(null);

  const syncCurrentUser = useCallback(async (): Promise<AuthProfile> => {
    const currentUid = user?.uid ?? null;
    // The token getter is registered before any sync call so the backend
    // receives the fresh Firebase ID token.
    setTokenGetter(() => getCurrentUserIdToken());
    const uid = currentUid ?? 'pending';
    if (syncInFlight.current && syncInFlight.current.uid === uid) {
      return syncInFlight.current.promise;
    }
    const promise = syncProfile()
      .then((fresh) => {
        setProfile(fresh);
        setError(null);
        setStatus('ready');
        return fresh;
      })
      .finally(() => {
        if (syncInFlight.current?.promise === promise) syncInFlight.current = null;
      });
    syncInFlight.current = { uid, promise };
    return promise;
  }, [user?.uid]);

  const refreshProfile = useCallback(async (): Promise<AuthProfile | null> => {
    try {
      setTokenGetter(() => getCurrentUserIdToken());
      const fresh = await fetchMe();
      setProfile(fresh);
      setStatus('ready');
      return fresh;
    } catch {
      return null;
    }
  }, []);

  useEffect(() => {
    onSignOutReset(() => setTokenGetter(null));
    if (!isFirebaseConfigured) {
      setStatus('unconfigured');
      return undefined;
    }
    const unsubscribe = subscribeToAuthChanges((authUser) => {
      setUser(authUser);
      if (!authUser) {
        setProfile(null);
        setError(null);
        setTokenGetter(null);
        syncInFlight.current = null;
        setStatus('unauthenticated');
        return;
      }
      setStatus('syncing');
      setTokenGetter(() => getCurrentUserIdToken());
      // De-duplicated sync; failures surface as a branded error state, never a blank screen.
      syncCurrentUser().catch((syncError: unknown) => {
        setError(friendlyErrorMessage(syncError));
        setStatus('error');
      });
    });
    return unsubscribe;
    // Intentionally subscribes once on mount; syncCurrentUser is ref-stable via its in-flight dedupe.
  }, []);

  const signIn = useCallback(
    async (email: string, password: string): Promise<AuthProfile> => {
      const signedInUser = await signInWithEmail(email, password);
      setUser(signedInUser);
      setTokenGetter(() => getCurrentUserIdToken());
      setStatus('syncing');
      return syncCurrentUser();
    },
    [syncCurrentUser],
  );

  const register = useCallback(
    async (input: { fullName: string; email: string; password: string }): Promise<AuthProfile> => {
      const created = await registerWithEmail(input.email, input.password, input.fullName);
      setUser(created);
      setTokenGetter(() => getCurrentUserIdToken());
      setStatus('syncing');
      return syncCurrentUser();
    },
    [syncCurrentUser],
  );

  const signInWithGoogleAction = useCallback(async (): Promise<AuthProfile> => {
    const signedInUser = await signInWithGoogle();
    setUser(signedInUser);
    setTokenGetter(() => getCurrentUserIdToken());
    setStatus('syncing');
    return syncCurrentUser();
  }, [syncCurrentUser]);

  const signOut = useCallback(async (): Promise<void> => {
    await signOutCurrentUser();
    setTokenGetter(null);
    setUser(null);
    setProfile(null);
    setError(null);
    syncInFlight.current = null;
    queryClient.clear();
    setStatus('unauthenticated');
  }, [queryClient]);

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      user,
      profile,
      error,
      signIn,
      register,
      signInWithGoogle: signInWithGoogleAction,
      signOut,
      sendPasswordResetEmail: sendPasswordReset,
      resendVerification: async () => {
        await sendVerificationEmail();
      },
      refreshProfile,
      syncCurrentUser,
    }),
    [
      status,
      user,
      profile,
      error,
      signIn,
      register,
      signInWithGoogleAction,
      signOut,
      refreshProfile,
      syncCurrentUser,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export async function reloadAndRefresh(
  refreshProfile: () => Promise<AuthProfile | null>,
): Promise<AuthUserLike | null> {
  const reloaded = await reloadCurrentUser();
  if (reloaded) await refreshProfile();
  return reloaded;
}
