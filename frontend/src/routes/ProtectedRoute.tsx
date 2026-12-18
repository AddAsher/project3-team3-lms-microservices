import { useState } from 'react';
import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { Spinner } from '../components/atoms';
import { useAuth } from '../context/AuthContext';
import type { LoginLocationState } from '../pages/identity/authMessages';
import type { Role } from '../types/auth';
import { isRoleAllowed } from './access';

interface ProtectedRouteProps {
  children: ReactNode;
  /** Omit to allow any logged-in user. */
  roles?: Role[];
}

/**
 * Not logged in -> /login, remembering the page and its roles (`state.from`, `state.roles`), so
 * LoginPage can return there if the next user's role is allowed. A normal logout on this page
 * remembers nothing (the next login starts at "/"); a session the server or the timer ended
 * (`sessionEndReason` set) is remembered.
 * Logged in without a required role -> /unauthorized.
 * This is UX only: the backend must still check the token (401) and the role (403).
 */
export function ProtectedRoute({ children, roles }: ProtectedRouteProps) {
  const { isAuthenticated, isInitializing, user, sessionEndReason } = useAuth();
  const location = useLocation();
  // Whether a logged-in user has been on this page; adjusted during render (React's
  // "storing information from previous renders" pattern), so it's set before any logout.
  const [hadUser, setHadUser] = useState(false);
  if (isAuthenticated && !hadUser) setHadUser(true);

  if (isInitializing) {
    return (
      <div className="flex justify-center p-12">
        <Spinner label="Restoring your session…" />
      </div>
    );
  }
  if (!isAuthenticated) {
    const loggedOutHere = hadUser && sessionEndReason === undefined;
    const state: LoginLocationState | undefined = loggedOutHere
      ? undefined
      : { from: location, roles };
    return <Navigate to="/login" replace state={state} />;
  }
  if (!isRoleAllowed(user?.roles, roles)) {
    return <Navigate to="/unauthorized" replace />;
  }
  return <>{children}</>;
}
