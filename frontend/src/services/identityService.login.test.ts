// TDD (Task 12): written before identityService.login was implemented.
import { DEMO_PASSWORD } from '../mocks/identity';
import { identityService, resetMockStore } from './identityService';

describe('identityService.login', () => {
  beforeEach(() => resetMockStore());

  test('returns a mock token, a 30-minute expiry and the user for valid credentials', async () => {
    const before = Date.now();
    const result = await identityService.login('learner1@lms.test', DEMO_PASSWORD);

    expect(result.user).toEqual(
      expect.objectContaining({
        id: 8,
        email: 'learner1@lms.test',
        role: 'LEARNER',
        isActive: true,
      }),
    );
    expect(result.user).not.toHaveProperty('password');
    expect(result.expiresAt).toBeGreaterThanOrEqual(before + 30 * 60 * 1000);
    expect(result.expiresAt).toBeLessThanOrEqual(Date.now() + 30 * 60 * 1000);
    // The mock token carries the role, like the JWT's role claim (so a later role change is noticed).
    expect(result.token).toBe(`mock.8.${result.expiresAt}.LEARNER`);
  });

  test('the token is clearly fake, not a real-looking JWT', async () => {
    const { token } = await identityService.login('admin1@lms.test', DEMO_PASSWORD);
    expect(token.startsWith('mock.')).toBe(true);
    expect(token).not.toMatch(/^eyJ/);
  });

  test('ignores email case and surrounding spaces', async () => {
    const { user } = await identityService.login('  Trainer1@LMS.test ', DEMO_PASSWORD);
    expect(user).toMatchObject({ id: 3, role: 'TRAINER' });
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

    expect(unknownEmail).toMatchObject({ status: 401, code: 'INVALID_CREDENTIALS' });
    const withoutTimestamp = (error: unknown) => ({
      ...(error as Record<string, unknown>),
      timestamp: undefined,
    });
    expect(withoutTimestamp(unknownEmail)).toEqual(withoutTimestamp(wrongPassword));
  });

  test('rejects an inactive account with 403 ACCOUNT_INACTIVE', async () => {
    await expect(identityService.login('learner19@lms.test', DEMO_PASSWORD)).rejects.toMatchObject({
      status: 403,
      code: 'ACCOUNT_INACTIVE',
    });
  });

  test('does not reveal that an account is inactive when the password is wrong', async () => {
    await expect(identityService.login('learner19@lms.test', 'wrong-pass1')).rejects.toMatchObject({
      status: 401,
      code: 'INVALID_CREDENTIALS',
    });
  });

  test('errors carry the shared ApiError shape', async () => {
    const error = await identityService
      .login('nobody@lms.test', 'x')
      .catch((caught: unknown) => caught);
    expect(error).toEqual({
      timestamp: expect.any(String),
      status: 401,
      code: 'INVALID_CREDENTIALS',
      message: 'Invalid email or password',
      path: '/api/v1/auth/login',
      fieldErrors: null,
    });
  });
});
