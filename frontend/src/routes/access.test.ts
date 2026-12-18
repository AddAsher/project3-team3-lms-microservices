import { isRoleAllowed } from './access';

describe('isRoleAllowed', () => {
  test('no roles or an empty list: any logged-in role', () => {
    expect(isRoleAllowed('LEARNER')).toBe(true);
    expect(isRoleAllowed('TRAINER', [])).toBe(true);
  });

  test('a listed role is allowed, an unlisted one is not', () => {
    expect(isRoleAllowed('TRAINER', ['TRAINER', 'ADMIN'])).toBe(true);
    expect(isRoleAllowed('LEARNER', ['TRAINER', 'ADMIN'])).toBe(false);
  });

  test('signed out is never allowed', () => {
    expect(isRoleAllowed(null)).toBe(false);
    expect(isRoleAllowed(undefined, ['ADMIN'])).toBe(false);
  });
});
