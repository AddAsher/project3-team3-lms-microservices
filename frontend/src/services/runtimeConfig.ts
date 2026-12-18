/*
 * Runtime config (ME7, ASSUMPTIONS D-22): one web image for every environment (build once, P3-CI-002).
 *
 * The web container writes /config.js at start from LMS_API_BASE_URL (frontend/nginx/40-lms-config.sh):
 *   window.__LMS_CONFIG__ = { "apiBaseUrl": "https://localhost:8443" };
 * index.html loads it before the app. `npm run dev` serves public/config.js instead, which sets nothing,
 * so the app falls back to the build-time VITE_API_BASE_URL, then to the gateway on localhost:8080.
 */

/** What /config.js may set. */
export interface RuntimeConfig {
  apiBaseUrl?: unknown;
}

declare global {
  interface Window {
    __LMS_CONFIG__?: RuntimeConfig;
  }
}

export const DEFAULT_API_BASE_URL = 'http://localhost:8080';

/** The object /config.js set on window, if it ran. */
export function readRuntimeConfig(): RuntimeConfig | undefined {
  return typeof window === 'undefined' ? undefined : window.__LMS_CONFIG__;
}

function httpUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return /^https?:\/\/\S+$/i.test(trimmed) ? trimmed : null;
}

/**
 * The gateway's base URL, without /api/v1 (apiClient adds it): the runtime value if it is an http(s) URL,
 * else the build-time one, else http://localhost:8080. Trailing slashes and a trailing /api/v1 (the P2
 * setting) are dropped, so an old .env.local keeps working.
 */
export function resolveApiBaseUrl(runtime: unknown, buildTime: string | undefined): string {
  const fromRuntime =
    typeof runtime === 'object' && runtime !== null
      ? httpUrl((runtime as RuntimeConfig).apiBaseUrl)
      : null;
  const chosen = fromRuntime ?? httpUrl(buildTime) ?? DEFAULT_API_BASE_URL;
  return chosen.replace(/\/+$/, '').replace(/\/api\/v1$/, '');
}
