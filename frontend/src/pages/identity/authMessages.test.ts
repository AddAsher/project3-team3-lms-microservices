import { createApiError } from '../../api/errors';
import type { ApiError } from '../../types/api';
import {
  errorNotice,
  errorTraceId,
  formFieldErrors,
  lockedMessage,
  loginErrorMessage,
  requestErrorMessage,
  userAdminErrorMessage,
} from './authMessages';

const NETWORK = "Can't reach the server. Check that the backend is running and try again.";
const withTrace = (error: ApiError, traceId = 'trace-9'): ApiError => ({ ...error, traceId });

describe('authMessages', () => {
  test.each([
    [createApiError(401, 'INVALID_CREDENTIALS', 'whatever', '/p'), 'Invalid email or password'],
    [createApiError(403, 'ACCOUNT_INACTIVE', 'whatever', '/p'), 'This account is inactive'],
    [createApiError(0, 'NETWORK_ERROR', NETWORK, '/p'), NETWORK],
    [createApiError(429, 'RATE_LIMITED', 'Wait 5 s', '/p'), 'Wait 5 s'],
    [createApiError(503, 'SERVICE_UNAVAILABLE', 'Down', '/p'), 'Down'],
    [
      { ...createApiError(423, 'ACCOUNT_LOCKED', 'x', '/p'), retryAfterSeconds: 840 },
      'Too many attempts, try again in 14 minutes.',
    ],
    [createApiError(423, 'ACCOUNT_LOCKED', 'x', '/p'), 'Too many attempts, try again later.'],
    [createApiError(500, 'SERVER', 'boom', '/p'), 'Something went wrong. Please try again.'],
    [new Error('offline'), 'Something went wrong. Please try again.'],
  ])('loginErrorMessage(%p)', (error, expected) => {
    expect(loginErrorMessage(error)).toBe(expected);
  });

  test.each([
    [createApiError(404, 'NOT_FOUND', 'User 9 not found', '/p'), 'User 9 not found'],
    [createApiError(0, 'NETWORK_ERROR', NETWORK, '/p'), NETWORK],
    [createApiError(500, 'SERVER', '', '/p'), 'Something went wrong. Please try again.'],
    ['oops', 'Something went wrong. Please try again.'],
  ])('requestErrorMessage(%p)', (error, expected) => {
    expect(requestErrorMessage(error)).toBe(expected);
  });

  test('errorTraceId and errorNotice carry the trace ID only when there is one', () => {
    const traced = withTrace(createApiError(409, 'EMAIL_EXISTS', 'Taken', '/p'));
    expect(errorTraceId(traced)).toBe('trace-9');
    expect(errorTraceId(new Error('x'))).toBeUndefined();
    expect(errorNotice(traced)).toEqual({ message: 'Taken', traceId: 'trace-9' });
    expect(errorNotice(traced, 'Custom')).toEqual({ message: 'Custom', traceId: 'trace-9' });
    expect(errorNotice(createApiError(404, 'NOT_FOUND', 'Gone', '/p'))).toEqual({
      message: 'Gone',
    });
  });

  test.each([
    [900, 'Too many attempts, try again in 15 minutes.'],
    [61, 'Too many attempts, try again in 2 minutes.'],
    [60, 'Too many attempts, try again in 1 minute.'],
    [5, 'Too many attempts, try again in 1 minute.'],
    [0, 'Too many attempts, try again later.'],
    [undefined, 'Too many attempts, try again later.'],
  ])('lockedMessage(%p)', (seconds, expected) => {
    expect(lockedMessage(seconds)).toBe(expected);
  });

  describe('formFieldErrors', () => {
    const fields = ['currentPassword', 'newPassword'] as const;

    test('returns the 400 field errors that belong to the form', () => {
      const error = createApiError(400, 'INVALID_CURRENT_PASSWORD', 'Wrong', '/p', {
        currentPassword: 'Current password is incorrect',
        unrelated: 'ignored',
      });
      expect(formFieldErrors(error, fields)).toEqual({
        currentPassword: 'Current password is incorrect',
      });
    });

    test.each([
      [
        'a 401 (never a field error)',
        createApiError(401, 'INVALID_TOKEN', 'x', '/p', { newPassword: 'x' }),
      ],
      ['a 400 without fieldErrors', createApiError(400, 'MALFORMED_REQUEST', 'x', '/p')],
      ['a 400 with empty fieldErrors', { ...createApiError(400, 'X', 'x', '/p'), fieldErrors: {} }],
      ['a 400 for other fields only', createApiError(400, 'X', 'x', '/p', { email: 'x' })],
      ['a non-ApiError', new Error('x')],
    ])('is null for %s', (_label, error) => {
      expect(formFieldErrors(error, fields)).toBeNull();
    });
  });

  describe('userAdminErrorMessage', () => {
    test('explains CANNOT_MODIFY_SELF for the roles and for the status', () => {
      const role = createApiError(400, 'CANNOT_MODIFY_SELF', 'x', '/p', { roles: 'x' });
      const active = createApiError(400, 'CANNOT_MODIFY_SELF', 'x', '/p', { status: 'x' });
      expect(userAdminErrorMessage(role, 'Priya Sharma')).toBe(
        "You can't change your own roles. Ask another admin to do it.",
      );
      expect(userAdminErrorMessage(active, 'Priya Sharma')).toBe(
        "You can't deactivate or reactivate your own account. Ask another admin to do it.",
      );
    });

    test('explains LAST_ADMIN with the user name', () => {
      const error = createApiError(409, 'LAST_ADMIN', 'x', '/p');
      expect(userAdminErrorMessage(error, 'Daniel Brooks')).toBe(
        "Daniel Brooks is the last active admin, so they can't be demoted or deactivated. Make another user an admin first.",
      );
    });

    test('falls back to the server message', () => {
      expect(userAdminErrorMessage(createApiError(0, 'NETWORK_ERROR', NETWORK, '/p'), 'X')).toBe(
        NETWORK,
      );
    });
  });
});
