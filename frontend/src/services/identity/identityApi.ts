/*
 * identityApi — the real identity backend, through the shared apiClient (base URL from
 * VITE_API_BASE_URL, Bearer token from tokenStorage). Used when VITE_USE_MOCK_API=false.
 *
 * - Inputs are normalised like the mock does (trimmed names, trimmed lower-case emails; passwords
 *   are sent exactly as typed) and only the fields the backend expects are sent.
 * - Responses are the backend's JSON as-is: UserResponse = User, PageResponse<UserResponse> =
 *   PageResponse<User> (field for field, checked against the running API).
 * - Errors are not handled here: apiClient's response interceptor rejects with an ApiError
 *   (toApiError) and handles a 401 on any non-auth request (logout, "session expired").
 * - Nothing here reads or depends on the token's format; storing it is AuthContext's job.
 */
import type { PageResponse } from '../../types/api';
import type { Role, User } from '../../types/auth';
import { apiClient } from '../apiClient';
import type {
  ChangePasswordRequest,
  IdentityImplementation,
  ListUsersParams,
  LoginResponse,
  RegisterRequest,
  UpdateProfileRequest,
} from './identityTypes';

const normalizeEmail = (email: string) => email.trim().toLowerCase();

/** Query parameters for GET /users: empty search and unset filters are left out. */
function listParams({ page, size, search, role, active }: ListUsersParams) {
  const term = search?.trim();
  return {
    page,
    size,
    ...(term && { search: term }),
    ...(role && { role }),
    ...(active !== undefined && { active }),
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

  async updateProfile(id: number, { firstName, lastName }: UpdateProfileRequest): Promise<User> {
    const { data } = await apiClient.put<User>(`/users/${id}`, {
      firstName: firstName.trim(),
      lastName: lastName.trim(),
    });
    return data;
  },

  /** 204 No Content on success. */
  async changePassword(
    id: number,
    { currentPassword, newPassword }: ChangePasswordRequest,
  ): Promise<void> {
    await apiClient.put(`/users/${id}/password`, { currentPassword, newPassword });
  },

  async listUsers(params: ListUsersParams): Promise<PageResponse<User>> {
    const { data } = await apiClient.get<PageResponse<User>>('/users', {
      params: listParams(params),
    });
    return data;
  },

  async updateUserRole(id: number, role: Role): Promise<User> {
    const { data } = await apiClient.put<User>(`/users/${id}/role`, { role });
    return data;
  },

  /** Deactivate = DELETE (soft delete), activate = PUT .../activate; both return the updated user. */
  async setUserActive(id: number, active: boolean): Promise<User> {
    const { data } = active
      ? await apiClient.put<User>(`/users/${id}/activate`)
      : await apiClient.delete<User>(`/users/${id}`);
    return data;
  },
};
