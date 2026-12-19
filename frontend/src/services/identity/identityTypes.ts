// Request/response types shared by identityService and its two implementations (mock and api).
// The DTOs come from contracts/openapi/identity-service.yaml (generated: `npm run gen:api`);
// ListUsersParams and IdentityImplementation are the app's own.
import type { components } from '../../api/types/identity-service';
import type { PageResponse } from '../../types/api';
import type { Role, User, UserStatus } from '../../types/auth';

type Schemas = components['schemas'];

/** POST /auth/login and /auth/refresh: a token pair (expiries in epoch ms) and the user. */
export type LoginResponse = Schemas['LoginResponse'];

export type RegisterRequest = Schemas['RegisterRequest'];

export type UpdateProfileRequest = Schemas['UpdateProfileRequest'];

export type ChangePasswordRequest = Schemas['ChangePasswordRequest'];

/** GET /admin/users query. Unset filters are left out. */
export interface ListUsersParams {
  /** 0-based page index. */
  page: number;
  /** 1–100 (identity's default is 10). */
  size: number;
  /** Matches email, first or last name (case-insensitive). */
  search?: string;
  role?: Role;
  status?: UserStatus;
}

/** What both implementations (identityMock, identityApi) provide. Failures reject with an ApiError. */
export interface IdentityImplementation {
  login(email: string, password: string): Promise<LoginResponse>;
  refresh(refreshToken: string): Promise<LoginResponse>;
  logout(refreshToken: string): Promise<void>;
  register(request: RegisterRequest): Promise<User>;
  getMe(): Promise<User>;
  updateProfile(request: UpdateProfileRequest): Promise<User>;
  changePassword(request: ChangePasswordRequest): Promise<void>;
  listUsers(params: ListUsersParams): Promise<PageResponse<User>>;
  updateUserRoles(id: string, roles: Role[]): Promise<User>;
  setUserStatus(id: string, status: UserStatus): Promise<User>;
}
