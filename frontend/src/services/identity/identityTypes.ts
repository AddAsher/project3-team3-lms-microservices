// Request/response types shared by identityService and its two implementations (mock and api).
// They mirror identity-service's DTOs (services/identity-service/.../api/dto). There is no
// contracts/openapi/identity-service.yaml yet, so they are written by hand (docs/FRONTEND.md).
import type { SessionTokens } from '../../auth/tokenStorage';
import type { PageResponse } from '../../types/api';
import type { Role, User, UserStatus } from '../../types/auth';

/** POST /auth/login and /auth/refresh: a token pair (expiries in epoch ms) and the user. */
export interface LoginResponse extends SessionTokens {
  tokenType: string;
  user: User;
}

export interface RegisterRequest {
  firstName: string;
  lastName: string;
  email: string;
  password: string;
}

export interface UpdateProfileRequest {
  firstName: string;
  lastName: string;
}

export interface ChangePasswordRequest {
  currentPassword: string;
  newPassword: string;
}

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
