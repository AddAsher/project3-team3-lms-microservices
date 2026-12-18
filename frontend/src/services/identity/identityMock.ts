/*
 * identityMock — an in-memory identity-service (seeded from src/mocks/identity.ts) with a small
 * simulated delay. Used when VITE_MOCK_IDENTITY=true (or VITE_USE_MOCK_API=true), in Jest and for
 * offline demos. It mirrors identity-service and the gateway so pages behave the same either way:
 * the same error codes, statuses and messages (services/identity-service/README.md).
 *
 * - Tokens: access `mock.<userId>.<seq>.<expiresAt>` (15 min), refresh
 *   `mock-refresh.<userId>.<seq>.<expiresAt>` (7 days, single use, rotated on refresh). Login,
 *   refresh and logout work like the real ones. The refresh token describes itself, so a page
 *   reload (which resets this in-memory store) keeps the session, like P2's mock did.
 * - Lockout: 5 wrong passwords lock the account for 15 minutes (423 ACCOUNT_LOCKED + Retry-After).
 * - Revocation like the gateway: a role or status change revokes the user's refresh tokens, and
 *   their older access tokens get 401 TOKEN_REVOKED.
 * - Like the real services the mock checks the caller's token and roles itself, and like apiClient
 *   it ends the session on a 401 (endSession → AuthProvider logs out).
 */
import { endSession } from '../../api/client';
import { createApiError } from '../../api/errors';
import { tokenStorage } from '../../auth/tokenStorage';
import { DEMO_PASSWORD, identityUsers } from '../../mocks/identity';
import type { ApiError, PageResponse } from '../../types/api';
import type { Role, User, UserStatus } from '../../types/auth';
import { MOCK_LATENCY_MS } from '../env';
import type {
  ChangePasswordRequest,
  IdentityImplementation,
  ListUsersParams,
  LoginResponse,
  RegisterRequest,
  UpdateProfileRequest,
} from './identityTypes';

/** Access tokens last 15 minutes, refresh tokens 7 days (identity-service, D-13/D-14). */
export const ACCESS_TOKEN_TTL_MS = 15 * 60 * 1000;
export const REFRESH_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** 5 wrong passwords in a row lock the account for 15 minutes. */
export const MAX_FAILED_LOGINS = 5;
export const LOCK_DURATION_MS = 15 * 60 * 1000;

const API = '/api/v1';

/** identity-service's messages (IdentityValidation, AuthService, UserService, AdminUserService). */
export const MESSAGES = {
  validation: 'Validation failed',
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
  accountLocked: 'Too many failed logins. Try again later',
  emailExists: 'An account with this email already exists',
  refreshInvalid: 'Refresh token is invalid or expired',
  authenticationRequired: 'Authentication required',
  tokenInvalid: 'The access token is invalid or has expired',
  tokenRevoked: 'Your access was changed. Please sign in again.',
  forbidden: 'Access denied',
  rolesRequired: 'At least one role is required',
  ownRoles: 'You cannot change your own roles',
  ownStatus: 'You cannot change your own status',
  lastAdmin: "The last active admin can't be demoted or deactivated",
  pagination: 'Invalid pagination: page >= 0 and size 1-100',
} as const;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PASSWORD_PATTERN = /^(?=.*[A-Za-z])(?=.*\d)/;

interface StoredUser extends User {
  password: string;
  failedLogins: number;
  lockedUntil: number;
  /** Access tokens with a lower sequence number are revoked (gateway: tokens-valid-after). */
  validFromSeq: number;
}

let store: StoredUser[] | null = null;
/** Refresh tokens already used or logged out (single use). */
let spentRefreshTokens = new Set<string>();
/** Orders token issues and revocations, so "issued before the change" never depends on the clock. */
let seq = 0;
let nextUserNumber = 28;

/** Restores the seeded users and forgets every token (tests call this in beforeEach). */
export function resetMockStore(): void {
  store = identityUsers.map((user) => ({
    ...user,
    roles: [...user.roles],
    password: DEMO_PASSWORD,
    failedLogins: 0,
    lockedUntil: 0,
    validFromSeq: 0,
  }));
  spentRefreshTokens = new Set();
  seq = 0;
  nextUserNumber = 28;
}

