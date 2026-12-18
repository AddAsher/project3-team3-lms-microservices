import axios from 'axios';
import type { InternalAxiosRequestConfig } from 'axios';
import { toApiError } from './apiError';
import { API_BASE_URL } from './env';
import { tokenStorage } from './tokenStorage';

/** Adds `Authorization: Bearer <token>` when a token is stored. */
export function attachAuthToken(config: InternalAxiosRequestConfig): InternalAxiosRequestConfig {
  const token = tokenStorage.get();
  if (token) {
    config.headers.set('Authorization', `Bearer ${token}`);
  }
  return config;
}

/*
 * Global 401 handling. apiClient lives outside React, so it can't log anyone out itself: it clears
 * the stored token and tells its listeners the error code (AuthProvider subscribes on mount and logs
 * out with "Your session expired", or "Your role was changed" for ROLE_CHANGED). No hard redirect:
 * ProtectedRoute sends the user to /login.
 */
/** `code` is the 401's error code (e.g. 'TOKEN_EXPIRED', 'ROLE_CHANGED'), if known. */
type UnauthorizedListener = (code?: string) => void;
const unauthorizedListeners = new Set<UnauthorizedListener>();

/** Calls `listener` whenever the session is found to be gone. Returns the unsubscribe function. */
export function onUnauthorized(listener: UnauthorizedListener): () => void {
  unauthorizedListeners.add(listener);
  return () => {
    unauthorizedListeners.delete(listener);
  };
}

/** The session is gone (401 outside login/register): clear the token and tell the listeners why. */
export function notifyUnauthorized(code?: string): void {
  tokenStorage.clear();
  unauthorizedListeners.forEach((listener) => listener(code));
}

/** POST /auth/login and /auth/register: a 401 there means "wrong credentials", not "logged out". */
function isAuthRequest(error: unknown): boolean {
  if (!axios.isAxiosError(error) || !error.config) return false;
  const { method = '', url = '' } = error.config;
  return method.toLowerCase() === 'post' && /\/auth\/(login|register)$/.test(url);
}

/**
 * Response error interceptor: every failure becomes an ApiError (never the raw axios error, which
 * holds the request config and its Authorization header). A 401 on any request except login and
 * register logs the user out; a 403 never does (the user is known, just not allowed).
 */
export function handleResponseError(error: unknown): Promise<never> {
  const apiError = toApiError(error);
  if (apiError.status === 401 && !isAuthRequest(error)) {
    notifyUnauthorized(apiError.code);
  }
  return Promise.reject(apiError);
}

/** Shared HTTP client: every module's service calls go through this instance. */
export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  },
});

apiClient.interceptors.request.use(attachAuthToken);
apiClient.interceptors.response.use(undefined, handleResponseError);
