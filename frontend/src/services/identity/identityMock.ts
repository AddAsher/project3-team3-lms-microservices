/*
 * identityMock — the in-memory identity backend (seeded from src/mocks/identity.ts) with a small
 * simulated delay. Used when VITE_USE_MOCK_API=true (Jest, offline demos, teammates without a
 * backend). It mirrors the real API (backend/.../identity) so pages behave the same either way:
 * same checks in the same order (401 → 400 validation → 403 → 404 → business rules), same error
 * codes and the same message strings (IdentityValidation, UserService, AuthService).
 *
 * Like the real backend, the mock checks the caller's token and role itself — the UI hiding a
 * button is never the only protection. And like apiClient does for real requests, a 401 here
 * reports the session as gone (notifyUnauthorized → AuthContext logs out).
 */
import { DEMO_PASSWORD, identityUsers } from '../../mocks/identity';
import type { PageResponse } from '../../types/api';
import type { Role, User } from '../../types/auth';
import { notifyUnauthorized } from '../apiClient';
import { createApiError } from '../apiError';
import { MOCK_LATENCY_MS } from '../env';
import { tokenStorage } from '../tokenStorage';
import type {
  ChangePasswordRequest,
  IdentityImplementation,
  ListUsersParams,
  LoginResponse,
  RegisterRequest,
  UpdateProfileRequest,
} from './identityTypes';

/** Mock session length (the real backend's JWT also lasts 30 minutes). */
export const SESSION_DURATION_MS = 30 * 60 * 1000;

const API = '/api/v1';

/** The backend's messages (IdentityValidation.java and the identity services), word for word. */
export const MESSAGES = {
  validation: 'Please fix the highlighted fields',
  emailRequired: 'Email is required',
  emailInvalid: 'Enter a valid email address',
  emailTooLong: 'Email must be at most 254 characters',
  firstNameRequired: 'First name is required',
  firstNameLength: 'First name must be 2–50 characters',
  lastNameRequired: 'Last name is required',
  lastNameLength: 'Last name must be 2–50 characters',
  passwordRequired: 'Password is required',
  passwordTooShort: 'Password must be at least 8 characters',
  passwordTooLong: 'Password must be at most 72 characters',
  passwordWeak: 'Password must contain at least one letter and one number',
  currentPasswordRequired: 'Current password is required',
  currentPasswordIncorrect: 'Current password is incorrect',
  newPasswordUnchanged: 'New password must be different from the current one',
  invalidCredentials: 'Invalid email or password',
  accountInactive: 'This account is inactive',
  emailExists: 'An account with this email already exists',
  authenticationRequired: 'Authentication is required',
  tokenExpired: 'Your session has expired. Please log in again',
  tokenInvalid: 'Your session is not valid. Please log in again',
  roleChanged: 'Your role was changed. Please log in again.',
  forbidden: 'You do not have permission to do that',
  ownRole: 'You cannot change your own role',
  deactivateSelf: 'You cannot deactivate yourself',
  ownStatus: 'You cannot change your own status',
  lastAdmin: "The last active admin can't be demoted or deactivated",
  pageMin: 'Page must be 0 or more',
  sizeRange: 'Size must be between 1 and 100',
} as const;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PASSWORD_PATTERN = /^(?=.*[A-Za-z])(?=.*\d)/;

interface StoredUser extends User {
  password: string;
}

let store: StoredUser[] | null = null;
let nextId = 1;

/** Restores the seeded users (tests call this in beforeEach). */
export function resetMockStore(): void {
  store = identityUsers.map((user) => ({ ...user, password: DEMO_PASSWORD }));
  nextId = Math.max(...store.map((user) => user.id)) + 1;
}

/**
 * The store, seeded on first use. Not seeded at import time on purpose: a top-level call would
 * count as a side effect, so production builds (VITE_USE_MOCK_API=false) would keep this file and
 * the demo users even though nothing uses the mock.
 */
function users(): StoredUser[] {
  if (store === null) resetMockStore();
  return store!;
}

const latency = () =>
  MOCK_LATENCY_MS > 0
    ? new Promise<void>((resolve) => setTimeout(resolve, MOCK_LATENCY_MS))
    : Promise.resolve();

/** Public copy of a stored user (never leaks the password, never shares the stored object). */
function toUser({ id, firstName, lastName, email, role, isActive, createdAt }: StoredUser): User {
  return { id, firstName, lastName, email, role, isActive, createdAt };
}

function findUser(id: number, path: string): StoredUser {
  const user = users().find((candidate) => candidate.id === id);
  if (!user) throw createApiError(404, 'NOT_FOUND', `User ${id} not found`, path);
  return user;
}

function unauthorized(code: string, message: string, path: string): never {
  notifyUnauthorized(code);
  throw createApiError(401, code, message, path);
}

/**
 * The mock's token: `mock.<userId>.<expiresAt>.<role>`. Like the real JWT's `role` claim, the role
 * is the one the user had at login, so a later role change is noticed (ROLE_CHANGED).
 */
