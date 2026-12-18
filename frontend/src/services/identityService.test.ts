// The in-memory identity mock, through identityService (MOCK_IDENTITY is true in Jest). It must
// behave like identity-service and the gateway: same checks, codes and messages
// (see identity/identityMock.ts). Login, refresh, logout and lockout: identityService.login.test.ts.
import { onSessionEnd } from '../api/client';
import { tokenStorage } from '../auth/tokenStorage';
import { DEMO_PASSWORD } from '../mocks/identity';
import { seedUserId } from '../mocks/seedUsers';
import { MESSAGES } from './identity/identityMock';
import { identityService, resetMockStore } from './identityService';

const ADMIN1 = seedUserId(1);
const ADMIN2 = seedUserId(2);
const TRAINER1 = seedUserId(3);
const LEARNER1 = seedUserId(8);
const LEARNER2 = seedUserId(9);
const UNKNOWN = '99999999-0000-4000-8000-000000000000';

async function actAs(email: string) {
  const session = await identityService.login(email, DEMO_PASSWORD);
  tokenStorage.setSession(session);
  return session;
}

describe('identityService (mock)', () => {
  beforeEach(() => resetMockStore());
  afterEach(() => tokenStorage.clear());

  describe('register', () => {
    const newUser = {
      firstName: '  Robin ',
      lastName: 'Hale',
      email: ' New.Learner@LMS.test ',
      password: 'Secret123',
    };

    test('creates an active LEARNER with a new UUID that can then log in', async () => {
      const user = await identityService.register(newUser);
      expect(user).toEqual({
        id: '10000000-0000-4000-8000-000000000028',
        firstName: 'Robin',
        lastName: 'Hale',
        email: 'new.learner@lms.test',
        roles: ['LEARNER'],
        status: 'ACTIVE',
        createdAt: expect.any(String),
        lastLoginAt: null,
      });
      const { user: loggedIn } = await identityService.login('new.learner@lms.test', 'Secret123');
      expect(loggedIn.id).toBe(user.id);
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
        message: MESSAGES.validation,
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

  describe('getMe and the gateway 401 codes', () => {
    test('returns the user behind the stored token', async () => {
      await actAs('trainer1@lms.test');
      await expect(identityService.getMe()).resolves.toMatchObject({
        id: TRAINER1,
        roles: ['TRAINER'],
      });
    });

    test('UNAUTHORIZED without a token; INVALID_TOKEN for an unreadable, expired or unknown one', async () => {
      await expect(identityService.getMe()).rejects.toMatchObject({
        status: 401,
        code: 'UNAUTHORIZED',
        rejectedBy: 'api-gateway',
      });
      const session = { expiresAt: 0, refreshToken: 'r', refreshExpiresAt: Date.now() + 60_000 };
      for (const accessToken of [
        'not-a-mock-token',
        `mock.${LEARNER1}.1.${Date.now() - 1}`,
        `mock.${UNKNOWN}.1.${Date.now() + 60_000}`,
      ]) {
        tokenStorage.setSession({ ...session, accessToken });
        await expect(identityService.getMe()).rejects.toMatchObject({
          status: 401,
          code: 'INVALID_TOKEN',
          message: MESSAGES.tokenInvalid,
        });
      }
    });

    test('a 401 ends the session (like apiClient), with the reason', async () => {
      const listener = jest.fn();
      const stop = onSessionEnd(listener);
      await expect(identityService.getMe()).rejects.toMatchObject({ status: 401 });
      expect(listener).toHaveBeenLastCalledWith('expired');
      stop();
    });

    test('TOKEN_REVOKED after an admin changed the roles; the session ends as revoked', async () => {
      const learner = await identityService.login('learner2@lms.test', DEMO_PASSWORD);
      await actAs('admin1@lms.test');
      await identityService.updateUserRoles(LEARNER2, ['LEARNER', 'TRAINER']);

      const listener = jest.fn();
      const stop = onSessionEnd(listener);
      tokenStorage.setSession(learner);
      await expect(identityService.getMe()).rejects.toMatchObject({
        status: 401,
        code: 'TOKEN_REVOKED',
        message: 'Your access was changed. Please sign in again.',
        path: '/api/v1/users/me',
      });
      expect(listener).toHaveBeenCalledWith('revoked');
      expect(tokenStorage.getAccessToken()).toBeNull();
      stop();

      // The old refresh token was revoked too; logging in again gives the new roles.
      await expect(identityService.refresh(learner.refreshToken)).rejects.toMatchObject({
        code: 'INVALID_REFRESH_TOKEN',
      });
      const again = await actAs('learner2@lms.test');
      expect(again.user.roles).toEqual(['LEARNER', 'TRAINER']);
      await expect(identityService.getMe()).resolves.toMatchObject({ id: LEARNER2 });
    });

    test('a deactivated user can no longer refresh', async () => {
      const learner = await identityService.login('learner2@lms.test', DEMO_PASSWORD);
      await actAs('admin1@lms.test');
      await identityService.setUserStatus(LEARNER2, 'INACTIVE');
      await expect(identityService.refresh(learner.refreshToken)).rejects.toMatchObject({
        code: 'INVALID_REFRESH_TOKEN',
      });
    });

    test('login and register never end the session', async () => {
      const listener = jest.fn();
      const stop = onSessionEnd(listener);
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
    test('renames the caller (trimmed)', async () => {
      await actAs('learner1@lms.test');
      const user = await identityService.updateProfile({ firstName: ' Ella ', lastName: 'Nova' });
      expect(user).toMatchObject({ id: LEARNER1, firstName: 'Ella', lastName: 'Nova' });
      await expect(identityService.getMe()).resolves.toMatchObject({ firstName: 'Ella' });
    });

    test('400 for invalid names', async () => {
      await actAs('learner1@lms.test');
      await expect(
        identityService.updateProfile({ firstName: '', lastName: ' ' }),
      ).rejects.toMatchObject({
        status: 400,
        fieldErrors: { firstName: 'First name is required', lastName: 'Last name is required' },
      });
    });
  });

  describe('changePassword', () => {
    test('changes the password so only the new one works; the session stays', async () => {
      await actAs('learner1@lms.test');
      await identityService.changePassword({
        currentPassword: DEMO_PASSWORD,
        newPassword: 'NewPass123',
      });
      await expect(identityService.getMe()).resolves.toMatchObject({ id: LEARNER1 });
      await expect(identityService.login('learner1@lms.test', 'NewPass123')).resolves.toBeTruthy();
      await expect(identityService.login('learner1@lms.test', DEMO_PASSWORD)).rejects.toMatchObject(
        { status: 401 },
      );
    });

    test('400 INVALID_CURRENT_PASSWORD (not 401) for a wrong current password', async () => {
      await actAs('learner1@lms.test');
      await expect(
        identityService.changePassword({ currentPassword: 'nope', newPassword: 'NewPass123' }),
      ).rejects.toEqual({
        timestamp: expect.any(String),
        status: 400,
        code: 'INVALID_CURRENT_PASSWORD',
        message: 'Current password is incorrect',
        path: '/api/v1/users/me/password',
        fieldErrors: { currentPassword: 'Current password is incorrect' },
      });
      expect(tokenStorage.getAccessToken()).not.toBeNull();
    });

    test('400 on newPassword when it equals the current one', async () => {
      await actAs('learner1@lms.test');
      await expect(
        identityService.changePassword({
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
        identityService.changePassword({ currentPassword: '', newPassword: 'abc1' }),
      ).rejects.toMatchObject({
        status: 400,
        fieldErrors: {
          currentPassword: 'Current password is required',
          newPassword: 'Password must be at least 8 characters',
        },
      });
    });
  });

  describe('listUsers', () => {
    beforeEach(() => actAs('admin1@lms.test'));

    test('pages through all 27 users, 0-based, oldest first', async () => {
      const first = await identityService.listUsers({ page: 0, size: 10 });
      expect(first).toMatchObject({ page: 0, size: 10, totalElements: 27, totalPages: 3 });
      expect(first.content.map((user) => user.id)).toEqual(
        Array.from({ length: 10 }, (_, i) => seedUserId(i + 1)),
      );
      const last = await identityService.listUsers({ page: 2, size: 10 });
      expect(last.content).toHaveLength(7);
    });

    test('filters by role and status', async () => {
      const trainers = await identityService.listUsers({ page: 0, size: 50, role: 'TRAINER' });
      expect(trainers.totalElements).toBe(5);
      const inactive = await identityService.listUsers({ page: 0, size: 50, status: 'INACTIVE' });
      expect(inactive.content.map((user) => user.id)).toEqual([seedUserId(26), seedUserId(27)]);
      const active = await identityService.listUsers({ page: 0, size: 50, status: 'ACTIVE' });
      expect(active.totalElements).toBe(25);
    });

    test('a user with several roles matches each of them', async () => {
      await identityService.updateUserRoles(LEARNER1, ['LEARNER', 'TRAINER']);
      const trainers = await identityService.listUsers({ page: 0, size: 50, role: 'TRAINER' });
      expect(trainers.content.map((user) => user.id)).toContain(LEARNER1);
      const learners = await identityService.listUsers({ page: 0, size: 50, role: 'LEARNER' });
      expect(learners.content.map((user) => user.id)).toContain(LEARNER1);
    });

    test('searches name and email, case-insensitive', async () => {
      const byEmail = await identityService.listUsers({ page: 0, size: 10, search: ' LEARNER1@ ' });
      expect(byEmail.content.map((user) => user.id)).toEqual([LEARNER1]);
      const byPart = await identityService.listUsers({ page: 0, size: 10, search: 'trainer' });
      expect(byPart.totalElements).toBe(5);
      const none = await identityService.listUsers({ page: 0, size: 10, search: 'zzz' });
      expect(none).toMatchObject({ content: [], totalElements: 0, totalPages: 0 });
    });

    test('400 for page < 0 or size outside 1–100', async () => {
      await expect(identityService.listUsers({ page: -1, size: 10 })).rejects.toMatchObject({
        status: 400,
        message: MESSAGES.pagination,
      });
      await expect(identityService.listUsers({ page: 0, size: 101 })).rejects.toMatchObject({
        status: 400,
      });
    });

    test('never exposes passwords and returns copies', async () => {
      const { content } = await identityService.listUsers({ page: 0, size: 1 });
      expect(content[0]).not.toHaveProperty('password');
      const name = content[0].firstName;
      content[0].firstName = 'Hacked';
      content[0].roles.push('LEARNER');
      const again = await identityService.listUsers({ page: 0, size: 1 });
      expect(again.content[0].firstName).toBe(name);
      expect(again.content[0].roles).toEqual(['ADMIN']);
    });
  });

  describe('admin-only calls', () => {
    test('401 without a token and 403 FORBIDDEN (from the gateway) for a non-admin', async () => {
      await expect(identityService.listUsers({ page: 0, size: 10 })).rejects.toMatchObject({
        status: 401,
      });
      await actAs('trainer1@lms.test');
      await expect(identityService.listUsers({ page: 0, size: 10 })).rejects.toMatchObject({
        status: 403,
        code: 'FORBIDDEN',
        rejectedBy: 'api-gateway',
      });
      await expect(identityService.updateUserRoles(LEARNER1, ['ADMIN'])).rejects.toMatchObject({
        status: 403,
      });
      await expect(identityService.setUserStatus(LEARNER1, 'INACTIVE')).rejects.toMatchObject({
        status: 403,
      });
    });

    test('updateUserRoles replaces the role set (same set = no change), but not your own', async () => {
      await actAs('admin1@lms.test');
      await expect(
        identityService.updateUserRoles(LEARNER1, ['LEARNER', 'TRAINER']),
      ).resolves.toMatchObject({ id: LEARNER1, roles: ['LEARNER', 'TRAINER'] });
      await expect(
        identityService.updateUserRoles(LEARNER1, ['TRAINER', 'LEARNER']),
      ).resolves.toMatchObject({ roles: ['LEARNER', 'TRAINER'] });
      await expect(identityService.updateUserRoles(ADMIN2, ['LEARNER'])).resolves.toMatchObject({
        id: ADMIN2,
        roles: ['LEARNER'],
      });
      await expect(identityService.updateUserRoles(ADMIN1, ['LEARNER'])).rejects.toMatchObject({
        status: 400,
        code: 'CANNOT_MODIFY_SELF',
        message: MESSAGES.ownRoles,
        fieldErrors: { roles: MESSAGES.ownRoles },
      });
      await expect(identityService.updateUserRoles(LEARNER1, [])).rejects.toMatchObject({
        status: 400,
        code: 'VALIDATION_FAILED',
        fieldErrors: { roles: MESSAGES.rolesRequired },
      });
      await expect(identityService.updateUserRoles(UNKNOWN, ['LEARNER'])).rejects.toMatchObject({
        status: 404,
        path: `/api/v1/admin/users/${UNKNOWN}/roles`,
      });
    });

    test('setUserStatus deactivates and reactivates, but not yourself', async () => {
      await actAs('admin1@lms.test');
      await expect(identityService.setUserStatus(LEARNER1, 'INACTIVE')).resolves.toMatchObject({
        status: 'INACTIVE',
      });
      await expect(identityService.setUserStatus(LEARNER1, 'INACTIVE')).resolves.toMatchObject({
        status: 'INACTIVE',
      });
      await expect(identityService.login('learner1@lms.test', DEMO_PASSWORD)).rejects.toMatchObject(
        { status: 403, code: 'ACCOUNT_INACTIVE' },
      );
      await expect(identityService.setUserStatus(seedUserId(26), 'ACTIVE')).resolves.toMatchObject({
        status: 'ACTIVE',
      });
      await expect(identityService.setUserStatus(ADMIN2, 'INACTIVE')).resolves.toMatchObject({
        status: 'INACTIVE',
      });
      await expect(identityService.setUserStatus(ADMIN1, 'INACTIVE')).rejects.toMatchObject({
        status: 400,
        code: 'CANNOT_MODIFY_SELF',
        path: `/api/v1/admin/users/${ADMIN1}/status`,
        fieldErrors: { status: MESSAGES.ownStatus },
      });
      await expect(identityService.setUserStatus(UNKNOWN, 'ACTIVE')).rejects.toMatchObject({
        status: 404,
      });
    });

    test('reactivating a user also clears a login lockout', async () => {
      for (let i = 0; i < 5; i += 1) {
        await identityService.login('learner2@lms.test', 'wrong-pass1').catch(() => undefined);
      }
      await actAs('admin1@lms.test');
      await identityService.setUserStatus(LEARNER2, 'INACTIVE');
      await identityService.setUserStatus(LEARNER2, 'ACTIVE');
      await expect(identityService.login('learner2@lms.test', DEMO_PASSWORD)).resolves.toBeTruthy();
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
          MOCK_IDENTITY: true,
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
