// TDD (M3 Task 3): written before toApiError existed. Converts whatever axios rejects with into the
// shared ApiError shape, without ever copying the request's Authorization header or body.
import { AxiosError, AxiosHeaders } from 'axios';
import type { AxiosResponse, InternalAxiosRequestConfig } from 'axios';
import { createApiError, toApiError } from './apiError';

const NETWORK_MESSAGE = "Can't reach the server. Check that the backend is running and try again.";
const GENERIC_MESSAGE = 'Something went wrong. Please try again.';

/** A request config like apiClient sends: base URL, Bearer token, JSON body with a password. */
function requestConfig(url = '/users/8/password'): InternalAxiosRequestConfig {
  return {
    baseURL: 'http://localhost:8080/api/v1',
    url,
    method: 'put',
    headers: new AxiosHeaders({ Authorization: 'Bearer secret.jwt.token' }),
    data: JSON.stringify({ currentPassword: 'Old-Secret-1', newPassword: 'New-Secret-2' }),
  };
}

function responseError(
  status: number,
  data: unknown,
  headers: Record<string, string> = {},
  config = requestConfig(),
): AxiosError {
  const response: AxiosResponse = {
    status,
    statusText: '',
    data,
    headers: new AxiosHeaders(headers),
    config,
  };
  return new AxiosError(
    `Request failed with status code ${status}`,
    'ERR_BAD_REQUEST',
    config,
    {},
    response,
  );
}

const backendBody = {
  timestamp: '2026-12-04T05:13:50.597Z',
  status: 400,
  code: 'INVALID_CURRENT_PASSWORD',
  message: 'Current password is incorrect',
  path: '/api/v1/users/8/password',
  fieldErrors: { currentPassword: 'Current password is incorrect' },
  traceId: 'trace-from-body',
};

describe('toApiError', () => {
  test('a backend error body becomes an ApiError with its fieldErrors and traceId', () => {
    expect(toApiError(responseError(400, backendBody))).toEqual({
      timestamp: '2026-12-04T05:13:50.597Z',
      status: 400,
      code: 'INVALID_CURRENT_PASSWORD',
      message: 'Current password is incorrect',
      path: '/api/v1/users/8/password',
      fieldErrors: { currentPassword: 'Current password is incorrect' },
      traceId: 'trace-from-body',
    });
  });

  test('a body without fieldErrors (null or missing) gets an empty object', () => {
    const nullFields = toApiError(
      responseError(401, { ...backendBody, status: 401, code: 'TOKEN_EXPIRED', fieldErrors: null }),
    );
    expect(nullFields).toMatchObject({ status: 401, code: 'TOKEN_EXPIRED', fieldErrors: {} });

    const withoutFields = { ...backendBody, fieldErrors: undefined };
    expect(
      toApiError(responseError(403, { ...withoutFields, code: 'FORBIDDEN' })).fieldErrors,
    ).toEqual({});
  });

  test('a minimal body (code + message only) gets a timestamp and the request path', () => {
    expect(
      toApiError(responseError(404, { code: 'NOT_FOUND', message: 'User 99 not found' })),
    ).toEqual({
      timestamp: expect.any(String),
      status: 404,
      code: 'NOT_FOUND',
      message: 'User 99 not found',
      path: '/api/v1/users/8/password',
      fieldErrors: {},
    });
  });

  test('the HTTP status wins over the status in the body', () => {
    expect(toApiError(responseError(409, { ...backendBody, status: 400 })).status).toBe(409);
  });

  test('traceId comes from the body first, then from the X-Correlation-Id header', () => {
    const header = { 'X-Correlation-Id': 'trace-from-header' };
    expect(toApiError(responseError(400, backendBody, header)).traceId).toBe('trace-from-body');

    const noTrace = { ...backendBody, traceId: undefined };
    expect(toApiError(responseError(400, noTrace, header)).traceId).toBe('trace-from-header');
    expect(toApiError(responseError(400, noTrace))).not.toHaveProperty('traceId');
  });

  test('no response at all (backend down, CORS, timeout) is a NETWORK_ERROR with status 0', () => {
    const config = requestConfig('/users/me');
    const offline = new AxiosError('Network Error', 'ERR_NETWORK', config, {});
    const timeout = new AxiosError('timeout of 1000ms exceeded', 'ECONNABORTED', config, {});

    for (const error of [offline, timeout]) {
      expect(toApiError(error)).toEqual({
        timestamp: expect.any(String),
        status: 0,
        code: 'NETWORK_ERROR',
        message: NETWORK_MESSAGE,
        path: '/api/v1/users/me',
        fieldErrors: {},
      });
    }
  });

  test('a response without our error body keeps the status and is an UNKNOWN_ERROR', () => {
    const html = '<html><body><h1>502 Bad Gateway</h1></body></html>';
    expect(toApiError(responseError(502, html, { 'X-Correlation-Id': 'proxy-trace' }))).toEqual({
      timestamp: expect.any(String),
      status: 502,
      code: 'UNKNOWN_ERROR',
      message: GENERIC_MESSAGE,
      path: '/api/v1/users/8/password',
      fieldErrors: {},
      traceId: 'proxy-trace',
    });
    expect(toApiError(responseError(500, null)).code).toBe('UNKNOWN_ERROR');
    expect(toApiError(responseError(500, { code: 'X' })).code).toBe('UNKNOWN_ERROR');
  });

  test('never copies the Authorization header, the request body or the config', () => {
    const results = [
      toApiError(responseError(400, backendBody)),
      toApiError(responseError(502, 'oops')),
      toApiError(new AxiosError('Network Error', 'ERR_NETWORK', requestConfig(), {})),
    ];
    for (const result of results) {
      const json = JSON.stringify(result);
      expect(json).not.toContain('secret.jwt.token');
      expect(json).not.toContain('Secret-');
      expect(Object.keys(result).sort()).toEqual(
        expect.arrayContaining(['code', 'fieldErrors', 'message', 'path', 'status', 'timestamp']),
      );
      expect(result).not.toHaveProperty('config');
      expect(result).not.toHaveProperty('request');
    }
  });

  test('the path falls back to the request URL, or to the raw URL when it cannot be parsed', () => {
    const noConfig = new AxiosError('Network Error', 'ERR_NETWORK');
    expect(toApiError(noConfig).path).toBe('');

    const broken = new AxiosError('Network Error', 'ERR_NETWORK', {
      ...requestConfig(),
      baseURL: 'http://[broken',
      url: '/x',
    });
    expect(toApiError(broken).path).toBe('http://[broken/x');
  });

  test('an ApiError is returned unchanged; anything else is an UNKNOWN_ERROR with status 0', () => {
    const already = createApiError(404, 'NOT_FOUND', 'User 99 not found', '/api/v1/users/99');
    expect(toApiError(already)).toBe(already);

    expect(toApiError(new Error('boom'))).toEqual({
      timestamp: expect.any(String),
      status: 0,
      code: 'UNKNOWN_ERROR',
      message: GENERIC_MESSAGE,
      path: '',
      fieldErrors: {},
    });
  });
});
