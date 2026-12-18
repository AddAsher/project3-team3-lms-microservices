import type { Role } from '../types/auth';

/**
 * The role rule every protected route uses (ProtectedRoute, and LoginPage when it decides whether to
 * return to a remembered page): no `roles` (or an empty list) = any logged-in user; otherwise the
 * user's role must be listed. Signed out (`role` null/undefined) = never allowed.
 */
export function isRoleAllowed(role: Role | null | undefined, roles?: readonly Role[]): boolean {
  if (!role) return false;
  return !roles || roles.length === 0 || roles.includes(role);
}