/**
 * The store, seeded on first use. Not seeded at import time on purpose: a top-level call would
 * count as a side effect, so builds with identity on the real API would keep this file and the
 * demo users even though nothing uses the mock.
 */
function users(): StoredUser[] {
  if (store === null) resetMockStore();
  return store!;
}

const latency = () =>
  MOCK_LATENCY_MS > 0
    ? new Promise<void>((resolve) => setTimeout(resolve, MOCK_LATENCY_MS))
    : Promise.resolve();

/** Public copy of a stored user (never the password or lockout fields). */
function toUser({
  id,
  email,
  firstName,
  lastName,
  roles,
  status,
  createdAt,
  lastLoginAt,
}: StoredUser): User {
  return { id, email, firstName, lastName, roles: [...roles], status, createdAt, lastLoginAt };
}

function isActive(user: StoredUser): boolean {
  return user.status === 'ACTIVE';
}

function findUser(id: string, path: string): StoredUser {
  const user = users().find((candidate) => candidate.id === id);
  if (!user) throw createApiError(404, 'NOT_FOUND', `User ${id} not found`, path);
  return user;
}

function withRetryAfter(error: ApiError, seconds: number): ApiError {
  return { ...error, retryAfterSeconds: seconds };
}

/** A 401 the gateway would send: the session is over (like apiClient, tell AuthProvider). */
function unauthorized(code: string, message: string, path: string): never {
  endSession(code === 'TOKEN_REVOKED' ? 'revoked' : 'expired');
  throw { ...createApiError(401, code, message, path), rejectedBy: 'api-gateway' };
}

function issueTokens(user: StoredUser): LoginResponse {
  const now = Date.now();
  seq += 1;
  const expiresAt = now + ACCESS_TOKEN_TTL_MS;
  const refreshExpiresAt = now + REFRESH_TOKEN_TTL_MS;
  const refreshToken = `mock-refresh.${user.id}.${seq}.${refreshExpiresAt}`;
  return {
    accessToken: `mock.${user.id}.${seq}.${expiresAt}`,
    tokenType: 'Bearer',
    expiresAt,
    refreshToken,
    refreshExpiresAt,
    user: toUser(user),
  };
}

/** Tests only (test-utils/session.ts): a signed-in session for a seeded user, without a login call. */
export function issueMockSession(userId: string): LoginResponse {
  const user = users().find((candidate) => candidate.id === userId);
  if (!user) throw new Error(`No mock user ${userId}`);
  return issueTokens(user);
}

/** Role or status change: refresh tokens revoked, older access tokens get TOKEN_REVOKED. */
function revokeSessions(user: StoredUser): void {
  seq += 1;
  user.validFromSeq = seq;
}

/**
 * Who is calling? Like the gateway: no token → UNAUTHORIZED, unreadable or expired → INVALID_TOKEN,
 * issued before a role or status change → TOKEN_REVOKED.
 */
function requireCaller(path: string): StoredUser {
  const token = tokenStorage.getAccessToken();
  if (!token) unauthorized('UNAUTHORIZED', MESSAGES.authenticationRequired, path);
  const match = /^mock\.([0-9a-f-]{36})\.(\d+)\.(\d+)$/.exec(token);
  if (!match || Number(match[3]) <= Date.now()) {
    unauthorized('INVALID_TOKEN', MESSAGES.tokenInvalid, path);
  }
  const caller = users().find((user) => user.id === match[1]);
  if (!caller) unauthorized('INVALID_TOKEN', MESSAGES.tokenInvalid, path);
  if (Number(match[2]) < caller.validFromSeq) {
    unauthorized('TOKEN_REVOKED', MESSAGES.tokenRevoked, path);
  }
  return caller;
}

