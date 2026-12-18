// The mock's login, refresh, logout and lockout: the P3 token pair and identity-service's rules.
import { DEMO_PASSWORD, INACTIVE_DEMO_EMAIL } from '../mocks/identity';
import { seedUserId } from '../mocks/seedUsers';
import { LOCK_DURATION_MS, REFRESH_TOKEN_TTL_MS } from './identity/identityMock';
import { ACCESS_TOKEN_TTL_MS, identityService, resetMockStore } from './identityService';

const LEARNER1 = seedUserId(8);

describe('identityService.login (mock)', () => {
  beforeEach(() => resetMockStore());
  afterEach(() => jest.useRealTimers());

  test('returns a P3 token pair (15-minute access, 7-day refresh) and the user', async () => {
    const before = Date.now();
    const result = await identityService.login('learner1@lms.test', DEMO_PASSWORD);

    expect(result.user).toEqual({
      id: LEARNER1,
      email: 'learner1@lms.test',
      firstName: expect.any(String),
      lastName: expect.any(String),
      roles: ['LEARNER'],
      status: 'ACTIVE',
      createdAt: expect.any(String),
      lastLoginAt: expect.any(String),
    });
    expect(result.user).not.toHaveProperty('password');
    expect(result.tokenType).toBe('Bearer');
    expect(result.expiresAt).toBeGreaterThanOrEqual(before + ACCESS_TOKEN_TTL_MS);
    expect(result.expiresAt).toBeLessThanOrEqual(Date.now() + ACCESS_TOKEN_TTL_MS);
    expect(result.refreshExpiresAt).toBeGreaterThanOrEqual(before + REFRESH_TOKEN_TTL_MS);
    expect(result.refreshToken).toBe(`mock-refresh.${LEARNER1}.1.${result.refreshExpiresAt}`);
  });

  test('the tokens are clearly fake, not real-looking JWTs', async () => {
    const { accessToken } = await identityService.login('admin1@lms.test', DEMO_PASSWORD);
    expect(accessToken.startsWith('mock.')).toBe(true);
    expect(accessToken).not.toMatch(/^eyJ/);
  });

  test('ignores email case and surrounding spaces', async () => {
    const { user } = await identityService.login('  Trainer1@LMS.test ', DEMO_PASSWORD);
    expect(user).toMatchObject({ id: seedUserId(3), roles: ['TRAINER'] });
  });

  test('rejects a wrong password with 401 INVALID_CREDENTIALS', async () => {
    await expect(identityService.login('learner1@lms.test', 'wrong-pass1')).rejects.toMatchObject({
      status: 401,
      code: 'INVALID_CREDENTIALS',
      message: 'Invalid email or password',
      path: '/api/v1/auth/login',
    });
  });

  test('rejects an unknown email with exactly the same error as a wrong password', async () => {
    const wrongPassword = await identityService
      .login('learner1@lms.test', 'wrong-pass1')
      .catch((error: unknown) => error);
    const unknownEmail = await identityService
      .login('nobody@lms.test', DEMO_PASSWORD)
      .catch((error: unknown) => error);

    const withoutTimestamp = (error: unknown) => ({
      ...(error as Record<string, unknown>),
      timestamp: undefined,
    });
    expect(withoutTimestamp(unknownEmail)).toEqual(withoutTimestamp(wrongPassword));
  });

  test('rejects an inactive account with 403 ACCOUNT_INACTIVE, but only with the right password', async () => {
    await expect(identityService.login(INACTIVE_DEMO_EMAIL, DEMO_PASSWORD)).rejects.toMatchObject({
      status: 403,
      code: 'ACCOUNT_INACTIVE',
    });
    await expect(identityService.login(INACTIVE_DEMO_EMAIL, 'wrong-pass1')).rejects.toMatchObject({
      status: 401,
      code: 'INVALID_CREDENTIALS',
    });
  });

  test('400 VALIDATION_FAILED for a missing or malformed email and a missing password', async () => {
    await expect(identityService.login(' ', '')).rejects.toMatchObject({
      status: 400,
      code: 'VALIDATION_FAILED',
      fieldErrors: { email: 'Email is required', password: 'Password is required' },
    });
    await expect(identityService.login('nope', 'x')).rejects.toMatchObject({
      fieldErrors: { email: 'Enter a valid email address' },
    });
  });

  describe('lockout', () => {
    const failTimes = async (times: number) => {
      for (let i = 0; i < times; i += 1) {
        await identityService.login('learner2@lms.test', 'wrong-pass1').catch(() => undefined);
      }
    };

    test('5 wrong passwords lock the account: 423 ACCOUNT_LOCKED with Retry-After, even with the right password', async () => {
      await failTimes(5);
      await expect(identityService.login('learner2@lms.test', DEMO_PASSWORD)).rejects.toMatchObject(
        { status: 423, code: 'ACCOUNT_LOCKED', retryAfterSeconds: LOCK_DURATION_MS / 1000 },
      );
    });

    test('4 wrong passwords then the right one: no lock, and the counter starts again', async () => {
      await failTimes(4);
      await expect(identityService.login('learner2@lms.test', DEMO_PASSWORD)).resolves.toBeTruthy();
      await failTimes(4);
      await expect(identityService.login('learner2@lms.test', DEMO_PASSWORD)).resolves.toBeTruthy();
    });

    test('the lock ends after 15 minutes', async () => {
      jest.useFakeTimers({ now: new Date('2026-12-18T10:00:00Z') });
      await failTimes(5);
      jest.setSystemTime(new Date('2026-12-18T10:14:00Z'));
      await expect(identityService.login('learner2@lms.test', DEMO_PASSWORD)).rejects.toMatchObject(
        { code: 'ACCOUNT_LOCKED', retryAfterSeconds: 60 },
      );
      jest.setSystemTime(new Date('2026-12-18T10:15:01Z'));
      await expect(identityService.login('learner2@lms.test', DEMO_PASSWORD)).resolves.toBeTruthy();
    });
  });

  describe('refresh and logout', () => {
    test('refresh rotates the pair: the new one works, the old refresh token is single-use', async () => {
      const first = await identityService.login('learner1@lms.test', DEMO_PASSWORD);
      const second = await identityService.refresh(first.refreshToken);
      expect(second.accessToken).not.toBe(first.accessToken);
      expect(second.refreshToken).not.toBe(first.refreshToken);
      expect(second.user.id).toBe(LEARNER1);
      await expect(identityService.refresh(first.refreshToken)).rejects.toMatchObject({
        status: 401,
        code: 'INVALID_REFRESH_TOKEN',
        path: '/api/v1/auth/refresh',
      });
    });

    test('an unknown or expired refresh token is INVALID_REFRESH_TOKEN', async () => {
      await expect(identityService.refresh('made-up')).rejects.toMatchObject({
        code: 'INVALID_REFRESH_TOKEN',
      });
      jest.useFakeTimers({ now: new Date('2026-12-18T10:00:00Z') });
      const { refreshToken } = await identityService.login('learner1@lms.test', DEMO_PASSWORD);
      jest.setSystemTime(Date.now() + REFRESH_TOKEN_TTL_MS + 1);
      await expect(identityService.refresh(refreshToken)).rejects.toMatchObject({
        code: 'INVALID_REFRESH_TOKEN',
      });
    });

    test('a refresh token survives a page reload (the store is reset), but still only once', async () => {
      const { refreshToken } = await identityService.login('learner1@lms.test', DEMO_PASSWORD);
      resetMockStore();
      await expect(identityService.refresh(refreshToken)).resolves.toMatchObject({
        user: { id: LEARNER1 },
      });
      await expect(identityService.refresh(refreshToken)).rejects.toMatchObject({
        code: 'INVALID_REFRESH_TOKEN',
      });
    });

    test('logout revokes the refresh token (and never fails)', async () => {
      const { refreshToken } = await identityService.login('learner1@lms.test', DEMO_PASSWORD);
      await expect(identityService.logout(refreshToken)).resolves.toBeUndefined();
      await expect(identityService.logout(refreshToken)).resolves.toBeUndefined();
      await expect(identityService.refresh(refreshToken)).rejects.toMatchObject({
        code: 'INVALID_REFRESH_TOKEN',
      });
    });
  });
});
