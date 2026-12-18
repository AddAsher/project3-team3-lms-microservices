// identityApi against a mocked apiClient: method, URL, params, body, response mapping, errors.
import { createApiError } from '../apiError';
import { apiClient } from '../apiClient';
import { identityApi } from './identityApi';

jest.mock('../apiClient', () => ({
  apiClient: { get: jest.fn(), post: jest.fn(), put: jest.fn(), delete: jest.fn() },
}));

const http = apiClient as unknown as Record<'get' | 'post' | 'put' | 'delete', jest.Mock>;

const user = {
  id: 8,
  firstName: 'Elena',
  lastName: 'Novak',
  email: 'learner1@lms.test',
  role: 'LEARNER',
  isActive: true,
  createdAt: '2026-09-09T09:00:00Z',
};

const page = { content: [user], page: 0, size: 10, totalElements: 1, totalPages: 1 };

describe('identityApi', () => {
  beforeEach(() => jest.resetAllMocks());

  test('login: POST /auth/login with a trimmed lower-case email and the password as typed', async () => {
    const session = { token: 'header.payload.signature', expiresAt: 1_796_378_400_000, user };
    http.post.mockResolvedValue({ data: session });

    await expect(identityApi.login('  Learner1@LMS.test ', ' Pass word1 ')).resolves.toEqual(
      session,
    );
    expect(http.post).toHaveBeenCalledWith('/auth/login', {
      email: 'learner1@lms.test',
      password: ' Pass word1 ',
    });
  });

  test('register: POST /auth/register with only the four expected fields; returns the user', async () => {
    http.post.mockResolvedValue({ data: user });
    const request = {
      firstName: ' Elena ',
      lastName: ' Novak ',
      email: ' Elena@LMS.test ',
      password: 'Secret123',
      confirmPassword: 'Secret123',
    };

    await expect(identityApi.register(request)).resolves.toEqual(user);
    expect(http.post).toHaveBeenCalledWith('/auth/register', {
      firstName: 'Elena',
      lastName: 'Novak',
      email: 'elena@lms.test',
      password: 'Secret123',
    });
  });

  test('getMe: GET /users/me', async () => {
    http.get.mockResolvedValue({ data: user });
    await expect(identityApi.getMe()).resolves.toEqual(user);
    expect(http.get).toHaveBeenCalledWith('/users/me');
  });

  test('updateProfile: PUT /users/{id} with trimmed names only', async () => {
    http.put.mockResolvedValue({ data: { ...user, firstName: 'Ella' } });
    await expect(
      identityApi.updateProfile(8, { firstName: ' Ella ', lastName: 'Novak ' }),
    ).resolves.toMatchObject({ firstName: 'Ella' });
    expect(http.put).toHaveBeenCalledWith('/users/8', { firstName: 'Ella', lastName: 'Novak' });
  });

  test('changePassword: PUT /users/{id}/password; a 204 resolves to undefined', async () => {
    http.put.mockResolvedValue({ status: 204, data: '' });
    await expect(
      identityApi.changePassword(8, { currentPassword: 'Old12345', newPassword: 'New12345' }),
    ).resolves.toBeUndefined();
    expect(http.put).toHaveBeenCalledWith('/users/8/password', {
      currentPassword: 'Old12345',
      newPassword: 'New12345',
    });
  });

  test('listUsers: GET /users with page and size only when no filter is set', async () => {
    http.get.mockResolvedValue({ data: page });
    await expect(identityApi.listUsers({ page: 2, size: 10 })).resolves.toEqual(page);
    expect(http.get).toHaveBeenCalledWith('/users', { params: { page: 2, size: 10 } });
  });

  test('listUsers: passes a trimmed search, the role and active (false included)', async () => {
    http.get.mockResolvedValue({ data: page });
    await identityApi.listUsers({
      page: 0,
      size: 1,
      search: '  novak ',
      role: 'LEARNER',
      active: false,
    });
    expect(http.get).toHaveBeenCalledWith('/users', {
      params: { page: 0, size: 1, search: 'novak', role: 'LEARNER', active: false },
    });
  });

  test('listUsers: omits an empty or blank search', async () => {
    http.get.mockResolvedValue({ data: page });
    await identityApi.listUsers({ page: 0, size: 10, search: '   ', active: true });
    expect(http.get).toHaveBeenCalledWith('/users', {
      params: { page: 0, size: 10, active: true },
    });
  });

  test('updateUserRole: PUT /users/{id}/role with { role }', async () => {
    http.put.mockResolvedValue({ data: { ...user, role: 'TRAINER' } });
    await expect(identityApi.updateUserRole(8, 'TRAINER')).resolves.toMatchObject({
      role: 'TRAINER',
    });
    expect(http.put).toHaveBeenCalledWith('/users/8/role', { role: 'TRAINER' });
  });

  test('setUserActive(false): DELETE /users/{id} (soft delete) returns the updated user', async () => {
    http.delete.mockResolvedValue({ status: 200, data: { ...user, isActive: false } });
    await expect(identityApi.setUserActive(8, false)).resolves.toMatchObject({ isActive: false });
    expect(http.delete).toHaveBeenCalledWith('/users/8');
    expect(http.put).not.toHaveBeenCalled();
  });

  test('setUserActive(true): PUT /users/{id}/activate returns the updated user', async () => {
    http.put.mockResolvedValue({ data: { ...user, isActive: true } });
    await expect(identityApi.setUserActive(26, true)).resolves.toMatchObject({ isActive: true });
    expect(http.put).toHaveBeenCalledWith('/users/26/activate');
    expect(http.delete).not.toHaveBeenCalled();
  });

  test.each([
    ['login', () => identityApi.login('a@b.co', 'x'), 'post'],
    [
      'register',
      () =>
        identityApi.register({
          firstName: 'A',
          lastName: 'B',
          email: 'a@b.co',
          password: 'Secret123',
        }),
      'post',
    ],
    ['getMe', () => identityApi.getMe(), 'get'],
    ['updateProfile', () => identityApi.updateProfile(1, { firstName: 'A', lastName: 'B' }), 'put'],
    [
      'changePassword',
      () => identityApi.changePassword(1, { currentPassword: 'a', newPassword: 'b' }),
      'put',
    ],
    ['listUsers', () => identityApi.listUsers({ page: 0, size: 10 }), 'get'],
    ['updateUserRole', () => identityApi.updateUserRole(1, 'ADMIN'), 'put'],
    ['setUserActive(false)', () => identityApi.setUserActive(1, false), 'delete'],
    ['setUserActive(true)', () => identityApi.setUserActive(1, true), 'put'],
  ] as const)(
    '%s passes the ApiError from apiClient through unchanged',
    async (_name, call, method) => {
      const failure = createApiError(
        400,
        'CANNOT_MODIFY_SELF',
        'You cannot change your own role',
        '/x',
      );
      http[method].mockRejectedValue(failure);
      await expect(call()).rejects.toBe(failure);
    },
  );
});
