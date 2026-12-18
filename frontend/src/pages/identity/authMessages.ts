import { isApiError } from '../../api/errors';
import type { Role } from '../../types/auth';

/** Router state the login page understands (set by ProtectedRoute and RegisterPage). */
export interface LoginLocationState {
  /**
   * Where the user was going before being sent to /login. Not set after a normal logout, so the
   * next login starts at "/".
   */
  from?: { pathname: string; search?: string; hash?: string };
  /** The roles allowed on `from` (none = any logged-in user); LoginPage returns there only if allowed. */
  roles?: Role[];
  /** Set by RegisterPage after a successful sign-up. */
  registered?: boolean;
  /** Pre-fills the email after registration. */
  email?: string;
}

const GENERIC_MESSAGE = 'Something went wrong. Please try again.';

/** An error to show in an Alert, with the backend's trace ID (shown as "Reference: …") if any. */
export interface ErrorNotice {
  message: string;
  traceId?: string;
}

/** The failed request's trace ID, if the error has one. */
export function errorTraceId(error: unknown): string | undefined {
  return isApiError(error) ? error.traceId : undefined;
}

/** "Too many attempts, try again in 15 minutes" from 423 ACCOUNT_LOCKED's Retry-After (seconds). */
export function lockedMessage(retryAfterSeconds?: number): string {
  if (!retryAfterSeconds) return 'Too many attempts, try again later.';
  const minutes = Math.max(1, Math.ceil(retryAfterSeconds / 60));
  return `Too many attempts, try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`;
}

/**
 * User-facing text for a failed login. 401 stays generic on purpose (don't reveal which part).
 * Errors that aren't about the credentials (server unreachable, rate limit, service down) keep
 * apiClient's message.
 */
export function loginErrorMessage(error: unknown): string {
  if (!isApiError(error)) return GENERIC_MESSAGE;
  if (['NETWORK_ERROR', 'RATE_LIMITED', 'SERVICE_UNAVAILABLE'].includes(error.code)) {
    return error.message;
  }
  if (error.code === 'ACCOUNT_LOCKED') return lockedMessage(error.retryAfterSeconds);
  if (error.status === 401) return 'Invalid email or password';
  if (error.status === 403) return 'This account is inactive';
  return GENERIC_MESSAGE;
}

/** Message for any other failed request: the server's message if there is one. */
export function requestErrorMessage(error: unknown): string {
  return isApiError(error) && error.message ? error.message : GENERIC_MESSAGE;
}

/** `{ message, traceId }` for an Alert, using `message` (default: requestErrorMessage). */
export function errorNotice(error: unknown, message = requestErrorMessage(error)): ErrorNotice {
  const traceId = errorTraceId(error);
  return traceId ? { message, traceId } : { message };
}

/**
 * The 400 field errors (VALIDATION_FAILED, MALFORMED_REQUEST, INVALID_CURRENT_PASSWORD, ...) that
 * belong to a form's `fields`, or null when there are none (then the page shows an Alert
 * instead). A 401 is never a field error: the app signs out by itself.
 */
export function formFieldErrors<Field extends string>(
  error: unknown,
  fields: readonly Field[],
): Partial<Record<Field, string>> | null {
  if (!isApiError(error) || error.status !== 400 || !error.fieldErrors) return null;
  const fieldErrors = error.fieldErrors;
  const known = fields.filter((field) => fieldErrors[field]);
  return known.length > 0
    ? (Object.fromEntries(known.map((field) => [field, fieldErrors[field]])) as Partial<
        Record<Field, string>
      >)
    : null;
}

/**
 * Admin user-management errors with a clear next step. `name` is the target user's full name.
 * - CANNOT_MODIFY_SELF: admins can't change their own roles or status (the row is disabled too).
 * - LAST_ADMIN: there must always be at least one active admin.
 */
export function userAdminErrorMessage(error: unknown, name: string): string {
  if (isApiError(error) && error.code === 'CANNOT_MODIFY_SELF') {
    return error.fieldErrors?.roles
      ? "You can't change your own roles. Ask another admin to do it."
      : "You can't deactivate or reactivate your own account. Ask another admin to do it.";
  }
  if (isApiError(error) && error.code === 'LAST_ADMIN') {
    return `${name} is the last active admin, so they can't be demoted or deactivated. Make another user an admin first.`;
  }
  return requestErrorMessage(error);
}
