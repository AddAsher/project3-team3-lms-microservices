// Request/response types shared by identityService and its two implementations (mock and api).
import type { PageResponse } from '../../types/api';
import type { Role, User } from '../../types/auth';

export interface LoginResponse {
  token: string;
  /** Expiry in epoch milliseconds. */
  expiresAt: number;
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

export interface ListUsersParams {
  /** 0-based page index. */
  page: number;
  size: number;
  /** Matches first name, last name or email (case-insensitive). */
  search?: string;
  role?: Role;
  active?: boolean;
}

/** What both implementations (identityMock, identityApi) provide. Failures reject with an ApiError. */
export interface IdentityImplementation {
  login(email: string, password: string): Promise<LoginResponse>;
  register(request: RegisterRequest): Promise<User>;
  getMe(): Promise<User>;
  updateProfile(id: number, request: UpdateProfileRequest): Promise<User>;
  changePassword(id: number, request: ChangePasswordRequest): Promise<void>;
  listUsers(params: ListUsersParams): Promise<PageResponse<User>>;
  updateUserRole(id: number, role: Role): Promise<User>;
  setUserActive(id: number, active: boolean): Promise<User>;
}
