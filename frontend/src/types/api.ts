/** Paginated list response, mirrors the backend's page DTO. */
export interface PageResponse<T> {
  content: T[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
}

/** Error body returned by the backend's GlobalExceptionHandler (`ErrorResponse`). */
export interface ApiError {
  timestamp: string;
  status: number;
  code: string;
  message: string;
  path: string;
  fieldErrors?: Record<string, string> | null;
  /**
   * The request's correlation ID (body `traceId` or the `X-Correlation-Id` header). Quote it to
   * find the request in the backend log. Absent for mock errors and when the server sent none.
   */
  traceId?: string;
}
