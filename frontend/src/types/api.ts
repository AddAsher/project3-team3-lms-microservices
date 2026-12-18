/** Paginated list response, mirrors the services' page DTO. */
export interface PageResponse<T> {
  content: T[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
}

/**
 * Every failed request, in the shape of the services' and gateway's `ErrorResponse`
 * (HLD §4.8: timestamp, status, code, message, path, traceId, fieldErrors), as apiClient hands
 * it to callers (api/errors.ts toApiError). Mocks throw the same shape.
 */
export interface ApiError {
  timestamp: string;
  status: number;
  code: string;
  message: string;
  path: string;
  /** Invalid fields as `{field: message}` (the wire format is a `[{field, message}]` list). */
  fieldErrors?: Record<string, string> | null;
  /**
   * The request's trace id (body `traceId`, else the `X-Request-Id` header). Quote it to find the
   * request in the logs. Absent for mock errors and when the server sent none.
   */
  traceId?: string;
  /** Seconds from `Retry-After` (429 RATE_LIMITED, 423 ACCOUNT_LOCKED, 503). */
  retryAfterSeconds?: number;
  /** `X-Rejected-By` header: 'api-gateway' when the gateway itself refused the request. */
  rejectedBy?: string;
}
