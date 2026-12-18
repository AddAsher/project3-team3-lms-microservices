import { isRoleAllowed } from './access';

describe('isRoleAllowed (role sets)', () => {
  test('no roles or an empty list: any signed-in user', () => {
    expect(isRoleAllowed(['LEARNER'])).toBe(true);
    expect(isRoleAllowed(['TRAINER'], [])).toBe(true);
  });

  test('allowed when any of the user’s roles is listed', () => {
    expect(isRoleAllowed(['TRAINER'], ['TRAINER', 'ADMIN'])).toBe(true);
    expect(isRoleAllowed(['LEARNER', 'TRAINER'], ['TRAINER'])).toBe(true);
    expect(isRoleAllowed(['LEARNER'], ['TRAINER', 'ADMIN'])).toBe(false);
  });

  test('signed out (or no roles at all) is never allowed', () => {
    expect(isRoleAllowed(null)).toBe(false);
    expect(isRoleAllowed(undefined, ['ADMIN'])).toBe(false);
    expect(isRoleAllowed([])).toBe(false);
  });
});
