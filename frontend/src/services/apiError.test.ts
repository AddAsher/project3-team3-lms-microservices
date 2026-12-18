import { createApiError, isApiError } from './apiError';

describe('apiError', () => {
  test('createApiError builds the backend ErrorResponse shape', () => {
    expect(createApiError(404, 'NOT_FOUND', 'User not found', '/api/v1/users/99')).toEqual({
      timestamp: expect.any(String),
      status: 404,
      code: 'NOT_FOUND',
      message: 'User not found',
      path: '/api/v1/users/99',
      fieldErrors: null,
    });
    expect(
      createApiError(400, 'VALIDATION_FAILED', 'Invalid', '/x', { email: 'Required' }).fieldErrors,
    ).toEqual({ email: 'Required' });
  });

  test.each([
    [createApiError(401, 'X', 'm', '/p'), true],
    [{ status: 500, code: 'E' }, true],
    [new Error('boom'), false],
    [{ status: '401', code: 'X' }, false],
    [{ status: 401 }, false],
    [null, false],
    ['error', false],
  ])('isApiError(%p) is %p', (value, expected) => {
    expect(isApiError(value)).toBe(expected);
  });
});
