import { AxiosHeaders, isAxiosError } from 'axios';
import type { ApiError } from '../types/api';

/** Builds an error in the shared `ErrorResponse` shape (see types/api.ts). Mocks use it too. */
export function createApiError(
  status: number,
  code: string,
  message: string,
  path: string,
  fieldErrors: Record<string, string> | null = null,
): ApiError {
  return { timestamp: new Date().toISOString(), status, code, message, path, fieldErrors };
}

/** True when `value` looks like an ApiError (what services throw on failure). */
export function isApiError(value: unknown): value is ApiError {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as ApiError).status === 'number' &&
    typeof (value as ApiError).code === 'string'
  );
}

export const NETWORK_ERROR_MESSAGE =
  "Can't reach the server. Check that the backend is running and try again.";
export const SERVICE_UNAVAILABLE_MESSAGE =
  'This service is temporarily unavailable. Please try again in a moment.';
const GENERIC_MESSAGE = 'Something went wrong. Please try again.';
/** Gateway and services put the request id here (exposed by the gateway's CORS config). */
const REQUEST_ID_HEADER = 'X-Request-Id';
const RETRY_AFTER_HEADER = 'Retry-After';
const REJECTED_BY_HEADER = 'X-Rejected-By';

/** "Please wait 1 second" / "Please wait 30 seconds" / "Please wait a moment" (no Retry-After). */
export function rateLimitedMessage(retryAfterSeconds?: number): string {
  if (!retryAfterSeconds) return 'Too many requests. Please wait a moment and try again.';
  const unit = retryAfterSeconds === 1 ? 'second' : 'seconds';
  return `Too many requests. Please wait ${retryAfterSeconds} ${unit} and try again.`;
}

/** P3 sends `[{field, message}]`; P2 and the mocks send `{field: message}`. Either becomes a map. */
type FieldErrorList = { field: string; message: string }[];
type RawFieldErrors = Record<string, string> | FieldErrorList | null | undefined;

/** The services' and gateway's error body: at least a code and a message. */
interface ErrorBody {
  code: string;
  message: string;
  timestamp?: string;
  path?: string;
  fieldErrors?: RawFieldErrors;
  traceId?: string | null;
}

function isErrorBody(data: unknown): data is ErrorBody {
  return (
    typeof data === 'object' &&
    data !== null &&
    typeof (data as ErrorBody).code === 'string' &&
    typeof (data as ErrorBody).message === 'string'
  );
}

/** `[{field, message}]` → `{field: message}` (the first message per field wins). */
export function toFieldErrorMap(fieldErrors: RawFieldErrors): Record<string, string> {
  if (!fieldErrors) return {};
  if (!Array.isArray(fieldErrors)) return fieldErrors;
  const map: Record<string, string> = {};
  for (const { field, message } of fieldErrors) {
    if (typeof field === 'string' && typeof message === 'string') map[field] ??= message;
  }
  return map;
}

/** "/api/v1/users/me" from the request's baseURL + url (no host, no query string). */
function requestPath(config?: { baseURL?: string; url?: string }): string {
  const full = `${config?.baseURL ?? ''}${config?.url ?? ''}`;
  if (!full) return '';
  try {
    return new URL(full, 'http://localhost').pathname;
  } catch {
    return full;
  }
}

/** Whole seconds from a `Retry-After` header (the gateway and identity send seconds, never a date). */
function parseRetryAfter(value: unknown): number | undefined {
  if (typeof value !== 'string' && typeof value !== 'number') return undefined;
  const seconds = Number(value);
  return Number.isFinite(seconds) && seconds >= 0 ? Math.ceil(seconds) : undefined;
}

/** Adds the optional fields only when they have a value, so the result stays a plain ApiError. */
function withExtras(
  error: ApiError,
  extras: { traceId?: string | null; retryAfterSeconds?: number; rejectedBy?: string },
): ApiError {
  const result = { ...error };
  if (extras.traceId) result.traceId = extras.traceId;
  if (extras.retryAfterSeconds !== undefined) result.retryAfterSeconds = extras.retryAfterSeconds;
  if (extras.rejectedBy) result.rejectedBy = extras.rejectedBy;
  return result;
}

/** Friendlier text for the two errors a user can do nothing about but wait. */
function friendlyMessage(status: number, code: string, message: string, retryAfter?: number) {
  if (code === 'RATE_LIMITED') return rateLimitedMessage(retryAfter);
  if (code === 'SERVICE_UNAVAILABLE') return SERVICE_UNAVAILABLE_MESSAGE;
  return status === 0 ? message : message || GENERIC_MESSAGE;
}

/**
 * Converts whatever a request rejected with into an ApiError, so pages only ever see that shape.
 * - Error body (`ErrorResponse`: timestamp, status, code, message, path, traceId, fieldErrors) →
 *   its code, message and field errors (as a `{field: message}` map), the HTTP status, `traceId`
 *   from the body or the X-Request-Id header, `retryAfterSeconds` from Retry-After and
 *   `rejectedBy` from X-Rejected-By (set only on answers the gateway itself produced).
 * - 429 RATE_LIMITED and 503 SERVICE_UNAVAILABLE get a friendly message (with Retry-After).
 * - No response (backend down, CORS refusal, timeout) → status 0, NETWORK_ERROR.
 * - A 502/503/504 without our body (a proxy's page) → SERVICE_UNAVAILABLE; any other response
 *   without our body → its status, UNKNOWN_ERROR.
 * - An ApiError is returned unchanged; anything else is UNKNOWN_ERROR with status 0.
 * Only these fields are copied: never the request config, its Authorization header or its body.
 */
export function toApiError(error: unknown): ApiError {
  // Axios errors first: an AxiosError also has a numeric `status` and a string `code`, so it
  // would pass isApiError — and it carries the request config with the Authorization header.
  if (!isAxiosError(error)) {
    if (isApiError(error)) return error;
    return { ...createApiError(0, 'UNKNOWN_ERROR', GENERIC_MESSAGE, ''), fieldErrors: {} };
  }

  const path = requestPath(error.config);
  const { response } = error;
  if (!response) {
    return { ...createApiError(0, 'NETWORK_ERROR', NETWORK_ERROR_MESSAGE, path), fieldErrors: {} };
  }

  const headers = AxiosHeaders.from(response.headers as AxiosHeaders);
  const headerValue = (name: string) => {
    const value = headers.get(name);
    return typeof value === 'string' ? value : undefined;
  };
  const retryAfterSeconds = parseRetryAfter(headers.get(RETRY_AFTER_HEADER));
  const rejectedBy = headerValue(REJECTED_BY_HEADER);
  const requestId = headerValue(REQUEST_ID_HEADER);
  const body: unknown = response.data;

  if (!isErrorBody(body)) {
    const unavailable = [502, 503, 504].includes(response.status);
    const code = unavailable ? 'SERVICE_UNAVAILABLE' : 'UNKNOWN_ERROR';
    return withExtras(
      {
        ...createApiError(
          response.status,
          code,
          friendlyMessage(response.status, code, GENERIC_MESSAGE, retryAfterSeconds),
          path,
        ),
        fieldErrors: {},
      },
      { traceId: requestId, retryAfterSeconds, rejectedBy },
    );
  }

  return withExtras(
    {
      timestamp: body.timestamp ?? new Date().toISOString(),
      status: response.status,
      code: body.code,
      message: friendlyMessage(response.status, body.code, body.message, retryAfterSeconds),
      path: body.path ?? path,
      fieldErrors: toFieldErrorMap(body.fieldErrors),
    },
    { traceId: body.traceId ?? requestId, retryAfterSeconds, rejectedBy },
  );
}
