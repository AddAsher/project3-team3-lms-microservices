// Test helpers (not used by the app). Jest only.
import { DEMO_ACCOUNTS, identityUsers } from '../mocks/identity';
import { resetMockStore, SESSION_DURATION_MS } from '../services/identityService';
import { tokenStorage } from '../services/tokenStorage';
import type { Role, User } from '../types/auth';

/** The demo user for a role (admin1 / trainer1 / learner1). */
export function demoUser(role: Role): User {
  const email = DEMO_ACCOUNTS.find((account) => account.role === role)!.email;
  return identityUsers.find((user) => user.email === email)!;
}

/**
 * Starts a test already signed in: stores a mock token exactly like a real login would, so
 * <AuthProvider> restores the session via identityService.getMe() (use findBy* queries).
 */
export function signInAs(role: Role): User {
  const user = demoUser(role);
  const expiresAt = Date.now() + SESSION_DURATION_MS;
  tokenStorage.set(`mock.${user.id}.${expiresAt}.${user.role}`, expiresAt);
  return user;
}

/** Signs out and restores the seeded mock users. Call in afterEach. */
export function clearSession(): void {
  tokenStorage.clear();
  sessionStorage.clear();
  localStorage.clear();
  resetMockStore();
}
