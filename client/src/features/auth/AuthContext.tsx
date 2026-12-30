import { useQueryClient } from '@tanstack/react-query';
import type { AuthUser, LoginInput } from '@ziwani/shared';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ApiError, setCsrfToken, setUnauthorizedHandler } from '../../lib/api';
import { authService } from '../../services/auth';

export const SESSION_ENDED_MESSAGE = 'Your session ended. Sign in again.';

interface AuthState {
  user: AuthUser | null;
  /** True until the first session check has finished. */
  loading: boolean;
  /** Set in memory only when an active session expires via a 401 on a protected request. */
  sessionEndedMessage: string | null;
  consumeSessionEndedMessage: () => string | null;
  signIn: (input: LoginInput) => Promise<AuthUser>;
  signOut: () => Promise<void>;
  setAuthUser: (user: AuthUser, csrfToken?: string) => void;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [sessionEndedMessage, setSessionEndedMessage] = useState<string | null>(null);
  const hadAuthenticatedUserRef = useRef(false);
  const sessionEndedRef = useRef<string | null>(null);
  const queryClient = useQueryClient();

  const clearSession = useCallback(() => {
    setCsrfToken(null);
    setUser(null);
    queryClient.clear();
  }, [queryClient]);

  const handleUnauthorized = useCallback(() => {
    // Only show "Your session ended" when a user who was signed in during this page session gets 401.
    if (hadAuthenticatedUserRef.current) {
      hadAuthenticatedUserRef.current = false;
      sessionEndedRef.current = SESSION_ENDED_MESSAGE;
      setSessionEndedMessage(SESSION_ENDED_MESSAGE);
    }
    clearSession();
  }, [clearSession]);

  const consumeSessionEndedMessage = useCallback(() => {
    const msg = sessionEndedRef.current;
    sessionEndedRef.current = null;
    setSessionEndedMessage(null);
    return msg;
  }, []);

  useEffect(() => {
    // On a 401 from any protected request, drop the session. Route guards then send the user to /login.
    setUnauthorizedHandler(handleUnauthorized);
    return () => setUnauthorizedHandler(null);
  }, [handleUnauthorized]);

  useEffect(() => {
    let cancelled = false;
    authService
      .me()
      .then((res) => {
        if (cancelled) return;
        hadAuthenticatedUserRef.current = true;
        setCsrfToken(res.csrfToken);
        setUser(res.user);
      })
      .catch((err: unknown) => {
        if (!(err instanceof ApiError) || err.status !== 401) {
          console.error('Session check failed');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const signIn = useCallback(async (input: LoginInput) => {
    const res = await authService.login(input);
    hadAuthenticatedUserRef.current = true;
    sessionEndedRef.current = null;
    setSessionEndedMessage(null);
    setCsrfToken(res.csrfToken);
    setUser(res.user);
    return res.user;
  }, []);

  const signOut = useCallback(async () => {
    hadAuthenticatedUserRef.current = false;
    sessionEndedRef.current = null;
    setSessionEndedMessage(null);
    try {
      await authService.logout();
    } catch {
      // The session may already be gone. Clear local state either way.
    }
    clearSession();
  }, [clearSession]);

  const setAuthUser = useCallback((nextUser: AuthUser, csrfToken?: string) => {
    hadAuthenticatedUserRef.current = true;
    if (csrfToken) setCsrfToken(csrfToken);
    setUser(nextUser);
  }, []);

  const value = useMemo(
    () => ({
      user,
      loading,
      sessionEndedMessage,
      consumeSessionEndedMessage,
      signIn,
      signOut,
      setAuthUser,
    }),
    [user, loading, sessionEndedMessage, consumeSessionEndedMessage, signIn, signOut, setAuthUser],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
