import { AxiosHeaders, isAxiosError } from 'axios';
import type { ApiError } from '../types/api';

/** Builds an error in the backend's `ErrorResponse` shape (see types/api.ts). */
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
const GENERIC_MESSAGE = 'Something went wrong. Please try again.';
const TRACE_HEADER = 'X-Correlation-Id';

/** The backend's error body: at least a code and a message (other fields are optional here). */
interface ErrorBody {
  code: string;
  message: string;
  timestamp?: string;
  path?: string;
  fieldErrors?: Record<string, string> | null;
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

/** Adds `traceId` only when there is one, so the result stays a plain ApiError otherwise. */
function withTrace(error: ApiError, traceId: string | null | undefined): ApiError {
  return traceId ? { ...error, traceId } : error;
}

/**
 * Converts whatever a request rejected with into an ApiError, so pages only ever see that shape.
 * - Backend error body → its code/message/fieldErrors (fieldErrors default `{}`), the HTTP status,
 *   and `traceId` from the body or the X-Correlation-Id header.
 * - No response (backend down, CORS refusal, timeout) → status 0, `NETWORK_ERROR`.
 * - A response without our body (e.g. a proxy's HTML page) → its status, `UNKNOWN_ERROR`.
 * - An ApiError is returned unchanged; anything else is `UNKNOWN_ERROR` with status 0.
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

  const headerTrace = AxiosHeaders.from(response.headers as AxiosHeaders).get(TRACE_HEADER);
  const headerTraceId = typeof headerTrace === 'string' ? headerTrace : undefined;
  const body: unknown = response.data;
  if (!isErrorBody(body)) {
    return withTrace(
      {
        ...createApiError(response.status, 'UNKNOWN_ERROR', GENERIC_MESSAGE, path),
        fieldErrors: {},
      },
      headerTraceId,
    );
  }

  return withTrace(
    {
      timestamp: body.timestamp ?? new Date().toISOString(),
      status: response.status,
      code: body.code,
      message: body.message,
      path: body.path ?? path,
      fieldErrors: body.fieldErrors ?? {},
    },
    body.traceId ?? headerTraceId,
  );
}
