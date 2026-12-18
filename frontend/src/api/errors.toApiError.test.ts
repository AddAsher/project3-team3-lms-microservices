// TDD (M3 Task 3): written before toApiError existed. Converts whatever axios rejects with into the
// shared ApiError shape, without ever copying the request's Authorization header or body.
import { AxiosError, AxiosHeaders } from 'axios';
import type { AxiosResponse, InternalAxiosRequestConfig } from 'axios';
import { createApiError, toApiError } from './errors';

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

/** P3's ErrorResponse: fieldErrors is a list of {field, message}. */
const backendBody = {
  timestamp: '2026-12-04T05:13:50.597Z',
  status: 400,
  code: 'INVALID_CURRENT_PASSWORD',
  message: 'Current password is incorrect',
  path: '/api/v1/users/8/password',
  traceId: 'trace-from-body',
  fieldErrors: [{ field: 'currentPassword', message: 'Current password is incorrect' }],
};

describe('toApiError', () => {
  test('a P3 error body becomes an ApiError with its fieldErrors (as a map) and traceId', () => {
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

  test('several messages for one field: the first one is kept; malformed entries are skipped', () => {
    const body = {
      ...backendBody,
      code: 'VALIDATION_FAILED',
      fieldErrors: [
        { field: 'password', message: 'Password must be at least 8 characters' },
        { field: 'password', message: 'Password must contain at least one letter and one number' },
        { field: 3, message: 'broken' },
      ],
    };
    expect(toApiError(responseError(400, body)).fieldErrors).toEqual({
      password: 'Password must be at least 8 characters',
    });
  });

  test('a map of field errors (P2 and the mocks) is kept as it is', () => {
    const body = { ...backendBody, fieldErrors: { email: 'Email is required' } };
    expect(toApiError(responseError(400, body)).fieldErrors).toEqual({
      email: 'Email is required',
    });
  });

  test('Retry-After and X-Rejected-By are passed on', () => {
    const body = { ...backendBody, status: 423, code: 'ACCOUNT_LOCKED', fieldErrors: [] };
    expect(toApiError(responseError(423, body, { 'Retry-After': '840' }))).toMatchObject({
      code: 'ACCOUNT_LOCKED',
      retryAfterSeconds: 840,
    });
    const forbidden = { ...backendBody, status: 403, code: 'FORBIDDEN', fieldErrors: [] };
    expect(
      toApiError(responseError(403, forbidden, { 'X-Rejected-By': 'api-gateway' })).rejectedBy,
    ).toBe('api-gateway');
    expect(toApiError(responseError(403, forbidden, { 'Retry-After': 'soon' }))).not.toHaveProperty(
      'retryAfterSeconds',
    );
  });

  test.each([
    ['30', 'Too many requests. Please wait 30 seconds and try again.'],
    ['1', 'Too many requests. Please wait 1 second and try again.'],
    [undefined, 'Too many requests. Please wait a moment and try again.'],
  ])('429 RATE_LIMITED with Retry-After %s: %s', (retryAfter, message) => {
    const body = {
      ...backendBody,
      status: 429,
      code: 'RATE_LIMITED',
      message: 'Too many requests',
    };
    const headers: Record<string, string> = retryAfter ? { 'Retry-After': retryAfter } : {};
    expect(toApiError(responseError(429, body, headers)).message).toBe(message);
  });

  test('503 SERVICE_UNAVAILABLE gets the friendly message', () => {
    const body = { ...backendBody, status: 503, code: 'SERVICE_UNAVAILABLE', message: 'x' };
    expect(toApiError(responseError(503, body)).message).toBe(
      'This service is temporarily unavailable. Please try again in a moment.',
    );
  });

  test('traceId comes from the body first, then from the X-Request-Id header', () => {
    const header = { 'X-Request-Id': 'trace-from-header' };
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

  test('a 502/503/504 without our body (a proxy page) is SERVICE_UNAVAILABLE', () => {
    const html = '<html><body><h1>502 Bad Gateway</h1></body></html>';
    expect(toApiError(responseError(502, html, { 'X-Request-Id': 'proxy-trace' }))).toEqual({
      timestamp: expect.any(String),
      status: 502,
      code: 'SERVICE_UNAVAILABLE',
      message: 'This service is temporarily unavailable. Please try again in a moment.',
      path: '/api/v1/users/8/password',
      fieldErrors: {},
      traceId: 'proxy-trace',
    });
  });

  test('any other response without our error body keeps the status and is an UNKNOWN_ERROR', () => {
    expect(toApiError(responseError(500, '<html>oops</html>'))).toMatchObject({
      status: 500,
      code: 'UNKNOWN_ERROR',
      message: GENERIC_MESSAGE,
    });
    expect(toApiError(responseError(500, null)).code).toBe('UNKNOWN_ERROR');
    expect(toApiError(responseError(500, { code: 'X' })).code).toBe('UNKNOWN_ERROR');
  });

  test('never copies the Authorization header, the request body or the config', () => {
    const results = [
      toApiError(responseError(400, backendBody)),
      toApiError(responseError(500, 'oops')),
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
