/*
 * identityService — the ONLY way M1 pages get identity data. Callers never know which
 * implementation answers; both keep the same signatures and throw the same ApiError shape.
 *
 *   VITE_USE_MOCK_API=true  → identity/identityMock.ts: in-memory, seeded with the 27 demo users,
 *                             no backend needed (Jest, offline demos).
 *   VITE_USE_MOCK_API=false → identity/identityApi.ts: real calls through apiClient (base URL,
 *                             Bearer token, errors mapped by toApiError, global 401 → logout).
 *
 *   login           POST   /auth/login
 *   register        POST   /auth/register
 *   getMe           GET    /users/me
 *   updateProfile   PUT    /users/{id}
 *   changePassword  PUT    /users/{id}/password          (204)
 *   listUsers       GET    /users?page&size&search&role&active
 *   updateUserRole  PUT    /users/{id}/role
 *   setUserActive   DELETE /users/{id} (deactivate, soft delete) / PUT /users/{id}/activate
 *
 * Failures reject with an ApiError: 401 INVALID_CREDENTIALS (login), 401 UNAUTHORIZED /
 * TOKEN_EXPIRED / INVALID_TOKEN (session gone: the app logs out by itself), 403 ACCOUNT_INACTIVE,
 * 403 FORBIDDEN, 400 VALIDATION_FAILED / INVALID_CURRENT_PASSWORD / CANNOT_MODIFY_SELF,
 * 404 NOT_FOUND, 409 EMAIL_EXISTS / LAST_ADMIN, 0 NETWORK_ERROR (backend unreachable).
 */
import type { Role } from '../types/auth';
import { USE_MOCK_API } from './env';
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
export { resetMockStore, SESSION_DURATION_MS } from './identity/identityMock';

/** The implementation in use. Read on every call, so a test can flip USE_MOCK_API. */
function implementation(): IdentityImplementation {
  return USE_MOCK_API ? identityMock : identityApi;
}

export const identityService: IdentityImplementation = {
  login: (email: string, password: string) => implementation().login(email, password),
  register: (request) => implementation().register(request),
  getMe: () => implementation().getMe(),
  updateProfile: (id, request) => implementation().updateProfile(id, request),
  changePassword: (id, request) => implementation().changePassword(id, request),
  listUsers: (params) => implementation().listUsers(params),
  updateUserRole: (id: number, role: Role) => implementation().updateUserRole(id, role),
  setUserActive: (id: number, active: boolean) => implementation().setUserActive(id, active),
};