function mockToken(user: StoredUser, expiresAt: number): string {
  return `mock.${user.id}.${expiresAt}.${user.role}`;
}

/**
 * Who is calling? Mirrors the backend's JWT filter: no token → UNAUTHORIZED, unreadable token →
 * INVALID_TOKEN, expired → TOKEN_EXPIRED, deleted/deactivated user → UNAUTHORIZED, role changed
 * since login → ROLE_CHANGED (roles only change through a new login).
 */
function requireCaller(path: string): StoredUser {
  const token = tokenStorage.get();
  if (!token) unauthorized('UNAUTHORIZED', MESSAGES.authenticationRequired, path);
  const match = /^mock\.(\d+)\.(\d+)\.(ADMIN|TRAINER|LEARNER)$/.exec(token);
  if (!match) unauthorized('INVALID_TOKEN', MESSAGES.tokenInvalid, path);
  if (Number(match[2]) <= Date.now()) unauthorized('TOKEN_EXPIRED', MESSAGES.tokenExpired, path);
  const caller = users().find((user) => user.id === Number(match[1]) && user.isActive);
  if (!caller) unauthorized('UNAUTHORIZED', MESSAGES.authenticationRequired, path);
  if (caller.role !== match[3]) unauthorized('ROLE_CHANGED', MESSAGES.roleChanged, path);
  return caller;
}

function forbidden(path: string): never {
  throw createApiError(403, 'FORBIDDEN', MESSAGES.forbidden, path);
}

function requireAdmin(caller: StoredUser, path: string): void {
  if (caller.role !== 'ADMIN') forbidden(path);
}

/** Owner or ADMIN, checked before any lookup (so IDs can't be probed). */
function requireOwnerOrAdmin(caller: StoredUser, id: number, path: string): void {
  if (caller.role !== 'ADMIN' && caller.id !== id) forbidden(path);
}

/** 400 VALIDATION_FAILED when any field has an error (all fields reported at once). */
function rejectInvalid(path: string, errors: Record<string, string | undefined>): void {
  const fieldErrors = Object.fromEntries(
    Object.entries(errors).filter((entry): entry is [string, string] => entry[1] !== undefined),
  );
  if (Object.keys(fieldErrors).length > 0) {
    throw createApiError(400, 'VALIDATION_FAILED', MESSAGES.validation, path, fieldErrors);
  }
}

function cannotModifySelf(path: string, field: 'role' | 'active', message: string): never {
  throw createApiError(400, 'CANNOT_MODIFY_SELF', message, path, { [field]: message });
}

/** Bean Validation on emails: required, at most 254 characters, something@something.something. */
function emailError(email: string): string | undefined {
  const value = email.trim();
  if (!value) return MESSAGES.emailRequired;
  if (email.length > 254) return MESSAGES.emailTooLong;
  return EMAIL_PATTERN.test(value) ? undefined : MESSAGES.emailInvalid;
}

/** Names: required, 2–50 characters once trimmed. */
function nameError(name: string, required: string, length: string): string | undefined {
  const value = name.trim();
  if (!value) return required;
  return value.length < 2 || value.length > 50 ? length : undefined;
}

/** New passwords: required, 8–72 characters, at least one letter and one number. */
function passwordError(password: string): string | undefined {
  if (!password) return MESSAGES.passwordRequired;
  if (password.length < 8) return MESSAGES.passwordTooShort;
  if (password.length > 72) return MESSAGES.passwordTooLong;
  return PASSWORD_PATTERN.test(password) ? undefined : MESSAGES.passwordWeak;
}

function nameErrors(firstName: string, lastName: string) {
  return {
    firstName: nameError(firstName, MESSAGES.firstNameRequired, MESSAGES.firstNameLength),
    lastName: nameError(lastName, MESSAGES.lastNameRequired, MESSAGES.lastNameLength),
  };
}

/**
 * 409 LAST_ADMIN when `users` has at most one active admin (UserService.requireAnotherActiveAdmin).
 * Only reachable by concurrent requests: the caller is an active admin too. Exported for tests.
 */
export function requireAnotherActiveAdmin(users: readonly User[], path: string): void {
  const activeAdmins = users.filter((user) => user.role === 'ADMIN' && user.isActive).length;
  if (activeAdmins <= 1) throw createApiError(409, 'LAST_ADMIN', MESSAGES.lastAdmin, path);
}

