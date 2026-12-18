// Shared layer (M1). A user as identity-service returns it: the generated types from
// contracts/openapi/identity-service.yaml (`npm run gen:api`), under the names the app uses.
import type { components } from '../api/types/identity-service';

type Schemas = components['schemas'];

/** ADMIN, TRAINER or LEARNER. */
export type Role = Schemas['Role'];

export const ROLES: readonly Role[] = ['ADMIN', 'TRAINER', 'LEARNER'];

/** ACTIVE or INACTIVE. */
export type UserStatus = Schemas['UserStatus'];

/**
 * UserResponse: `id` is a UUID (seed users: 00000000-0000-4000-8000-0000000000NN, docs/SEED_USERS.md);
 * `roles` is a set, one or more roles: check with hasAnyRole / userHasRole (auth/roles.ts), never [0];
 * `createdAt` and `lastLoginAt` are ISO-8601 UTC, `lastLoginAt` null before the first login.
 */
export type User = Schemas['UserResponse'];
