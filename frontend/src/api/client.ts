/*
 * apiClient — the one HTTP client every module uses (shared layer, owned by M1: ask before editing).
 *
 * - Base URL: `${VITE_API_BASE_URL}/api/v1` (default http://localhost:8080, the gateway), so
 *   callers write paths like '/courses'.
 * - Adds `Authorization: Bearer <access token>` (never on the public /auth/* calls).
 * - Every failure rejects with an ApiError (api/errors.ts): code, message, fieldErrors map,
 *   traceId, retryAfterSeconds, rejectedBy. Never the raw axios error (it holds the token).
 * - 401 handling (P3 identity + gateway, ASSUMPTIONS D-17 and D-24):
 *     INVALID_TOKEN (expired or bad access token) → refresh once, retry the request once. Requests
 *       failing together wait for one shared refresh (refresh tokens are single use: two refreshes
 *       with the same token look like theft and revoke the whole session).
 *     TOKEN_REVOKED (an admin changed the user's roles or status) → end the session as 'revoked'.
 *     anything else, a failed retry or a refused refresh → end the session as 'expired'.
 *     /auth/login, /register, /refresh, /logout: a 401 there is the caller's business.
 *   A 403 never ends the session (the user is known, just not allowed).
 * - apiClient lives outside React. AuthProvider registers how to refresh (setRefreshHandler) and
 *   listens for the end of the session (onSessionEnd); ProtectedRoute then sends the user to /login.
 */
import axios, { isAxiosError } from 'axios';
import type { InternalAxiosRequestConfig } from 'axios';
import { tokenStorage } from '../auth/tokenStorage';
import { API_BASE_URL } from '../services/env';
import { createApiError, isApiError, toApiError } from './errors';

/** Why a session ended: 'revoked' = 401 TOKEN_REVOKED; 'expired' = every other end. */
export type SessionEndReason = 'expired' | 'revoked';

type SessionEndListener = (reason: SessionEndReason) => void;
const sessionEndListeners = new Set<SessionEndListener>();

/** Calls `listener` whenever the session ends on its own. Returns the unsubscribe function. */
export function onSessionEnd(listener: SessionEndListener): () => void {
  sessionEndListeners.add(listener);
  return () => {
    sessionEndListeners.delete(listener);
  };
}

/** The session is over: forget the tokens and tell the listeners why. */
export function endSession(reason: SessionEndReason): void {
  tokenStorage.clear();
  sessionEndListeners.forEach((listener) => listener(reason));
}

/** Gets and stores a new token pair (AuthProvider: identityService.refresh + tokenStorage). */
type RefreshHandler = () => Promise<void>;
let refreshHandler: RefreshHandler | null = null;
let refreshing: Promise<void> | null = null;

/** Registers (or, with null, removes) the function that refreshes the tokens. */
export function setRefreshHandler(handler: RefreshHandler | null): void {
  refreshHandler = handler;
}

async function runRefresh(): Promise<void> {
  if (!refreshHandler || tokenStorage.getRefreshToken() === null) {
    endSession('expired');
    throw createApiError(
      401,
      'INVALID_REFRESH_TOKEN',
      'Your session expired. Please sign in again.',
      '',
    );
  }
  try {
    await refreshHandler();
  } catch (error) {
    // 401 INVALID_REFRESH_TOKEN: used, expired, logged out or the user was deactivated. A network
    // error or 5xx keeps the session: the next request or the timer tries again.
    if (isApiError(error) && error.status === 401) endSession('expired');
    throw error;
  }
}

/**
 * Refreshes the tokens, at most once at a time: a call while a refresh is running gets the same
 * promise. Used by the 401 handler below and by AuthProvider's timer (shortly before expiry).
 */
export function refreshAccessToken(): Promise<void> {
  refreshing ??= runRefresh().finally(() => {
    refreshing = null;
  });
  return refreshing;
}

/** The public sign-in calls: no token sent, and a 401 there is not "the session ended". */
function isAuthEndpoint(config: { url?: string }): boolean {
  return /(^|\/)auth\/(login|register|refresh|logout)$/.test(config.url ?? '');
}

/** Adds `Authorization: Bearer <token>` when there is an access token (not on /auth/* calls). */
export function attachAuthToken(config: InternalAxiosRequestConfig): InternalAxiosRequestConfig {
  const token = tokenStorage.getAccessToken();
  if (token && !isAuthEndpoint(config)) {
    config.headers.set('Authorization', `Bearer ${token}`);
  }
  return config;
}

/** A request config after its one retry (a custom field; axios keeps unknown config fields). */
type RetriableConfig = InternalAxiosRequestConfig & { lmsRetried?: boolean };

function sentToken(config: InternalAxiosRequestConfig): string | null {
  const header = config.headers?.get?.('Authorization');
  return typeof header === 'string' ? header.replace(/^Bearer /, '') : null;
}

/** Response error interceptor (see the header comment). Exported for tests. */
export async function handleResponseError(error: unknown): Promise<unknown> {
  const apiError = toApiError(error);
  if (apiError.status !== 401 || !isAxiosError(error) || !error.config) throw apiError;
  const config = error.config as RetriableConfig;
  if (isAuthEndpoint(config)) throw apiError;

  if (apiError.code === 'TOKEN_REVOKED') {
    endSession('revoked');
    throw apiError;
  }
  if (apiError.code !== 'INVALID_TOKEN' || config.lmsRetried) {
    endSession('expired');
    throw apiError;
  }

  // Another refresh may already have replaced the token this request carried: just retry.
  const current = tokenStorage.getAccessToken();
  if (current === null || sentToken(config) === current) {
    try {
      await refreshAccessToken();
    } catch {
      throw apiError;
    }
  }
  return apiClient.request({ ...config, lmsRetried: true } as RetriableConfig);
}

/** Shared HTTP client: every module's service calls go through this instance. */
export const apiClient = axios.create({
  baseURL: `${API_BASE_URL}/api/v1`,
  headers: {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  },
});

apiClient.interceptors.request.use(attachAuthToken);
apiClient.interceptors.response.use(undefined, handleResponseError);
