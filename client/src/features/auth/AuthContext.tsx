import { useQueryClient } from '@tanstack/react-query';
import type { AuthUser, LoginInput } from '@ziwani/shared';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ApiError, setCsrfToken, setUnauthorizedHandler } from '../../lib/api';
import { authService } from '../../services/auth';

interface AuthState {
  user: AuthUser | null;
  /** True until the first session check has finished. */
  loading: boolean;
  signIn: (input: LoginInput) => Promise<AuthUser>;
  signOut: () => Promise<void>;
  setAuthUser: (user: AuthUser, csrfToken?: string) => void;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const queryClient = useQueryClient();

  const clearSession = useCallback(() => {
    setCsrfToken(null);
    setUser(null);
    queryClient.clear();
  }, [queryClient]);

  useEffect(() => {
    // On a 401 from any protected request, drop the session. Route guards then send the user to /login.
    setUnauthorizedHandler(clearSession);
    return () => setUnauthorizedHandler(null);
  }, [clearSession]);

  useEffect(() => {
    let cancelled = false;
    authService
      .me()
      .then((res) => {
        if (cancelled) return;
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
    setCsrfToken(res.csrfToken);
    setUser(res.user);
    return res.user;
  }, []);

  const signOut = useCallback(async () => {
    try {
      await authService.logout();
    } catch {
      // The session may already be gone. Clear local state either way.
    }
    clearSession();
  }, [clearSession]);

  const setAuthUser = useCallback((nextUser: AuthUser, csrfToken?: string) => {
    if (csrfToken) setCsrfToken(csrfToken);
    setUser(nextUser);
  }, []);

  const value = useMemo(
    () => ({ user, loading, signIn, signOut, setAuthUser }),
    [user, loading, signIn, signOut, setAuthUser],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