function requireAdmin(caller: StoredUser, path: string): void {
  if (!caller.roles.includes('ADMIN')) {
    throw {
      ...createApiError(403, 'FORBIDDEN', MESSAGES.forbidden, path),
      rejectedBy: 'api-gateway',
    };
  }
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

function cannotModifySelf(path: string, field: 'roles' | 'status', message: string): never {
  throw createApiError(400, 'CANNOT_MODIFY_SELF', message, path, { [field]: message });
}

function emailError(email: string): string | undefined {
  const value = email.trim();
  if (!value) return MESSAGES.emailRequired;
  if (email.length > 254) return MESSAGES.emailTooLong;
  return EMAIL_PATTERN.test(value) ? undefined : MESSAGES.emailInvalid;
}

function nameError(name: string, required: string, length: string): string | undefined {
  const value = name.trim();
  if (!value) return required;
  return value.length < 2 || value.length > 50 ? length : undefined;
}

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

/** 409 LAST_ADMIN unless another active admin exists (AdminUserService.requireAnotherActiveAdmin). */
export function requireAnotherActiveAdmin(all: readonly User[], path: string): void {
  const activeAdmins = all.filter(
    (user) => user.roles.includes('ADMIN') && user.status === 'ACTIVE',
  );
  if (activeAdmins.length <= 1) throw createApiError(409, 'LAST_ADMIN', MESSAGES.lastAdmin, path);
}

const sameRoles = (a: readonly Role[], b: readonly Role[]) =>
  a.length === b.length && a.every((role) => b.includes(role));

export const identityMock: IdentityImplementation = {
  async login(email: string, password: string): Promise<LoginResponse> {
    await latency();
    const path = `${API}/auth/login`;
    rejectInvalid(path, {
      email: emailError(email),
      password: password ? undefined : MESSAGES.passwordRequired,
    });
    const user = users().find((u) => u.email === email.trim().toLowerCase());
    // Same error for an unknown email and a wrong password: don't reveal which accounts exist.
    if (!user) throw createApiError(401, 'INVALID_CREDENTIALS', MESSAGES.invalidCredentials, path);
    const now = Date.now();
    if (user.lockedUntil > now) {
      const seconds = Math.ceil((user.lockedUntil - now) / 1000);
      throw withRetryAfter(
        createApiError(423, 'ACCOUNT_LOCKED', MESSAGES.accountLocked, path),
        seconds,
      );
    }
    if (user.password !== password) {
      user.failedLogins += 1;
      if (user.failedLogins >= MAX_FAILED_LOGINS) {
        user.failedLogins = 0;
        user.lockedUntil = now + LOCK_DURATION_MS;
      }
      throw createApiError(401, 'INVALID_CREDENTIALS', MESSAGES.invalidCredentials, path);
    }
    if (!isActive(user)) {
      throw createApiError(403, 'ACCOUNT_INACTIVE', MESSAGES.accountInactive, path);
    }
    user.failedLogins = 0;
    user.lastLoginAt = new Date(now).toISOString();
    return issueTokens(user);
  },

  async refresh(refreshToken: string): Promise<LoginResponse> {
    await latency();
    const path = `${API}/auth/refresh`;
    const match = /^mock-refresh\.([0-9a-f-]{36})\.(\d+)\.(\d+)$/.exec(refreshToken);
    const spent = spentRefreshTokens.has(refreshToken);
    spentRefreshTokens.add(refreshToken); // single use
    const user = match && users().find((candidate) => candidate.id === match[1]);
    const valid =
      user &&
      !spent &&
      isActive(user) &&
      Number(match[3]) > Date.now() &&
      Number(match[2]) >= user.validFromSeq; // revoked by a role or status change
    if (!valid) throw createApiError(401, 'INVALID_REFRESH_TOKEN', MESSAGES.refreshInvalid, path);
    return issueTokens(user);
  },

  async logout(refreshToken: string): Promise<void> {
    await latency();
    spentRefreshTokens.add(refreshToken);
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
    if (users().some((user) => user.email === normalizedEmail)) {
      throw createApiError(409, 'EMAIL_EXISTS', MESSAGES.emailExists, path);
    }
    const user: StoredUser = {
      id: `10000000-0000-4000-8000-${String(nextUserNumber++).padStart(12, '0')}`,
      email: normalizedEmail,
      firstName: firstName.trim(),
      lastName: lastName.trim(),
      roles: ['LEARNER'],
      status: 'ACTIVE',
      createdAt: new Date().toISOString(),
      lastLoginAt: null,
      password,
      failedLogins: 0,
      lockedUntil: 0,
      validFromSeq: 0,
    };
    users().push(user);
    return toUser(user);
  },

  async getMe(): Promise<User> {
    await latency();
    return toUser(requireCaller(`${API}/users/me`));
  },

  async updateProfile({ firstName, lastName }: UpdateProfileRequest): Promise<User> {
    await latency();
    const path = `${API}/users/me`;
    const caller = requireCaller(path);
    rejectInvalid(path, nameErrors(firstName, lastName));
    caller.firstName = firstName.trim();
    caller.lastName = lastName.trim();
    return toUser(caller);
  },

  async changePassword({ currentPassword, newPassword }: ChangePasswordRequest): Promise<void> {
    await latency();
    const path = `${API}/users/me/password`;
    const caller = requireCaller(path);
    rejectInvalid(path, {
      currentPassword: currentPassword ? undefined : MESSAGES.currentPasswordRequired,
      newPassword: passwordError(newPassword),
    });
    // 400, not 401: a 401 means "session gone" and would sign the user out.
    if (caller.password !== currentPassword) {
      throw createApiError(
        400,
        'INVALID_CURRENT_PASSWORD',
        MESSAGES.currentPasswordIncorrect,
        path,
        {
          currentPassword: MESSAGES.currentPasswordIncorrect,
        },
      );
    }
    rejectInvalid(path, {
      newPassword: newPassword === currentPassword ? MESSAGES.newPasswordUnchanged : undefined,
    });
    caller.password = newPassword;
  },

  async listUsers({
    page,
    size,
    search,
    role,
    status,
  }: ListUsersParams): Promise<PageResponse<User>> {
    await latency();
    const path = `${API}/admin/users`;
    const caller = requireCaller(path);
    requireAdmin(caller, path);
    if (page < 0 || size < 1 || size > 100) {
      throw createApiError(400, 'BAD_REQUEST', MESSAGES.pagination, path);
    }
    const term = search?.trim().toLowerCase() ?? '';
    const matches = users()
      .filter((user) => !role || user.roles.includes(role))
      .filter((user) => !status || user.status === status)
      .filter(
        (user) =>
          !term || `${user.firstName} ${user.lastName} ${user.email}`.toLowerCase().includes(term),
      )
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
    return {
      content: matches.slice(page * size, page * size + size).map(toUser),
      page,
      size,
      totalElements: matches.length,
      totalPages: Math.ceil(matches.length / size),
    };
  },

  async updateUserRoles(id: string, roles: Role[]): Promise<User> {
    await latency();
    const path = `${API}/admin/users/${id}/roles`;
    const caller = requireCaller(path);
    requireAdmin(caller, path);
    rejectInvalid(path, { roles: roles.length === 0 ? MESSAGES.rolesRequired : undefined });
    if (caller.id === id) cannotModifySelf(path, 'roles', MESSAGES.ownRoles);
    const user = findUser(id, path);
    if (sameRoles(user.roles, roles)) return toUser(user);
    if (isActive(user) && user.roles.includes('ADMIN') && !roles.includes('ADMIN')) {
      requireAnotherActiveAdmin(users(), path);
    }
    user.roles = [...new Set(roles)];
    revokeSessions(user);
    return toUser(user);
  },

  /** ACTIVE also clears a login lockout. */
  async setUserStatus(id: string, status: UserStatus): Promise<User> {
    await latency();
    const path = `${API}/admin/users/${id}/status`;
    const caller = requireCaller(path);
    requireAdmin(caller, path);
    if (caller.id === id) cannotModifySelf(path, 'status', MESSAGES.ownStatus);
    const user = findUser(id, path);
    if (user.status === status) return toUser(user);
    if (status === 'INACTIVE' && user.roles.includes('ADMIN'))
      requireAnotherActiveAdmin(users(), path);
    user.status = status;
    if (status === 'ACTIVE') {
      user.failedLogins = 0;
      user.lockedUntil = 0;
    }
    revokeSessions(user);
    return toUser(user);
  },
};
