/*
 * Who is signed in, for the whole app (shared layer, M1). Other modules use `user`,
 * `isAuthenticated`, `hasRole(...)` and `logout()`.
 *
 * - login(email, password): identityService.login, then the tokens go to tokenStorage (access
 *   token in memory, refresh token in sessionStorage, never localStorage).
 * - Reload: the access token is gone (memory only), so a refresh token found in sessionStorage is
 *   swapped for a new pair and the user is loaded with GET /users/me. `isInitializing` is true
 *   meanwhile so ProtectedRoute doesn't bounce the user to /login.
 * - Refresh: shortly before the access token expires (REFRESH_MARGIN_MS) the tokens are refreshed,
 *   through apiClient's single shared refresh (refresh tokens are single use). apiClient also
 *   refreshes once on a 401 INVALID_TOKEN and retries the request.
 * - The session ends on its own when apiClient says so (onSessionEnd): 'revoked' for 401
 *   TOKEN_REVOKED (an admin changed the user's roles or status), 'expired' for a refused refresh
 *   or any other 401. `sessionEndReason` tells the login page which message to show.
 * - logout(): POST /auth/logout with the refresh token, then everything is cleared.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { onSessionEnd, refreshAccessToken, setRefreshHandler } from '../api/client';
import type { SessionEndReason } from '../api/client';
import { userHasRole } from '../auth/roles';
import { tokenStorage } from '../auth/tokenStorage';
import { DEMO_ACCOUNTS } from '../mocks/identity';
import { IS_DEV, MOCK_IDENTITY } from '../services/env';
import { identityService } from '../services/identityService';
import type { LoginResponse } from '../services/identityService';
import type { Role, User } from '../types/auth';

export type { SessionEndReason } from '../api/client';

/** Refresh this long before the access token expires (it lasts 15 minutes). */
export const REFRESH_MARGIN_MS = 60_000;

export interface AuthContextValue {
  user: User | null;
  isAuthenticated: boolean;
  /** Signs in; throws the service's ApiError on failure (the page shows it). */
  login: (email: string, password: string) => Promise<void>;
  /** Signs out here and at identity-service (the refresh token stops working). */
  logout: () => Promise<void>;
  /** True when the user has at least one of `roles`. */
  hasRole: (...roles: Role[]) => boolean;
  /** Replace the stored user, e.g. after editing the profile (refreshes the Topbar name). */
  updateUser: (user: User) => void;
  /** True while a saved session is being restored on app start. */
  isInitializing: boolean;
  /** True after the session ended on its own (reset by login/logout). */
  sessionExpired: boolean;
  /** Why the session ended on its own: 'revoked' (access changed) or 'expired'. */
  sessionEndReason?: SessionEndReason;
  /**
   * Dev + identity mock only (DevRoleSwitcher): sign in as the demo account for a role. Undefined
   * with the real identity API (change role = an admin changes it, then sign in again) and in
   * production builds.
   */
  devLoginAs?: (role: Role) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [accessExpiresAt, setAccessExpiresAt] = useState<number | null>(null);
  const [isInitializing, setIsInitializing] = useState(
    () => tokenStorage.getRefreshToken() !== null,
  );
  const [sessionEndReason, setSessionEndReason] = useState<SessionEndReason | undefined>(undefined);

  const startSession = useCallback((session: LoginResponse) => {
    tokenStorage.setSession(session);
    setAccessExpiresAt(session.expiresAt);
    setUser(session.user);
  }, []);

  // How apiClient refreshes: identity's /auth/refresh with the stored refresh token. The answer
  // carries the user's current roles, so the menus follow a role change at the next refresh.
  useEffect(() => {
    setRefreshHandler(async () => {
      const refreshToken = tokenStorage.getRefreshToken();
      if (refreshToken === null) throw new Error('No refresh token');
      startSession(await identityService.refresh(refreshToken));
    });
    return () => setRefreshHandler(null);
  }, [startSession]);

  // The session ended on its own (apiClient or the identity mock): sign out and say why.
  useEffect(
    () =>
      onSessionEnd((reason) => {
        setUser(null);
        setAccessExpiresAt(null);
        setSessionEndReason(reason);
      }),
    [],
  );

  // Reload: swap the stored refresh token for new tokens, then load the user.
  useEffect(() => {
    if (tokenStorage.getRefreshToken() === null) return;
    let cancelled = false;
    refreshAccessToken()
      .then(() => identityService.getMe())
      .then((me) => {
        if (!cancelled) setUser(me);
      })
      .catch(() => {
        // Refused (the session is over) or unreachable: start signed out.
        tokenStorage.clear();
        if (!cancelled) setUser(null);
      })
      .finally(() => {
        if (!cancelled) setIsInitializing(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Refresh shortly before the access token expires. A failure that ends the session is handled
  // by onSessionEnd; a network error is retried by the next request's 401.
  useEffect(() => {
    if (!user || accessExpiresAt === null) return;
    const timer = setTimeout(
      () => {
        refreshAccessToken().catch(() => undefined);
      },
      Math.max(0, accessExpiresAt - Date.now() - REFRESH_MARGIN_MS),
    );
    return () => clearTimeout(timer);
  }, [user, accessExpiresAt]);

  const login = useCallback(
    async (email: string, password: string) => {
      const session = await identityService.login(email, password);
      setSessionEndReason(undefined);
      startSession(session);
    },
    [startSession],
  );

  const logout = useCallback(async () => {
    const refreshToken = tokenStorage.getRefreshToken();
    if (refreshToken !== null) {
      // 204 even for an unknown token; a failure (server unreachable) must not keep the user in.
      await identityService.logout(refreshToken).catch(() => undefined);
    }
    tokenStorage.clear();
    setSessionEndReason(undefined);
    setAccessExpiresAt(null);
    setUser(null);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isAuthenticated: user !== null,
      login,
      logout,
      hasRole: (...roles: Role[]) => userHasRole(user, ...roles),
      updateUser: setUser,
      isInitializing,
      sessionExpired: sessionEndReason !== undefined,
      sessionEndReason,
      // Identity mock only (teammates working offline). Both flags are build-time constants, so in
      // production builds and real-identity builds this and the demo accounts are dropped.
      devLoginAs:
        IS_DEV && MOCK_IDENTITY
          ? async (role: Role) => {
              const account = DEMO_ACCOUNTS.find((demo) => demo.role === role)!;
              await login(account.email, account.password);
            }
          : undefined,
    }),
    [user, login, logout, isInitializing, sessionEndReason],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components -- hook lives with its provider
export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used inside <AuthProvider>.');
  }
  return context;
}
