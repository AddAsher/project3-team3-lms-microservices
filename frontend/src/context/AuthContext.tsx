/*
 * Who is logged in, for the whole app. Other modules use only `user`, `isAuthenticated`,
 * `hasRole(...)` and `logout()` — those keep their names, types and behaviour.
 *
 * - login(email, password) calls identityService.login and stores the token (tokenStorage:
 *   memory + sessionStorage, never localStorage).
 * - On start, a stored, unexpired token is turned back into a user via identityService.getMe();
 *   `isInitializing` is true meanwhile so ProtectedRoute doesn't bounce you to /login.
 * - When the token expires the user is logged out automatically and `sessionExpired` is set, so
 *   the login page can say "Your session expired".
 * - The same happens when the backend answers 401 to any request other than login/register
 *   (expired, invalid or revoked token): apiClient calls the listener registered below. A 403
 *   never logs out. Whether identityService uses the mock or the real API doesn't matter here.
 * - `sessionEndReason` says why the session ended: 'role_changed' for a 401 ROLE_CHANGED (an admin
 *   changed the role; roles only change through a new login), 'expired' for everything else.
 *   `sessionExpired` stays true in both cases, exactly as before.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { DEMO_ACCOUNTS } from '../mocks/identity';
import { onUnauthorized } from '../services/apiClient';
import { IS_DEV, USE_MOCK_API } from '../services/env';
import { identityService } from '../services/identityService';
import { tokenStorage } from '../services/tokenStorage';
import type { Role, User } from '../types/auth';

export interface AuthContextValue {
  user: User | null;
  isAuthenticated: boolean;
  /** Logs in with credentials; throws the service's ApiError on failure (the page shows it). */
  login: (email: string, password: string) => Promise<void>;
  logout: () => void;
  hasRole: (...roles: Role[]) => boolean;
  /** Replace the stored user, e.g. after editing the profile (refreshes the Topbar name). */
  updateUser: (user: User) => void;
  /** True while a saved session is being restored on app start. */
  isInitializing: boolean;
  /** True after an automatic logout because the session expired (reset by login/logout). */
  sessionExpired: boolean;
  /** Why the last session ended on its own (undefined after login/logout). Additive to sessionExpired. */
  sessionEndReason?: SessionEndReason;
  /**
   * Dev + mock API only (DevRoleSwitcher): log in as the demo account for a role. Undefined with
   * the real API (change role = log out, log in) and in production builds.
   */
  devLoginAs?: (role: Role) => Promise<void>;
}

/** 'role_changed': 401 ROLE_CHANGED (log in again to get the new role); 'expired': any other end. */
export type SessionEndReason = 'expired' | 'role_changed';

/** The reason for a 401 reported by apiClient (or the identity mock). */
function reasonFor(code?: string): SessionEndReason {
  return code === 'ROLE_CHANGED' ? 'role_changed' : 'expired';
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [isInitializing, setIsInitializing] = useState(() => tokenStorage.get() !== null);
  const [sessionEndReason, setSessionEndReason] = useState<SessionEndReason | undefined>(undefined);

  // The backend says the session is gone (401 outside login/register): log out and say why.
  // ProtectedRoute then sends the user to /login, which shows "Your session expired" (or "Your
  // role was changed" for ROLE_CHANGED).
  useEffect(
    () =>
      onUnauthorized((code) => {
        tokenStorage.clear();
        setUser(null);
        setSessionEndReason(reasonFor(code));
      }),
    [],
  );

  // Restore a saved session (same tab, after a refresh).
  useEffect(() => {
    if (tokenStorage.get() === null) return;
    let cancelled = false;
    identityService
      .getMe()
      .then((me) => {
        if (!cancelled) setUser(me);
      })
      .catch(() => tokenStorage.clear())
      .finally(() => {
        if (!cancelled) setIsInitializing(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Auto-logout when the token expires.
  useEffect(() => {
    const expiresAt = tokenStorage.getExpiresAt();
    if (!user || expiresAt === null) return;
    const timer = setTimeout(
      () => {
        tokenStorage.clear();
        setUser(null);
        setSessionEndReason('expired');
      },
      Math.max(0, expiresAt - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [user]);

  const login = useCallback(async (email: string, password: string) => {
    const session = await identityService.login(email, password);
    tokenStorage.set(session.token, session.expiresAt);
    setSessionEndReason(undefined);
    setUser(session.user);
  }, []);

  const logout = useCallback(() => {
    tokenStorage.clear();
    setSessionEndReason(undefined);
    setUser(null);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isAuthenticated: user !== null,
      login,
      logout,
      hasRole: (...roles: Role[]) => user !== null && roles.includes(user.role),
      updateUser: setUser,
      isInitializing,
      sessionExpired: sessionEndReason !== undefined,
      sessionEndReason,
      // Mock mode only (teammates working offline). With the real API a role changes only through
      // log out → log in. Both flags are build-time constants, so in production builds (IS_DEV is
      // false) and in real-API builds this function and the demo accounts it uses are dropped.
      devLoginAs:
        IS_DEV && USE_MOCK_API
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
