// identityApi against a mocked apiClient: method, URL, params, body, response mapping, errors.
import { createApiError } from '../../api/errors';
import { apiClient } from '../../api/client';
import { makeUser } from '../../test-utils/session';
import { identityApi } from './identityApi';

jest.mock('../../api/client', () => ({
  apiClient: { get: jest.fn(), post: jest.fn(), put: jest.fn(), patch: jest.fn() },
}));

type Method = 'get' | 'post' | 'put' | 'patch';
const http = apiClient as unknown as Record<Method, jest.Mock>;

const user = makeUser();
const ID = user.id;
const page = { content: [user], page: 0, size: 10, totalElements: 1, totalPages: 1 };
const tokens = {
  accessToken: 'header.payload.signature',
  tokenType: 'Bearer',
  expiresAt: 1_796_378_400_000,
  refreshToken: 'opaque-refresh',
  refreshExpiresAt: 1_796_983_200_000,
  user,
};

describe('identityApi', () => {
  beforeEach(() => jest.resetAllMocks());

  test('login: POST /auth/login with a trimmed lower-case email and the password as typed', async () => {
    http.post.mockResolvedValue({ data: tokens });
    await expect(identityApi.login('  Learner1@LMS.test ', ' Pass word1 ')).resolves.toEqual(
      tokens,
    );
    expect(http.post).toHaveBeenCalledWith('/auth/login', {
      email: 'learner1@lms.test',
      password: ' Pass word1 ',
    });
  });

  test('refresh: POST /auth/refresh with the refresh token; returns the new pair', async () => {
    http.post.mockResolvedValue({ data: tokens });
    await expect(identityApi.refresh('old-refresh')).resolves.toEqual(tokens);
    expect(http.post).toHaveBeenCalledWith('/auth/refresh', { refreshToken: 'old-refresh' });
  });

  test('logout: POST /auth/logout with the refresh token', async () => {
    http.post.mockResolvedValue({ status: 204, data: '' });
    await expect(identityApi.logout('opaque-refresh')).resolves.toBeUndefined();
    expect(http.post).toHaveBeenCalledWith('/auth/logout', { refreshToken: 'opaque-refresh' });
  });

  test('register: POST /auth/register with only the four expected fields; returns the user', async () => {
    http.post.mockResolvedValue({ status: 201, data: user });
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

  test('updateProfile: PATCH /users/me with trimmed names only', async () => {
    http.patch.mockResolvedValue({ data: { ...user, firstName: 'Ella' } });
    await expect(
      identityApi.updateProfile({ firstName: ' Ella ', lastName: 'Novak ' }),
    ).resolves.toMatchObject({ firstName: 'Ella' });
    expect(http.patch).toHaveBeenCalledWith('/users/me', { firstName: 'Ella', lastName: 'Novak' });
  });

  test('changePassword: PUT /users/me/password; a 204 resolves to undefined', async () => {
    http.put.mockResolvedValue({ status: 204, data: '' });
    await expect(
      identityApi.changePassword({ currentPassword: 'Old12345', newPassword: 'New12345' }),
    ).resolves.toBeUndefined();
    expect(http.put).toHaveBeenCalledWith('/users/me/password', {
      currentPassword: 'Old12345',
      newPassword: 'New12345',
    });
  });

  test('listUsers: GET /admin/users with page and size only when no filter is set', async () => {
    http.get.mockResolvedValue({ data: page });
    await expect(identityApi.listUsers({ page: 2, size: 10 })).resolves.toEqual(page);
    expect(http.get).toHaveBeenCalledWith('/admin/users', { params: { page: 2, size: 10 } });
  });

  test('listUsers: passes a trimmed search, the role and the status', async () => {
    http.get.mockResolvedValue({ data: page });
    await identityApi.listUsers({
      page: 0,
      size: 1,
      search: '  novak ',
      role: 'LEARNER',
      status: 'INACTIVE',
    });
    expect(http.get).toHaveBeenCalledWith('/admin/users', {
      params: { page: 0, size: 1, search: 'novak', role: 'LEARNER', status: 'INACTIVE' },
    });
  });

  test('listUsers: omits an empty or blank search', async () => {
    http.get.mockResolvedValue({ data: page });
    await identityApi.listUsers({ page: 0, size: 10, search: '   ', status: 'ACTIVE' });
    expect(http.get).toHaveBeenCalledWith('/admin/users', {
      params: { page: 0, size: 10, status: 'ACTIVE' },
    });
  });

  test('updateUserRoles: PATCH /admin/users/{id}/roles with the whole role set', async () => {
    http.patch.mockResolvedValue({ data: { ...user, roles: ['LEARNER', 'TRAINER'] } });
    await expect(identityApi.updateUserRoles(ID, ['LEARNER', 'TRAINER'])).resolves.toMatchObject({
      roles: ['LEARNER', 'TRAINER'],
    });
    expect(http.patch).toHaveBeenCalledWith(`/admin/users/${ID}/roles`, {
      roles: ['LEARNER', 'TRAINER'],
    });
  });

  test('setUserStatus: PATCH /admin/users/{id}/status with { status }', async () => {
    http.patch.mockResolvedValue({ data: { ...user, status: 'INACTIVE' } });
    await expect(identityApi.setUserStatus(ID, 'INACTIVE')).resolves.toMatchObject({
      status: 'INACTIVE',
    });
    expect(http.patch).toHaveBeenCalledWith(`/admin/users/${ID}/status`, { status: 'INACTIVE' });
  });

  test('ids are URL-encoded in the path', async () => {
    http.patch.mockResolvedValue({ data: user });
    await identityApi.setUserStatus('a/b', 'ACTIVE');
    expect(http.patch).toHaveBeenCalledWith('/admin/users/a%2Fb/status', { status: 'ACTIVE' });
  });

  test.each([
    ['login', () => identityApi.login('a@b.co', 'x'), 'post'],
    ['refresh', () => identityApi.refresh('r'), 'post'],
    ['logout', () => identityApi.logout('r'), 'post'],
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
    ['updateProfile', () => identityApi.updateProfile({ firstName: 'A', lastName: 'B' }), 'patch'],
    [
      'changePassword',
      () => identityApi.changePassword({ currentPassword: 'a', newPassword: 'b' }),
      'put',
    ],
    ['listUsers', () => identityApi.listUsers({ page: 0, size: 10 }), 'get'],
    ['updateUserRoles', () => identityApi.updateUserRoles(ID, ['ADMIN']), 'patch'],
    ['setUserStatus', () => identityApi.setUserStatus(ID, 'INACTIVE'), 'patch'],
  ] as const)(
    '%s passes the ApiError from apiClient through unchanged',
    async (_name, call, method) => {
      const failure = createApiError(400, 'CANNOT_MODIFY_SELF', 'Not yourself', '/x');
      http[method].mockRejectedValue(failure);
      await expect(call()).rejects.toBe(failure);
    },
  );
});
