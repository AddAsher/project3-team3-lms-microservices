// apiClient basics: base URL, Bearer token, errors as ApiError, which 401s end the session.
// Refresh-and-retry and TOKEN_REVOKED have their own TDD file: client.refresh.test.ts.
import { AxiosError, AxiosHeaders } from 'axios';
import type { AxiosAdapter, InternalAxiosRequestConfig } from 'axios';
import { tokenStorage } from '../auth/tokenStorage';
import {
  apiClient,
  attachAuthToken,
  endSession,
  handleResponseError,
  onSessionEnd,
  refreshAccessToken,
  setRefreshHandler,
} from './client';
import { createApiError } from './errors';

const makeConfig = (url = '/users/me'): InternalAxiosRequestConfig => ({
  url,
  headers: new AxiosHeaders(),
});

const session = (accessToken: string) => ({
  accessToken,
  expiresAt: Date.now() + 60_000,
  refreshToken: 'refresh-1',
  refreshExpiresAt: Date.now() + 3_600_000,
});

describe('apiClient', () => {
  afterEach(() => tokenStorage.clear());

  test('uses the gateway base URL with /api/v1 and JSON headers', () => {
    expect(apiClient.defaults.baseURL).toBe('http://localhost:8080/api/v1');
    expect(apiClient.defaults.headers['Content-Type']).toBe('application/json');
    expect(apiClient.defaults.headers.Accept).toBe('application/json');
  });

  test('attaches a Bearer token when there is an access token', () => {
    tokenStorage.setSession(session('jwt-123'));
    expect(attachAuthToken(makeConfig()).headers.get('Authorization')).toBe('Bearer jwt-123');
  });

  test('leaves Authorization unset without a token, and always on the /auth/* calls', () => {
    expect(attachAuthToken(makeConfig()).headers.has('Authorization')).toBe(false);
    tokenStorage.setSession(session('jwt-123'));
    for (const url of ['/auth/login', '/auth/register', '/auth/refresh', '/auth/logout']) {
      expect(attachAuthToken(makeConfig(url)).headers.has('Authorization')).toBe(false);
    }
  });

  test('runs the interceptor on real requests', async () => {
    tokenStorage.setSession(session('jwt-456'));
    const response = await apiClient.get('/ping', {
      adapter: async (config) => ({
        data: config.headers.get('Authorization'),
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
      }),
    });
    expect(response.data).toBe('Bearer jwt-456');
  });
});

describe('apiClient errors and the end of the session', () => {
  const answer =
    (status: number, code: string, headers: Record<string, string> = {}): AxiosAdapter =>
    async (config) => {
      throw new AxiosError(
        `Request failed with status code ${status}`,
        'ERR_BAD_REQUEST',
        config,
        {},
        {
          data: {
            timestamp: '2026-12-18T05:13:50.549Z',
            status,
            code,
            message: `${code} message`,
            path: '/api/v1/x',
            traceId: 'trace-1',
            fieldErrors: [],
          },
          status,
          statusText: '',
          headers,
          config,
        },
      );
    };

  const offline: AxiosAdapter = async (config) => {
    throw new AxiosError('Network Error', 'ERR_NETWORK', config, {});
  };

  let listener: jest.Mock;
  let unsubscribe: () => void;

  beforeEach(() => {
    tokenStorage.setSession(session('jwt-789'));
    listener = jest.fn();
    unsubscribe = onSessionEnd(listener);
  });

  afterEach(() => {
    unsubscribe();
    setRefreshHandler(null);
    tokenStorage.clear();
  });

  test('every rejected request is rethrown as an ApiError (never the raw axios error)', async () => {
    const error = await apiClient.get('/users/me', { adapter: offline }).catch((e: unknown) => e);
    expect(error).not.toBeInstanceOf(AxiosError);
    expect(error).toMatchObject({ status: 0, code: 'NETWORK_ERROR', fieldErrors: {} });
    expect(JSON.stringify(error)).not.toContain('jwt-789');
  });

  test('a 401 UNAUTHORIZED (no token accepted) ends the session as expired', async () => {
    await expect(
      apiClient.get('/users/me', { adapter: answer(401, 'UNAUTHORIZED') }),
    ).rejects.toMatchObject({ status: 401, code: 'UNAUTHORIZED', traceId: 'trace-1' });
    expect(listener).toHaveBeenCalledWith('expired');
    expect(tokenStorage.getAccessToken()).toBeNull();
  });

  test('a 403 never ends the session; the gateway mark is passed on', async () => {
    await expect(
      apiClient.get('/admin/users', {
        adapter: answer(403, 'FORBIDDEN', { 'X-Rejected-By': 'api-gateway' }),
      }),
    ).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN', rejectedBy: 'api-gateway' });
    expect(listener).not.toHaveBeenCalled();
    expect(tokenStorage.getAccessToken()).toBe('jwt-789');
  });

  test('429 RATE_LIMITED gets a friendly message with Retry-After', async () => {
    await expect(
      apiClient.get('/courses', { adapter: answer(429, 'RATE_LIMITED', { 'Retry-After': '12' }) }),
    ).rejects.toMatchObject({
      status: 429,
      retryAfterSeconds: 12,
      message: 'Too many requests. Please wait 12 seconds and try again.',
    });
    expect(listener).not.toHaveBeenCalled();
  });

  test('503 SERVICE_UNAVAILABLE gets a "temporarily unavailable" message', async () => {
    await expect(
      apiClient.get('/courses', { adapter: answer(503, 'SERVICE_UNAVAILABLE') }),
    ).rejects.toMatchObject({
      status: 503,
      message: 'This service is temporarily unavailable. Please try again in a moment.',
    });
  });

  test('every listener is told, and an unsubscribed listener is not', () => {
    const other = jest.fn();
    const stopOther = onSessionEnd(other);
    unsubscribe();
    endSession('revoked');
    expect(listener).not.toHaveBeenCalled();
    expect(other).toHaveBeenCalledWith('revoked');
    stopOther();
  });

  test('handleResponseError: errors without a usable request config are passed on', async () => {
    const noConfig = new AxiosError(
      'Unauthorized',
      'ERR_BAD_REQUEST',
      undefined,
      {},
      {
        data: { code: 'UNAUTHORIZED', message: 'Authentication required' },
        status: 401,
        statusText: '',
        headers: {},
        config: { headers: new AxiosHeaders() },
      },
    );
    await expect(handleResponseError(noConfig)).rejects.toMatchObject({ code: 'UNAUTHORIZED' });

    const apiError = createApiError(401, 'UNAUTHORIZED', 'Authentication required', '/api/v1/x');
    await expect(handleResponseError(apiError)).rejects.toBe(apiError);
    expect(listener).not.toHaveBeenCalled();
  });

  test('refreshAccessToken without a refresh handler ends the session', async () => {
    await expect(refreshAccessToken()).rejects.toMatchObject({ code: 'INVALID_REFRESH_TOKEN' });
    expect(listener).toHaveBeenCalledWith('expired');
  });
});
