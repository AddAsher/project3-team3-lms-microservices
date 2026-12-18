/*
 * identityApi — identity-service through the gateway (apiClient: base URL, Bearer token, errors as
 * ApiError, 401 refresh/retry/logout). Used when VITE_MOCK_IDENTITY is not 'true'.
 *
 * - Inputs are normalised like the mock does (trimmed names, trimmed lower-case emails; passwords
 *   are sent exactly as typed) and only the fields identity-service expects are sent.
 * - Responses are identity-service's JSON as-is (UserResponse = User, LoginResponse).
 * - Errors are not handled here: apiClient rejects with an ApiError and the pages show it.
 */
import { apiClient } from '../../api/client';
import type { PageResponse } from '../../types/api';
import type { Role, User, UserStatus } from '../../types/auth';
import type {
  ChangePasswordRequest,
  IdentityImplementation,
  ListUsersParams,
  LoginResponse,
  RegisterRequest,
  UpdateProfileRequest,
} from './identityTypes';

const normalizeEmail = (email: string) => email.trim().toLowerCase();

/** Query parameters for GET /admin/users: empty search and unset filters are left out. */
function listParams({ page, size, search, role, status }: ListUsersParams) {
  const term = search?.trim();
  return {
    page,
    size,
    ...(term && { search: term }),
    ...(role && { role }),
    ...(status && { status }),
  };
}

export const identityApi: IdentityImplementation = {
  async login(email: string, password: string): Promise<LoginResponse> {
    const { data } = await apiClient.post<LoginResponse>('/auth/login', {
      email: normalizeEmail(email),
      password,
    });
    return data;
  },

  /** Rotates the refresh token: the one sent stops working. */
  async refresh(refreshToken: string): Promise<LoginResponse> {
    const { data } = await apiClient.post<LoginResponse>('/auth/refresh', { refreshToken });
    return data;
  },

  /** 204, also for an unknown token. */
  async logout(refreshToken: string): Promise<void> {
    await apiClient.post('/auth/logout', { refreshToken });
  },

  /** 201 with the new user (an active LEARNER). No tokens: the caller logs in next. */
  async register({ firstName, lastName, email, password }: RegisterRequest): Promise<User> {
    const { data } = await apiClient.post<User>('/auth/register', {
      firstName: firstName.trim(),
      lastName: lastName.trim(),
      email: normalizeEmail(email),
      password,
    });
    return data;
  },

  async getMe(): Promise<User> {
    const { data } = await apiClient.get<User>('/users/me');
    return data;
  },

  async updateProfile({ firstName, lastName }: UpdateProfileRequest): Promise<User> {
    const { data } = await apiClient.patch<User>('/users/me', {
      firstName: firstName.trim(),
      lastName: lastName.trim(),
    });
    return data;
  },

  /** 204. identity-service signs out the caller's other sessions, not this one. */
  async changePassword({ currentPassword, newPassword }: ChangePasswordRequest): Promise<void> {
    await apiClient.put('/users/me/password', { currentPassword, newPassword });
  },

  async listUsers(params: ListUsersParams): Promise<PageResponse<User>> {
    const { data } = await apiClient.get<PageResponse<User>>('/admin/users', {
      params: listParams(params),
    });
    return data;
  },

  /** Replaces the whole role set (never empty). */
  async updateUserRoles(id: string, roles: Role[]): Promise<User> {
    const { data } = await apiClient.patch<User>(`/admin/users/${encodeURIComponent(id)}/roles`, {
      roles,
    });
    return data;
  },

  async setUserStatus(id: string, status: UserStatus): Promise<User> {
    const { data } = await apiClient.patch<User>(`/admin/users/${encodeURIComponent(id)}/status`, {
      status,
    });
    return data;
  },
};
