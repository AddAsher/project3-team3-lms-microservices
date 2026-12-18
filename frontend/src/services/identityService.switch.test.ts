// identityService delegates every call to identityMock or identityApi, picked by USE_MOCK_API.
import { identityApi } from './identity/identityApi';
import { identityMock } from './identity/identityMock';
import type { IdentityImplementation } from './identity/identityTypes';
import { identityService } from './identityService';

let mockUseMockApi = true;
jest.mock('./env', () => ({
  __esModule: true,
  API_BASE_URL: 'http://localhost:8080/api/v1',
  IS_DEV: true,
  MOCK_LATENCY_MS: 0,
  get USE_MOCK_API() {
    return mockUseMockApi;
  },
}));

type Method = keyof IdentityImplementation;

const user = {
  id: 8,
  firstName: 'Elena',
  lastName: 'Novak',
  email: 'learner1@lms.test',
  role: 'LEARNER' as const,
  isActive: true,
};

/** Every function with the arguments callers pass. */
const calls: [Method, unknown[]][] = [
  ['login', ['learner1@lms.test', 'Password123!']],
  ['register', [{ firstName: 'A', lastName: 'B', email: 'a@b.co', password: 'Secret123' }]],
  ['getMe', []],
  ['updateProfile', [8, { firstName: 'Ella', lastName: 'Novak' }]],
  ['changePassword', [8, { currentPassword: 'Old12345', newPassword: 'New12345' }]],
  ['listUsers', [{ page: 0, size: 10 }]],
  ['updateUserRole', [9, 'TRAINER']],
  ['setUserActive', [9, false]],
];

describe('identityService delegation', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    mockUseMockApi = true;
  });

  test.each(calls)('%s goes to the mock when USE_MOCK_API is true', async (method, args) => {
    const mock = jest.spyOn(identityMock, method).mockResolvedValue(user as never);
    const api = jest.spyOn(identityApi, method);
    const call = identityService[method] as (...params: unknown[]) => Promise<unknown>;

    await expect(call(...args)).resolves.toBe(user);
    expect(mock).toHaveBeenCalledWith(...args);
    expect(api).not.toHaveBeenCalled();
  });

  test.each(calls)('%s goes to the real API when USE_MOCK_API is false', async (method, args) => {
    mockUseMockApi = false;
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
    mockUseMockApi = false;
    await expect(identityService.getMe()).rejects.toBe(failure);
  });
});