export const identityMock: IdentityImplementation = {
  async login(email: string, password: string): Promise<LoginResponse> {
    await latency();
    const path = `${API}/auth/login`;
    rejectInvalid(path, {
      email: emailError(email),
      password: password ? undefined : MESSAGES.passwordRequired,
    });
    const user = users().find((u) => u.email.toLowerCase() === email.trim().toLowerCase());
    // Same error for an unknown email and a wrong password: don't reveal which accounts exist.
    if (!user || user.password !== password) {
      throw createApiError(401, 'INVALID_CREDENTIALS', MESSAGES.invalidCredentials, path);
    }
    if (!user.isActive) {
      throw createApiError(403, 'ACCOUNT_INACTIVE', MESSAGES.accountInactive, path);
    }
    const expiresAt = Date.now() + SESSION_DURATION_MS;
    return { token: mockToken(user, expiresAt), expiresAt, user: toUser(user) };
  },

  async register({ firstName, lastName, email, password }: RegisterRequest): Promise<User> {
    await latency();
    const path = `${API}/auth/register`;
    rejectInvalid(path, {
      ...nameErrors(firstName, lastName),
      email: emailError(email),
      password: passwordError(password),
    });
    const normalizedEmail = email.trim().toLowerCase();
    if (users().some((user) => user.email.toLowerCase() === normalizedEmail)) {
      throw createApiError(409, 'EMAIL_EXISTS', MESSAGES.emailExists, path);
    }
    const user: StoredUser = {
      id: nextId++,
      firstName: firstName.trim(),
      lastName: lastName.trim(),
      email: normalizedEmail,
      role: 'LEARNER',
      isActive: true,
      createdAt: new Date().toISOString(),
      password,
    };
    users().push(user);
    return toUser(user);
  },

  async getMe(): Promise<User> {
    await latency();
    return toUser(requireCaller(`${API}/users/me`));
  },

  async updateProfile(id: number, { firstName, lastName }: UpdateProfileRequest): Promise<User> {
    await latency();
    const path = `${API}/users/${id}`;
    const caller = requireCaller(path);
    rejectInvalid(path, nameErrors(firstName, lastName));
    requireOwnerOrAdmin(caller, id, path);
    const user = findUser(id, path);
    user.firstName = firstName.trim();
    user.lastName = lastName.trim();
    return toUser(user);
  },

  /** Owner only: not even an admin can change someone else's password. */
  async changePassword(
    id: number,
    { currentPassword, newPassword }: ChangePasswordRequest,
  ): Promise<void> {
    await latency();
    const path = `${API}/users/${id}/password`;
    const caller = requireCaller(path);
    rejectInvalid(path, {
      currentPassword: currentPassword ? undefined : MESSAGES.currentPasswordRequired,
      newPassword: passwordError(newPassword),
    });
    if (caller.id !== id) forbidden(path);
    const user = findUser(id, path);
    // 400, not 401: a 401 means "session gone" and would log the user out.
    if (user.password !== currentPassword) {
      throw createApiError(
        400,
        'INVALID_CURRENT_PASSWORD',
        MESSAGES.currentPasswordIncorrect,
        path,
        { currentPassword: MESSAGES.currentPasswordIncorrect },
      );
    }
    rejectInvalid(path, {
      newPassword: newPassword === currentPassword ? MESSAGES.newPasswordUnchanged : undefined,
    });
    user.password = newPassword;
  },

  async listUsers({
    page,
    size,
    search,
    role,
    active,
  }: ListUsersParams): Promise<PageResponse<User>> {
    await latency();
    const path = `${API}/users`;
    const caller = requireCaller(path);
    rejectInvalid(path, {
      page: page < 0 ? MESSAGES.pageMin : undefined,
      size: size < 1 || size > 100 ? MESSAGES.sizeRange : undefined,
    });
    requireAdmin(caller, path);
    const term = search?.trim().toLowerCase() ?? '';
    const matches = users()
      .filter((user) => !role || user.role === role)
      .filter((user) => active === undefined || user.isActive === active)
      .filter(
        (user) =>
          !term || `${user.firstName} ${user.lastName} ${user.email}`.toLowerCase().includes(term),
      )
      .sort((a, b) => a.id - b.id);
    return {
      content: matches.slice(page * size, page * size + size).map(toUser),
      page,
      size,
      totalElements: matches.length,
      totalPages: Math.ceil(matches.length / size),
    };
  },

  async updateUserRole(id: number, role: Role): Promise<User> {
    await latency();
    const path = `${API}/users/${id}/role`;
    const caller = requireCaller(path);
    requireAdmin(caller, path);
    if (caller.id === id) cannotModifySelf(path, 'role', MESSAGES.ownRole);
    const user = findUser(id, path);
    if (user.role === role) return toUser(user);
    if (user.role === 'ADMIN' && user.isActive) requireAnotherActiveAdmin(users(), path);
    user.role = role;
    return toUser(user);
  },

  /** Deactivate = soft delete (DELETE /users/{id}); activate = PUT /users/{id}/activate. */
  async setUserActive(id: number, active: boolean): Promise<User> {
    await latency();
    const path = active ? `${API}/users/${id}/activate` : `${API}/users/${id}`;
    const caller = requireCaller(path);
    requireAdmin(caller, path);
    if (caller.id === id) {
      cannotModifySelf(path, 'active', active ? MESSAGES.ownStatus : MESSAGES.deactivateSelf);
    }
    const user = findUser(id, path);
    if (user.isActive === active) return toUser(user);
    if (!active && user.role === 'ADMIN') requireAnotherActiveAdmin(users(), path);
    user.isActive = active;
    return toUser(user);
  },
};
