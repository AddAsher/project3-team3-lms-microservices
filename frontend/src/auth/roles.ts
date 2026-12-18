// Role checks for the shared layer (M1). A P3 user has a SET of roles (User.roles), so never
// compare a single role: use these helpers in pages, route guards and menus.
import { ROLES } from '../types/auth';
import type { Role, User } from '../types/auth';

type WithRoles = Pick<User, 'roles'> | null | undefined;

/** True when the user (signed in) has at least one of `roles`. */
export function userHasRole(user: WithRoles, ...roles: Role[]): boolean {
  return !!user && user.roles.some((role) => roles.includes(role));
}

/**
 * The rule every protected route and menu uses: no `allowed` list (or an empty one) = any signed-in
 * user; otherwise at least one of the user's roles must be listed. Signed out = never allowed.
 */
export function isAllowed(
  userRoles: readonly Role[] | null | undefined,
  allowed?: readonly Role[],
): boolean {
  if (!userRoles || userRoles.length === 0) return false;
  return !allowed || allowed.length === 0 || userRoles.some((role) => allowed.includes(role));
}

/** The user's highest role (ADMIN > TRAINER > LEARNER), for one-role displays such as the dashboard. */
export function primaryRole(user: Pick<User, 'roles'>): Role {
  return ROLES.find((role) => user.roles.includes(role)) ?? 'LEARNER';
}

/** The roles in a fixed order (ADMIN, TRAINER, LEARNER), e.g. for badges. */
export function sortRoles(roles: readonly Role[]): Role[] {
  return ROLES.filter((role) => roles.includes(role));
}
