// Test helpers (not used by the app). Jest only.
import { tokenStorage } from '../auth/tokenStorage';
import { DEMO_ACCOUNTS, identityUsers } from '../mocks/identity';
import { issueMockSession } from '../services/identity/identityMock';
import { resetMockStore } from '../services/identityService';
import type { Role, User } from '../types/auth';

/** The demo user for a role (admin1 / trainer1 / learner1). */
export function demoUser(role: Role): User {
  const email = DEMO_ACCOUNTS.find((account) => account.role === role)!.email;
  return identityUsers.find((user) => user.email === email)!;
}

/**
 * Starts a test already signed in, like a page reload: a mock token pair is stored exactly as a
 * real login would, so <AuthProvider> restores the session (refresh, then getMe; use findBy*).
 */
export function signInAs(role: Role): User {
  const user = demoUser(role);
  tokenStorage.setSession(issueMockSession(user.id));
  return user;
}

/** Signs out and restores the seeded mock users. Call in afterEach. */
export function clearSession(): void {
  tokenStorage.clear();
  sessionStorage.clear();
  localStorage.clear();
  resetMockStore();
}

/** A P3 user for tests that mock useAuth: seed learner1 unless overridden. */
export function makeUser(overrides: Partial<User> = {}): User {
  return {
    id: '00000000-0000-4000-8000-000000000008',
    email: 'learner1@lms.test',
    firstName: 'Elena',
    lastName: 'Novak',
    roles: ['LEARNER'],
    status: 'ACTIVE',
    createdAt: '2026-09-09T09:00:00Z',
    lastLoginAt: null,
    ...overrides,
  };
}
