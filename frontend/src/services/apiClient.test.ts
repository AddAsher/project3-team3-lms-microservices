import { AxiosError, AxiosHeaders } from 'axios';
import type { AxiosAdapter, InternalAxiosRequestConfig } from 'axios';
import {
  apiClient,
  attachAuthToken,
  handleResponseError,
  notifyUnauthorized,
  onUnauthorized,
} from './apiClient';
import { createApiError } from './apiError';
import { tokenStorage } from './tokenStorage';

const makeConfig = (): InternalAxiosRequestConfig => ({ headers: new AxiosHeaders() });

describe('apiClient', () => {
  afterEach(() => tokenStorage.clear());

  test('uses the API base URL and JSON headers', () => {
    expect(apiClient.defaults.baseURL).toBe('http://localhost:8080/api/v1');
    expect(apiClient.defaults.headers['Content-Type']).toBe('application/json');
    expect(apiClient.defaults.headers.Accept).toBe('application/json');
  });

  test('attaches a Bearer token when one is stored', () => {
    tokenStorage.set('jwt-123');
    const config = attachAuthToken(makeConfig());
    expect(config.headers.get('Authorization')).toBe('Bearer jwt-123');
  });

  test('leaves Authorization unset when no token is stored', () => {
    const config = attachAuthToken(makeConfig());
    expect(config.headers.has('Authorization')).toBe(false);
  });

  test('runs the interceptor on real requests', async () => {
    tokenStorage.set('jwt-456');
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

// TDD (M3 Task 3): written before the response interceptor and onUnauthorized existed.
describe('apiClient response errors and the global 401 handler', () => {
  const errorBody = (status: number, code: string) => ({
    timestamp: '2026-12-04T05:13:50.549Z',
    status,
    code,
    message: `${code} message`,
    path: '/api/v1/x',
    fieldErrors: null,
    traceId: 'trace-1',
  });

  /**
   * A fake transport answering every request with `status` and the backend's error body. Like the
   * real XHR adapter, it rejects non-2xx answers with an AxiosError carrying the response.
   */
  const answer =
    (status: number, code: string): AxiosAdapter =>
    async (config) => {
      const response = {
        data: errorBody(status, code),
        status,
        statusText: '',
        headers: {},
        config,
      };
      throw new AxiosError(
        `Request failed with status code ${status}`,
        'ERR_BAD_REQUEST',
        config,
        {},
        response,
      );
    };

  const offline: AxiosAdapter = async (config) => {
    throw new AxiosError('Network Error', 'ERR_NETWORK', config, {});
  };

  let listener: jest.Mock;
  let unsubscribe: () => void;

  beforeEach(() => {
    tokenStorage.set('jwt-789', Date.now() + 60_000);
    listener = jest.fn();
    unsubscribe = onUnauthorized(listener);
  });

  afterEach(() => {
    unsubscribe();
    tokenStorage.clear();
  });

  test('every rejected request is rethrown as an ApiError (never the raw axios error)', async () => {
    const error = await apiClient.get('/users/me', { adapter: offline }).catch((e: unknown) => e);
    expect(error).not.toBeInstanceOf(AxiosError);
    expect(error).toMatchObject({ status: 0, code: 'NETWORK_ERROR', fieldErrors: {} });
    expect(JSON.stringify(error)).not.toContain('jwt-789');
  });

  test.each(['UNAUTHORIZED', 'TOKEN_EXPIRED', 'INVALID_TOKEN', 'ROLE_CHANGED'])(
    'a 401 %s on a normal request clears the session and tells the listener the code',
    async (code) => {
      await expect(
        apiClient.get('/users/me', { adapter: answer(401, code) }),
      ).rejects.toMatchObject({ status: 401, code, traceId: 'trace-1' });
      expect(listener).toHaveBeenCalledTimes(1);
      expect(listener).toHaveBeenCalledWith(code);
      expect(tokenStorage.get()).toBeNull();
    },
  );

  test.each(['/auth/login', '/auth/register'])(
    'a 401 from POST %s is passed to the page and does not log anyone out',
    async (url) => {
      await expect(
        apiClient.post(url, {}, { adapter: answer(401, 'INVALID_CREDENTIALS') }),
      ).rejects.toMatchObject({ status: 401, code: 'INVALID_CREDENTIALS' });
      expect(listener).not.toHaveBeenCalled();
      expect(tokenStorage.get()).toBe('jwt-789');
    },
  );

  test('the auth exclusion is only for POST: a GET to an auth URL still counts', async () => {
    await expect(
      apiClient.get('/auth/login', { adapter: answer(401, 'UNAUTHORIZED') }),
    ).rejects.toMatchObject({ status: 401 });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  test('a 403 never logs the user out', async () => {
    await expect(
      apiClient.get('/users', { adapter: answer(403, 'FORBIDDEN') }),
    ).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
    expect(listener).not.toHaveBeenCalled();
    expect(tokenStorage.get()).toBe('jwt-789');
  });

  test('every listener is told, and an unsubscribed listener is not', async () => {
    const other = jest.fn();
    const stopOther = onUnauthorized(other);
    unsubscribe();

    await expect(
      apiClient.get('/users/me', { adapter: answer(401, 'TOKEN_EXPIRED') }),
    ).rejects.toMatchObject({ status: 401 });
    expect(listener).not.toHaveBeenCalled();
    expect(other).toHaveBeenCalledTimes(1);
    stopOther();
  });

  test('handleResponseError: a 401 without a usable request config still logs out', async () => {
    const noConfig = new AxiosError(
      'Unauthorized',
      'ERR_BAD_REQUEST',
      undefined,
      {},
      {
        data: errorBody(401, 'UNAUTHORIZED'),
        status: 401,
        statusText: '',
        headers: {},
        config: { headers: new AxiosHeaders() },
      },
    );
    await expect(handleResponseError(noConfig)).rejects.toMatchObject({ code: 'UNAUTHORIZED' });

    const bareConfig = new AxiosError(
      'Unauthorized',
      'ERR_BAD_REQUEST',
      makeConfig(),
      {},
      {
        data: errorBody(401, 'UNAUTHORIZED'),
        status: 401,
        statusText: '',
        headers: {},
        config: makeConfig(),
      },
    );
    await expect(handleResponseError(bareConfig)).rejects.toMatchObject({ status: 401 });

    const apiError = createApiError(401, 'TOKEN_EXPIRED', 'Expired', '/api/v1/users/me');
    await expect(handleResponseError(apiError)).rejects.toBe(apiError);
    expect(listener).toHaveBeenCalledTimes(3);
  });

  test('notifyUnauthorized can be called directly (used by the identity mock)', () => {
    notifyUnauthorized();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith(undefined);
    expect(tokenStorage.get()).toBeNull();
  });

  test('notifyUnauthorized passes the error code on to the listeners', () => {
    notifyUnauthorized('ROLE_CHANGED');
    expect(listener).toHaveBeenCalledWith('ROLE_CHANGED');
  });
});
