/*
 * identityService — the ONLY way pages get identity data. Callers never know which implementation
 * answers; both keep the same signatures and throw the same ApiError shape.
 *
 *   VITE_MOCK_IDENTITY=true  → identity/identityMock.ts: in-memory, the 27 seed users (Jest,
 *                              offline demos). Also on with VITE_USE_MOCK_API=true.
 *   otherwise (default)      → identity/identityApi.ts: identity-service through the gateway.
 *
 *   login            POST  /auth/login                  401 INVALID_CREDENTIALS, 403 ACCOUNT_INACTIVE,
 *                                                       423 ACCOUNT_LOCKED (+ retryAfterSeconds)
 *   refresh          POST  /auth/refresh                401 INVALID_REFRESH_TOKEN
 *   logout           POST  /auth/logout                 (204, also for an unknown token)
 *   register         POST  /auth/register               201; 409 EMAIL_EXISTS
 *   getMe            GET   /users/me
 *   updateProfile    PATCH /users/me
 *   changePassword   PUT   /users/me/password           204; 400 INVALID_CURRENT_PASSWORD
 *   listUsers        GET   /admin/users?page&size&search&role&status
 *   updateUserRoles  PATCH /admin/users/{id}/roles      400 CANNOT_MODIFY_SELF, 409 LAST_ADMIN
 *   setUserStatus    PATCH /admin/users/{id}/status     400 CANNOT_MODIFY_SELF, 409 LAST_ADMIN
 *
 * Also everywhere: 400 VALIDATION_FAILED (fieldErrors), 429 RATE_LIMITED, 503 SERVICE_UNAVAILABLE,
 * 0 NETWORK_ERROR. 401 INVALID_TOKEN / TOKEN_REVOKED are handled by apiClient, not the pages.
 */
import { MOCK_IDENTITY } from './env';
import { identityApi } from './identity/identityApi';
import { identityMock } from './identity/identityMock';
import type { IdentityImplementation } from './identity/identityTypes';

export type {
  ChangePasswordRequest,
  ListUsersParams,
  LoginResponse,
  RegisterRequest,
  UpdateProfileRequest,
} from './identity/identityTypes';
export { ACCESS_TOKEN_TTL_MS, resetMockStore } from './identity/identityMock';

/** The implementation in use. Read on every call, so a test can flip MOCK_IDENTITY. */
function implementation(): IdentityImplementation {
  return MOCK_IDENTITY ? identityMock : identityApi;
}

export const identityService: IdentityImplementation = {
  login: (email, password) => implementation().login(email, password),
  refresh: (refreshToken) => implementation().refresh(refreshToken),
  logout: (refreshToken) => implementation().logout(refreshToken),
  register: (request) => implementation().register(request),
  getMe: () => implementation().getMe(),
  updateProfile: (request) => implementation().updateProfile(request),
  changePassword: (request) => implementation().changePassword(request),
  listUsers: (params) => implementation().listUsers(params),
  updateUserRoles: (id, roles) => implementation().updateUserRoles(id, roles),
  setUserStatus: (id, status) => implementation().setUserStatus(id, status),
};
