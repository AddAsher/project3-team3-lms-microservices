// identityService delegates every call to identityMock or identityApi, picked by MOCK_IDENTITY.
import { makeUser } from '../test-utils/session';
import { identityApi } from './identity/identityApi';
import { identityMock } from './identity/identityMock';
import type { IdentityImplementation } from './identity/identityTypes';
import { identityService } from './identityService';

let mockIdentity = true;
jest.mock('./env', () => ({
  __esModule: true,
  API_BASE_URL: 'http://localhost:8080',
  IS_DEV: true,
  MOCK_LATENCY_MS: 0,
  get MOCK_IDENTITY() {
    return mockIdentity;
  },
}));

type Method = keyof IdentityImplementation;

const user = makeUser();

/** Every function with the arguments callers pass. */
const calls: [Method, unknown[]][] = [
  ['login', ['learner1@lms.test', 'Secret123']],
  ['refresh', ['refresh-token']],
  ['logout', ['refresh-token']],
  ['register', [{ firstName: 'A', lastName: 'B', email: 'a@b.co', password: 'Secret123' }]],
  ['getMe', []],
  ['updateProfile', [{ firstName: 'Ella', lastName: 'Novak' }]],
  ['changePassword', [{ currentPassword: 'Old12345', newPassword: 'New12345' }]],
  ['listUsers', [{ page: 0, size: 10 }]],
  ['updateUserRoles', [user.id, ['TRAINER']]],
  ['setUserStatus', [user.id, 'INACTIVE']],
];

describe('identityService delegation', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    mockIdentity = true;
  });

  test.each(calls)('%s goes to the mock when MOCK_IDENTITY is true', async (method, args) => {
    const mock = jest.spyOn(identityMock, method).mockResolvedValue(user as never);
    const api = jest.spyOn(identityApi, method);
    const call = identityService[method] as (...params: unknown[]) => Promise<unknown>;

    await expect(call(...args)).resolves.toBe(user);
    expect(mock).toHaveBeenCalledWith(...args);
    expect(api).not.toHaveBeenCalled();
  });

  test.each(calls)('%s goes to the real API when MOCK_IDENTITY is false', async (method, args) => {
    mockIdentity = false;
    const api = jest.spyOn(identityApi, method).mockResolvedValue(user as never);
    const mock = jest.spyOn(identityMock, method);
    const call = identityService[method] as (...params: unknown[]) => Promise<unknown>;

    await expect(call(...args)).resolves.toBe(user);
    expect(api).toHaveBeenCalledWith(...args);
    expect(mock).not.toHaveBeenCalled();
  });

  test('the flag is read on every call, and errors pass through unchanged', async () => {
    const failure = { status: 0, code: 'NETWORK_ERROR' };
    jest.spyOn(identityApi, 'getMe').mockRejectedValue(failure);
    jest.spyOn(identityMock, 'getMe').mockResolvedValue(user);

    await expect(identityService.getMe()).resolves.toBe(user);
    mockIdentity = false;
    await expect(identityService.getMe()).rejects.toBe(failure);
  });
});
