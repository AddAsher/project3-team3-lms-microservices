// LAST_ADMIN can't be reached through sequential calls (the caller is an active admin too, so
// demoting or deactivating another active admin always leaves one). The rule is tested directly.
import type { User } from '../../types/auth';
import { requireAnotherActiveAdmin } from './identityMock';

const person = (id: number, role: User['role'], isActive = true): User => ({
  id,
  firstName: 'Test',
  lastName: `User${id}`,
  email: `user${id}@lms.test`,
  role,
  isActive,
});

describe('requireAnotherActiveAdmin', () => {
  test('409 LAST_ADMIN when at most one active admin is left', () => {
    const users = [person(1, 'ADMIN'), person(2, 'ADMIN', false), person(3, 'TRAINER')];
    expect(() => requireAnotherActiveAdmin(users, '/api/v1/users/1/role')).toThrow(
      expect.objectContaining({
        status: 409,
        code: 'LAST_ADMIN',
        message: "The last active admin can't be demoted or deactivated",
        path: '/api/v1/users/1/role',
      }),
    );
    expect(() => requireAnotherActiveAdmin([], '/x')).toThrow(
      expect.objectContaining({ code: 'LAST_ADMIN' }),
    );
  });

  test('passes when another active admin remains', () => {
    expect(() =>
      requireAnotherActiveAdmin([person(1, 'ADMIN'), person(2, 'ADMIN')], '/x'),
    ).not.toThrow();
  });
});

describe('seeding', () => {
  // Production builds drop this file only if importing it does no work (no top-level call).
  test('importing the mock does not seed the store; the first call does', async () => {
    const readUsers = jest.fn();
    let mock!: typeof import('./identityMock');
    jest.isolateModules(() => {
      jest.doMock('../../mocks/identity', () => {
        const actual = jest.requireActual('../../mocks/identity');
        return {
          ...actual,
          get identityUsers() {
            readUsers();
            return actual.identityUsers;
          },
        };
      });
      mock = jest.requireActual('./identityMock');
    });

    expect(readUsers).not.toHaveBeenCalled();
    await expect(mock.identityMock.login('admin1@lms.test', 'Password123!')).resolves.toMatchObject(
      { user: { id: 1, role: 'ADMIN' } },
    );
    expect(readUsers).toHaveBeenCalledTimes(1);
  });
});
