// TDD (ME8 Task 2): written before the P3 refresh-and-retry and TOKEN_REVOKED handling existed.
// A fake gateway (axios adapter) answers like the real one: 401 INVALID_TOKEN for an expired or
// unknown access token, 401 TOKEN_REVOKED after an admin changed the user's roles or status.
import { AxiosError } from 'axios';
import type { AxiosAdapter, AxiosResponse, InternalAxiosRequestConfig } from 'axios';
import { tokenStorage } from '../auth/tokenStorage';
import { apiClient, onSessionEnd, refreshAccessToken, setRefreshHandler } from './client';
import type { SessionEndReason } from './client';
import { createApiError } from './errors';

const tokens = (accessToken: string, refreshToken = 'refresh-1') => ({
  accessToken,
  expiresAt: Date.now() + 15 * 60_000,
  refreshToken,
  refreshExpiresAt: Date.now() + 7 * 24 * 3_600_000,
});

function reject(config: InternalAxiosRequestConfig, status: number, code: string): never {
  const response: AxiosResponse = {
    data: {
      timestamp: '2026-12-18T10:00:00Z',
      status,
      code,
      message: `${code} message`,
      path: `/api/v1${config.url}`,
      traceId: 'trace-1',
      fieldErrors: [],
    },
    status,
    statusText: '',
    headers: { 'x-rejected-by': 'api-gateway' },
    config,
  };
  throw new AxiosError(
    `Request failed with status code ${status}`,
    'ERR_BAD_REQUEST',
    config,
    {},
    response,
  );
}

/** Which token each request carried, in order ("<url> <Authorization>"). */
let seen: string[];
/** The access token the fake gateway accepts. */
let validToken: string;
let revoked: boolean;

const gateway: AxiosAdapter = async (config) => {
  const auth = config.headers.get('Authorization');
  seen.push(`${config.url} ${auth ?? 'none'}`);
  if (config.url?.startsWith('/auth/')) reject(config, 401, 'INVALID_CREDENTIALS');
  if (revoked) reject(config, 401, 'TOKEN_REVOKED');
  if (auth !== `Bearer ${validToken}`) reject(config, 401, 'INVALID_TOKEN');
  return { data: { ok: true }, status: 200, statusText: 'OK', headers: {}, config };
};

let ended: SessionEndReason[];
let unsubscribe: () => void;

beforeEach(() => {
  seen = [];
  validToken = 'fresh';
  revoked = false;
  ended = [];
  apiClient.defaults.adapter = gateway;
  tokenStorage.setSession(tokens('stale'));
  unsubscribe = onSessionEnd((reason) => ended.push(reason));
});

afterEach(() => {
  unsubscribe();
  setRefreshHandler(null);
  tokenStorage.clear();
  sessionStorage.clear();
});

/** A refresh handler that stores `accessToken` as the new token after `delayMs`. */
const refreshTo = (accessToken: string, delayMs = 0) =>
  jest.fn(async () => {
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    tokenStorage.setSession(tokens(accessToken, 'refresh-2'));
  });

