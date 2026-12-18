// Shared layer (M1). A user as identity-service returns it (UserResponse, services/identity-service).
export type Role = 'ADMIN' | 'TRAINER' | 'LEARNER';

export const ROLES: readonly Role[] = ['ADMIN', 'TRAINER', 'LEARNER'];

export type UserStatus = 'ACTIVE' | 'INACTIVE';

export interface User {
  /** UUID (seed users: 00000000-0000-4000-8000-0000000000NN, docs/SEED_USERS.md). */
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  /** A set: one or more roles. Check with hasAnyRole / userHasRole (auth/roles.ts), never [0]. */
  roles: Role[];
  status: UserStatus;
  /** ISO-8601, UTC. */
  createdAt: string;
  /** ISO-8601, UTC; null before the first login. */
  lastLoginAt: string | null;
}
