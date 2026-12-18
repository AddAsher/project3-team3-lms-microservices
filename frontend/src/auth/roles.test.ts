import { isAllowed, primaryRole, sortRoles, userHasRole } from './roles';

describe('roles', () => {
  test('userHasRole: true when the user has any of the roles', () => {
    const user = { roles: ['LEARNER', 'TRAINER'] as const };
    expect(userHasRole({ roles: [...user.roles] }, 'TRAINER')).toBe(true);
    expect(userHasRole({ roles: [...user.roles] }, 'ADMIN', 'LEARNER')).toBe(true);
    expect(userHasRole({ roles: [...user.roles] }, 'ADMIN')).toBe(false);
    expect(userHasRole({ roles: ['ADMIN'] })).toBe(false);
    expect(userHasRole(null, 'ADMIN')).toBe(false);
    expect(userHasRole(undefined, 'ADMIN')).toBe(false);
  });

  test.each([
    [['LEARNER'], undefined, true],
    [['LEARNER'], [], true],
    [['LEARNER', 'TRAINER'], ['TRAINER', 'ADMIN'], true],
    [['LEARNER'], ['TRAINER', 'ADMIN'], false],
    [[], undefined, false],
    [null, undefined, false],
    [undefined, ['LEARNER'], false],
  ] as const)('isAllowed(%p, %p) is %p', (userRoles, allowed, expected) => {
    expect(isAllowed(userRoles, allowed)).toBe(expected);
  });

  test('primaryRole: the highest role, LEARNER when there is none', () => {
    expect(primaryRole({ roles: ['LEARNER', 'ADMIN'] })).toBe('ADMIN');
    expect(primaryRole({ roles: ['LEARNER', 'TRAINER'] })).toBe('TRAINER');
    expect(primaryRole({ roles: [] })).toBe('LEARNER');
  });

  test('sortRoles: ADMIN, TRAINER, LEARNER order, no duplicates', () => {
    expect(sortRoles(['LEARNER', 'ADMIN', 'TRAINER', 'LEARNER'])).toEqual([
      'ADMIN',
      'TRAINER',
      'LEARNER',
    ]);
  });
});