describe('refresh and retry on 401 INVALID_TOKEN', () => {
  test('refreshes once and retries the original request once with the new token', async () => {
    const refresh = refreshTo('fresh');
    setRefreshHandler(refresh);

    await expect(apiClient.get('/courses')).resolves.toMatchObject({ data: { ok: true } });

    expect(refresh).toHaveBeenCalledTimes(1);
    expect(seen).toEqual(['/courses Bearer stale', '/courses Bearer fresh']);
    expect(ended).toEqual([]);
  });

  test('several requests failing together share one refresh', async () => {
    const refresh = refreshTo('fresh', 20);
    setRefreshHandler(refresh);

    const results = await Promise.all([
      apiClient.get('/courses'),
      apiClient.get('/enrolments/mine'),
      apiClient.get('/users/me'),
    ]);

    expect(results.map((result) => result.data)).toEqual([
      { ok: true },
      { ok: true },
      { ok: true },
    ]);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(seen.filter((line) => line.endsWith('Bearer fresh'))).toHaveLength(3);
  });

  test('refreshAccessToken joins a refresh that is already running', async () => {
    const refresh = refreshTo('fresh', 20);
    setRefreshHandler(refresh);

    await Promise.all([refreshAccessToken(), refreshAccessToken(), apiClient.get('/courses')]);

    expect(refresh).toHaveBeenCalledTimes(1);
  });

  test('a retried request that fails again is not refreshed or retried a second time', async () => {
    const refresh = refreshTo('still-wrong');
    setRefreshHandler(refresh);

    await expect(apiClient.get('/courses')).rejects.toMatchObject({
      status: 401,
      code: 'INVALID_TOKEN',
    });

    expect(refresh).toHaveBeenCalledTimes(1);
    expect(seen).toHaveLength(2);
    expect(ended).toEqual(['expired']);
    expect(tokenStorage.getRefreshToken()).toBeNull();
  });

  test('a token already replaced by another refresh is retried without refreshing again', async () => {
    const refresh = refreshTo('unused');
    setRefreshHandler(refresh);
    // The request leaves with "stale"; before its 401 arrives, another refresh stored "fresh".
    apiClient.defaults.adapter = async (config) => {
      if (seen.length === 0) tokenStorage.setSession(tokens('fresh', 'refresh-2'));
      return gateway(config);
    };

    await expect(apiClient.get('/courses')).resolves.toMatchObject({ data: { ok: true } });

    expect(refresh).not.toHaveBeenCalled();
    expect(seen).toEqual(['/courses Bearer stale', '/courses Bearer fresh']);
  });

  test('a refused refresh token (401 INVALID_REFRESH_TOKEN) ends the session as expired', async () => {
    const refresh = jest.fn(async () => {
      throw createApiError(401, 'INVALID_REFRESH_TOKEN', 'Refresh token is invalid or expired', '');
    });
    setRefreshHandler(refresh);

    await expect(apiClient.get('/courses')).rejects.toMatchObject({ code: 'INVALID_TOKEN' });

    expect(ended).toEqual(['expired']);
    expect(tokenStorage.getAccessToken()).toBeNull();
    expect(tokenStorage.getRefreshToken()).toBeNull();
  });

  test('a refresh that fails for another reason (server unreachable) keeps the session', async () => {
    const refresh = jest.fn(async () => {
      throw createApiError(0, 'NETWORK_ERROR', "Can't reach the server.", '');
    });
    setRefreshHandler(refresh);

    await expect(apiClient.get('/courses')).rejects.toMatchObject({ code: 'INVALID_TOKEN' });

    expect(ended).toEqual([]);
    expect(tokenStorage.getRefreshToken()).toBe('refresh-1');
  });

  test('without a refresh token the session ends as expired', async () => {
    const refresh = refreshTo('fresh');
    setRefreshHandler(refresh);
    tokenStorage.clear();

    await expect(apiClient.get('/courses')).rejects.toMatchObject({ status: 401 });

    expect(refresh).not.toHaveBeenCalled();
    expect(ended).toEqual(['expired']);
  });
});

describe('401 TOKEN_REVOKED', () => {
  test('ends the session as revoked, without trying to refresh', async () => {
    const refresh = refreshTo('fresh');
    setRefreshHandler(refresh);
    revoked = true;

    await expect(apiClient.get('/courses')).rejects.toMatchObject({
      status: 401,
      code: 'TOKEN_REVOKED',
      rejectedBy: 'api-gateway',
    });

    expect(refresh).not.toHaveBeenCalled();
    expect(seen).toHaveLength(1);
    expect(ended).toEqual(['revoked']);
    expect(tokenStorage.getAccessToken()).toBeNull();
    expect(tokenStorage.getRefreshToken()).toBeNull();
  });

  test('a retry answered with TOKEN_REVOKED ends the session as revoked', async () => {
    const refresh = jest.fn(async () => {
      tokenStorage.setSession(tokens('fresh', 'refresh-2'));
      revoked = true;
    });
    setRefreshHandler(refresh);

    await expect(apiClient.get('/courses')).rejects.toMatchObject({ code: 'TOKEN_REVOKED' });

    expect(ended).toEqual(['revoked']);
  });
});

describe('sign-in endpoints', () => {
  test('a 401 from /auth/login is the caller’s error: no refresh, no session end, no token sent', async () => {
    const refresh = refreshTo('fresh');
    setRefreshHandler(refresh);

    await expect(apiClient.post('/auth/login', {})).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
    });

    expect(refresh).not.toHaveBeenCalled();
    expect(ended).toEqual([]);
    expect(seen).toEqual(['/auth/login none']);
  });
});
