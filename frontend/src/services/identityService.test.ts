// The in-memory identity mock, through identityService (USE_MOCK_API is true in Jest). It must
// behave like the real API: same checks, codes and messages (see identity/identityMock.ts).
// login() is covered test-first in identityService.login.test.ts (TDD evidence).
import { DEMO_PASSWORD } from '../mocks/identity';
import { onUnauthorized } from './apiClient';
import { MESSAGES } from './identity/identityMock';
import { identityService, resetMockStore } from './identityService';
import { tokenStorage } from './tokenStorage';

async function actAs(email: string) {
  const { token, expiresAt, user } = await identityService.login(email, DEMO_PASSWORD);
  tokenStorage.set(token, expiresAt);
  return user;
}

describe('identityService (mock)', () => {
  beforeEach(() => resetMockStore());
  afterEach(() => tokenStorage.clear());

  describe('login validation', () => {
    test('400 VALIDATION_FAILED for a missing or malformed email and a missing password', async () => {
      await expect(identityService.login(' ', '')).rejects.toMatchObject({
        status: 400,
        code: 'VALIDATION_FAILED',
        fieldErrors: { email: MESSAGES.emailRequired, password: MESSAGES.passwordRequired },
      });
      await expect(identityService.login('nope', 'x')).rejects.toMatchObject({
        status: 400,
        fieldErrors: { email: 'Enter a valid email address' },
      });
    });
  });

  describe('register', () => {
    const newUser = {
      firstName: '  Robin ',
      lastName: 'Hale',
      email: ' New.Learner@LMS.test ',
      password: 'Secret123',
    };

    test('creates an active LEARNER with the next id that can then log in', async () => {
      const user = await identityService.register(newUser);
      expect(user).toEqual({
        id: 28,
        firstName: 'Robin',
        lastName: 'Hale',
        email: 'new.learner@lms.test',
        role: 'LEARNER',
        isActive: true,
        createdAt: expect.any(String),
      });
      const { user: loggedIn } = await identityService.login('new.learner@lms.test', 'Secret123');
      expect(loggedIn.id).toBe(28);
    });

    test('rejects an existing email (any case) with 409 EMAIL_EXISTS', async () => {
      await expect(
        identityService.register({ ...newUser, email: 'LEARNER1@lms.test' }),
      ).rejects.toMatchObject({ status: 409, code: 'EMAIL_EXISTS', message: MESSAGES.emailExists });
    });

    test.each([
      [{ firstName: ' ' }, { firstName: 'First name is required' }],
      [{ firstName: ' R ' }, { firstName: 'First name must be 2–50 characters' }],
      [{ lastName: '' }, { lastName: 'Last name is required' }],
      [{ lastName: 'x'.repeat(51) }, { lastName: 'Last name must be 2–50 characters' }],
      [{ email: '' }, { email: 'Email is required' }],
      [{ email: 'not-an-email' }, { email: 'Enter a valid email address' }],
      [{ email: `${'a'.repeat(250)}@b.co` }, { email: 'Email must be at most 254 characters' }],
      [{ password: '' }, { password: 'Password is required' }],
      [{ password: 'short1' }, { password: 'Password must be at least 8 characters' }],
      [{ password: `a1${'b'.repeat(71)}` }, { password: 'Password must be at most 72 characters' }],
      [{ password: 'lettersonly' }, { password: MESSAGES.passwordWeak }],
    ])('rejects invalid input %p with the backend message', async (override, fieldErrors) => {
      await expect(identityService.register({ ...newUser, ...override })).rejects.toMatchObject({
        status: 400,
        code: 'VALIDATION_FAILED',
        message: 'Please fix the highlighted fields',
        fieldErrors,
      });
    });

    test('reports every invalid field at once, like Bean Validation', async () => {
      const error = await identityService
        .register({ firstName: '', lastName: 'x', email: 'bad', password: 'short' })
        .catch((caught: unknown) => caught);
      expect(error).toMatchObject({
        fieldErrors: {
          firstName: 'First name is required',
          lastName: 'Last name must be 2–50 characters',
          email: 'Enter a valid email address',
          password: 'Password must be at least 8 characters',
        },
      });
    });
  });

  describe('getMe and the 401 codes', () => {
    test('returns the user behind the stored token', async () => {
      await actAs('trainer1@lms.test');
      await expect(identityService.getMe()).resolves.toMatchObject({ id: 3, role: 'TRAINER' });
    });

    test('UNAUTHORIZED without a token, INVALID_TOKEN for an unreadable one', async () => {
      await expect(identityService.getMe()).rejects.toMatchObject({
        status: 401,
        code: 'UNAUTHORIZED',
        message: 'Authentication is required',
      });
      tokenStorage.set('not-a-mock-token');
      await expect(identityService.getMe()).rejects.toMatchObject({
        status: 401,
        code: 'INVALID_TOKEN',
        message: 'Your session is not valid. Please log in again',
      });
    });

    test('TOKEN_EXPIRED once the token has expired', async () => {
      tokenStorage.set(`mock.8.${Date.now() - 1}.LEARNER`);
      await expect(identityService.getMe()).rejects.toMatchObject({
        status: 401,
        code: 'TOKEN_EXPIRED',
        message: 'Your session has expired. Please log in again',
      });
    });

    test('UNAUTHORIZED for an unknown user or one deactivated after logging in', async () => {
      tokenStorage.set(`mock.999.${Date.now() + 60_000}.LEARNER`);
      await expect(identityService.getMe()).rejects.toMatchObject({ code: 'UNAUTHORIZED' });

      await actAs('admin1@lms.test');
      await identityService.setUserActive(9, false);
      tokenStorage.set(`mock.9.${Date.now() + 60_000}.LEARNER`);
      await expect(identityService.getMe()).rejects.toMatchObject({
        status: 401,
        code: 'UNAUTHORIZED',
      });
    });

    test('INVALID_TOKEN for an old-format token without a role', async () => {
      tokenStorage.set(`mock.8.${Date.now() + 60_000}`);
      await expect(identityService.getMe()).rejects.toMatchObject({ code: 'INVALID_TOKEN' });
    });

    test('ROLE_CHANGED when an admin changed the role after login (like the backend)', async () => {
      const learnerSession = await identityService.login('learner2@lms.test', DEMO_PASSWORD);
      await actAs('admin1@lms.test');
      await identityService.updateUserRole(9, 'TRAINER');

      const listener = jest.fn();
      const stop = onUnauthorized(listener);
      tokenStorage.set(learnerSession.token, learnerSession.expiresAt);
      await expect(identityService.getMe()).rejects.toMatchObject({
        status: 401,
        code: 'ROLE_CHANGED',
        message: 'Your role was changed. Please log in again.',
        path: '/api/v1/users/me',
      });
      expect(listener).toHaveBeenCalledWith('ROLE_CHANGED');
      expect(tokenStorage.get()).toBeNull();
      stop();

      // Logging in again issues a token with the new role, which works.
      await expect(actAs('learner2@lms.test')).resolves.toMatchObject({ id: 9, role: 'TRAINER' });
      await expect(identityService.getMe()).resolves.toMatchObject({ id: 9, role: 'TRAINER' });
    });

    test('a 401 reports the session as gone (like apiClient does), clearing the token', async () => {
      const listener = jest.fn();
      const stop = onUnauthorized(listener);
      tokenStorage.set('not-a-mock-token');
      await expect(identityService.getMe()).rejects.toMatchObject({ status: 401 });
      expect(listener).toHaveBeenCalledTimes(1);
      expect(tokenStorage.get()).toBeNull();
      stop();
    });

    test('login and register never report the session as gone', async () => {
      const listener = jest.fn();
      const stop = onUnauthorized(listener);
      await expect(identityService.login('learner1@lms.test', 'Wrong1234')).rejects.toMatchObject({
        status: 401,
      });
      await expect(
        identityService.register({
          firstName: 'Ann',
          lastName: 'Lee',
          email: 'learner1@lms.test',
          password: 'Secret123',
        }),
      ).rejects.toMatchObject({ status: 409 });
      expect(listener).not.toHaveBeenCalled();
      stop();
    });
  });

  describe('updateProfile', () => {
    test('lets users rename themselves (trimmed)', async () => {
      await actAs('learner1@lms.test');
      const user = await identityService.updateProfile(8, {
        firstName: ' Ella ',
        lastName: 'Nova',
      });
      expect(user).toMatchObject({ id: 8, firstName: 'Ella', lastName: 'Nova' });
      await expect(identityService.getMe()).resolves.toMatchObject({ firstName: 'Ella' });
    });

    test('lets an admin rename someone else', async () => {
      await actAs('admin1@lms.test');
      await expect(
        identityService.updateProfile(9, { firstName: 'Noel', lastName: 'Kim' }),
      ).resolves.toMatchObject({ firstName: 'Noel' });
    });

    test('403 when a non-admin edits someone else', async () => {
      await actAs('learner1@lms.test');
      await expect(
        identityService.updateProfile(9, { firstName: 'Xavi', lastName: 'Young' }),
      ).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN', message: MESSAGES.forbidden });
    });

    test('404 for an unknown user; 400 for invalid names (checked before ownership)', async () => {
      await actAs('admin1@lms.test');
      await expect(
        identityService.updateProfile(999, { firstName: 'Anna', lastName: 'Bell' }),
      ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND', message: 'User 999 not found' });
      await expect(
        identityService.updateProfile(1, { firstName: '', lastName: ' ' }),
      ).rejects.toMatchObject({
        status: 400,
        fieldErrors: { firstName: 'First name is required', lastName: 'Last name is required' },
      });
      await actAs('learner1@lms.test');
      await expect(
        identityService.updateProfile(9, { firstName: 'X', lastName: 'Young' }),
      ).rejects.toMatchObject({
        status: 400,
        fieldErrors: { firstName: 'First name must be 2–50 characters' },
      });
    });
  });

  describe('changePassword', () => {
    test('changes the password so only the new one works', async () => {
      await actAs('learner1@lms.test');
      await identityService.changePassword(8, {
        currentPassword: DEMO_PASSWORD,
        newPassword: 'NewPass123',
      });
      await expect(identityService.login('learner1@lms.test', 'NewPass123')).resolves.toBeTruthy();
      await expect(identityService.login('learner1@lms.test', DEMO_PASSWORD)).rejects.toMatchObject(
        { status: 401 },
      );
    });

    test('400 INVALID_CURRENT_PASSWORD (not 401) for a wrong current password', async () => {
      await actAs('learner1@lms.test');
      await expect(
        identityService.changePassword(8, { currentPassword: 'nope', newPassword: 'NewPass123' }),
      ).rejects.toEqual({
        timestamp: expect.any(String),
        status: 400,
        code: 'INVALID_CURRENT_PASSWORD',
        message: 'Current password is incorrect',
        path: '/api/v1/users/8/password',
        fieldErrors: { currentPassword: 'Current password is incorrect' },
      });
      expect(tokenStorage.get()).not.toBeNull();
    });

    test('400 on newPassword when it equals the current one', async () => {
      await actAs('learner1@lms.test');
      await expect(
        identityService.changePassword(8, {
          currentPassword: DEMO_PASSWORD,
          newPassword: DEMO_PASSWORD,
        }),
      ).rejects.toMatchObject({
        status: 400,
        code: 'VALIDATION_FAILED',
        fieldErrors: { newPassword: 'New password must be different from the current one' },
      });
    });

    test('400 for a missing current password or a weak new one', async () => {
      await actAs('learner1@lms.test');
      await expect(
        identityService.changePassword(8, { currentPassword: '', newPassword: 'abc1' }),
      ).rejects.toMatchObject({
        status: 400,
        fieldErrors: {
          currentPassword: 'Current password is required',
          newPassword: 'Password must be at least 8 characters',
        },
      });
    });

    test('owner only: 403 even for an admin changing someone else', async () => {
      await actAs('admin1@lms.test');
      await expect(
        identityService.changePassword(8, {
          currentPassword: DEMO_PASSWORD,
          newPassword: 'New12345',
        }),
      ).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
    });
  });

  describe('listUsers', () => {
    beforeEach(() => actAs('admin1@lms.test'));

    test('pages through all 27 users, 0-based, sorted by id', async () => {
      const first = await identityService.listUsers({ page: 0, size: 10 });
      expect(first).toMatchObject({ page: 0, size: 10, totalElements: 27, totalPages: 3 });
      expect(first.content.map((user) => user.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
      const last = await identityService.listUsers({ page: 2, size: 10 });
      expect(last.content.map((user) => user.id)).toEqual([21, 22, 23, 24, 25, 26, 27]);
    });

    test('filters by role and active status', async () => {
      const trainers = await identityService.listUsers({ page: 0, size: 50, role: 'TRAINER' });
      expect(trainers.totalElements).toBe(5);
      const inactive = await identityService.listUsers({ page: 0, size: 50, active: false });
      expect(inactive.content.map((user) => user.id)).toEqual([26, 27]);
      const active = await identityService.listUsers({ page: 0, size: 50, active: true });
      expect(active.totalElements).toBe(25);
    });

    test('searches name and email, case-insensitive', async () => {
      const byName = await identityService.listUsers({ page: 0, size: 10, search: ' NOVAK ' });
      expect(byName.content.map((user) => user.id)).toEqual([8]);
      const byEmail = await identityService.listUsers({ page: 0, size: 10, search: 'trainer' });
      expect(byEmail.totalElements).toBe(5);
      const none = await identityService.listUsers({ page: 0, size: 10, search: 'zzz' });
      expect(none).toMatchObject({ content: [], totalElements: 0, totalPages: 0 });
    });

    test('400 for page < 0 or size outside 1–100', async () => {
      await expect(identityService.listUsers({ page: -1, size: 0 })).rejects.toMatchObject({
        status: 400,
        fieldErrors: { page: 'Page must be 0 or more', size: 'Size must be between 1 and 100' },
      });
      await expect(identityService.listUsers({ page: 0, size: 101 })).rejects.toMatchObject({
        fieldErrors: { size: 'Size must be between 1 and 100' },
      });
    });

    test('never exposes passwords and returns copies', async () => {
      const { content } = await identityService.listUsers({ page: 0, size: 1 });
      expect(content[0]).not.toHaveProperty('password');
      content[0].firstName = 'Hacked';
      const again = await identityService.listUsers({ page: 0, size: 1 });
      expect(again.content[0].firstName).toBe('Priya');
    });
  });

  describe('admin-only calls', () => {
    test('401 without a token and 403 for a non-admin', async () => {
      await expect(identityService.listUsers({ page: 0, size: 10 })).rejects.toMatchObject({
        status: 401,
      });
      await actAs('trainer1@lms.test');
      await expect(identityService.listUsers({ page: 0, size: 10 })).rejects.toMatchObject({
        status: 403,
        code: 'FORBIDDEN',
      });
      await expect(identityService.updateUserRole(8, 'ADMIN')).rejects.toMatchObject({
        status: 403,
      });
      await expect(identityService.setUserActive(8, false)).rejects.toMatchObject({
        status: 403,
      });
    });

    test('updateUserRole changes a role (same role = no change), but not your own', async () => {
      await actAs('admin1@lms.test');
      await expect(identityService.updateUserRole(8, 'TRAINER')).resolves.toMatchObject({
        id: 8,
        role: 'TRAINER',
      });
      await expect(identityService.updateUserRole(8, 'TRAINER')).resolves.toMatchObject({
        role: 'TRAINER',
      });
      await expect(identityService.updateUserRole(2, 'LEARNER')).resolves.toMatchObject({
        id: 2,
        role: 'LEARNER',
      });
      await expect(identityService.updateUserRole(1, 'LEARNER')).rejects.toMatchObject({
        status: 400,
        code: 'CANNOT_MODIFY_SELF',
        message: 'You cannot change your own role',
        fieldErrors: { role: 'You cannot change your own role' },
      });
      await expect(identityService.updateUserRole(999, 'LEARNER')).rejects.toMatchObject({
        status: 404,
        path: '/api/v1/users/999/role',
      });
    });

    test('setUserActive deactivates (soft delete) and reactivates, but not yourself', async () => {
      await actAs('admin1@lms.test');
      await expect(identityService.setUserActive(8, false)).resolves.toMatchObject({
        isActive: false,
      });
      await expect(identityService.setUserActive(8, false)).resolves.toMatchObject({
        isActive: false,
      });
      await expect(identityService.login('learner1@lms.test', DEMO_PASSWORD)).rejects.toMatchObject(
        { status: 403, code: 'ACCOUNT_INACTIVE' },
      );
      await expect(identityService.setUserActive(26, true)).resolves.toMatchObject({
        isActive: true,
      });
      await expect(identityService.setUserActive(2, false)).resolves.toMatchObject({
        isActive: false,
      });
      await expect(identityService.setUserActive(1, false)).rejects.toMatchObject({
        status: 400,
        code: 'CANNOT_MODIFY_SELF',
        path: '/api/v1/users/1',
        fieldErrors: { active: 'You cannot deactivate yourself' },
      });
      await expect(identityService.setUserActive(1, true)).rejects.toMatchObject({
        code: 'CANNOT_MODIFY_SELF',
        fieldErrors: { active: 'You cannot change your own status' },
      });
      await expect(identityService.setUserActive(999, true)).rejects.toMatchObject({
        status: 404,
        path: '/api/v1/users/999/activate',
      });
    });
  });

  test('waits MOCK_LATENCY_MS before answering when it is set', async () => {
    jest.useFakeTimers();
    try {
      let service!: typeof identityService;
      jest.isolateModules(() => {
        jest.doMock('./env', () => ({
          __esModule: true,
          MOCK_LATENCY_MS: 300,
          USE_MOCK_API: true,
        }));
        // eslint-disable-next-line @typescript-eslint/no-require-imports -- isolated re-import
        service = require('./identityService').identityService;
      });
      const settled = jest.fn();
      const pending = service.login('learner1@lms.test', DEMO_PASSWORD).then(settled);
      await jest.advanceTimersByTimeAsync(299);
      expect(settled).not.toHaveBeenCalled();
      await jest.advanceTimersByTimeAsync(1);
      await pending;
      expect(settled).toHaveBeenCalled();
    } finally {
      jest.dontMock('./env');
      jest.useRealTimers();
    }
  });
});
