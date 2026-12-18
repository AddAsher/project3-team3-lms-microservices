// LAST_ADMIN can't be reached through sequential calls (the caller is an active admin too, so
// demoting or deactivating another active admin always leaves one). The rule is tested directly.
import { seedUserId } from '../../mocks/seedUsers';
import { makeUser } from '../../test-utils/session';
import type { Role, User } from '../../types/auth';
import { issueMockSession, requireAnotherActiveAdmin, resetMockStore } from './identityMock';

const person = (n: number, roles: Role[], active = true): User =>
  makeUser({
    id: seedUserId(n),
    email: `user${n}@lms.test`,
    roles,
    status: active ? 'ACTIVE' : 'INACTIVE',
  });

describe('requireAnotherActiveAdmin', () => {
  test('409 LAST_ADMIN when at most one active admin is left', () => {
    const users = [person(1, ['ADMIN']), person(2, ['ADMIN'], false), person(3, ['TRAINER'])];
    expect(() => requireAnotherActiveAdmin(users, '/api/v1/admin/users/x/roles')).toThrow(
      expect.objectContaining({
        status: 409,
        code: 'LAST_ADMIN',
        message: "The last active admin can't be demoted or deactivated",
        path: '/api/v1/admin/users/x/roles',
      }),
    );
    expect(() => requireAnotherActiveAdmin([], '/x')).toThrow(
      expect.objectContaining({ code: 'LAST_ADMIN' }),
    );
  });

  test('passes when another active admin remains (also one with several roles)', () => {
    expect(() =>
      requireAnotherActiveAdmin([person(1, ['ADMIN']), person(2, ['TRAINER', 'ADMIN'])], '/x'),
    ).not.toThrow();
  });
});

describe('issueMockSession', () => {
  beforeEach(() => resetMockStore());

  test('issues a token pair for a seeded user', () => {
    const session = issueMockSession(seedUserId(8));
    expect(session.accessToken).toMatch(/^mock\./);
    expect(session.refreshToken).toMatch(/^mock-refresh\./);
    expect(session.user.email).toBe('learner1@lms.test');
  });

  test('throws for an unknown user', () => {
    expect(() => issueMockSession('nope')).toThrow('No mock user nope');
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
      { user: { id: seedUserId(1), roles: ['ADMIN'] } },
    );
    expect(readUsers).toHaveBeenCalledTimes(1);
  });
});
