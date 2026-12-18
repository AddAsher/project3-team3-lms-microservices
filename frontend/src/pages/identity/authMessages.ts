import { isApiError } from '../../services/apiError';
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

/**
 * User-facing text for a failed login. 401 stays generic on purpose (don't reveal which part).
 * "Can't reach the server" is shown as-is: it isn't about the credentials.
 */
export function loginErrorMessage(error: unknown): string {
  if (isApiError(error) && error.code === 'NETWORK_ERROR') return error.message;
  if (isApiError(error) && error.status === 401) return 'Invalid email or password';
  if (isApiError(error) && error.status === 403) return 'This account is inactive';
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
 * The 400 field errors that belong to a form's `fields`, or null when there are none (then the
 * page shows an Alert instead). A 401 is never a field error: the app logs out by itself.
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
 * - CANNOT_MODIFY_SELF: admins can't change their own role or status (the row is disabled too).
 * - LAST_ADMIN: there must always be at least one active admin.
 */
export function userAdminErrorMessage(error: unknown, name: string): string {
  if (isApiError(error) && error.code === 'CANNOT_MODIFY_SELF') {
    return error.fieldErrors?.role
      ? "You can't change your own role. Ask another admin to do it."
      : "You can't deactivate or reactivate your own account. Ask another admin to do it.";
  }
  if (isApiError(error) && error.code === 'LAST_ADMIN') {
    return `${name} is the last active admin, so they can't be demoted or deactivated. Make another user an admin first.`;
  }
  return requestErrorMessage(error);
}
