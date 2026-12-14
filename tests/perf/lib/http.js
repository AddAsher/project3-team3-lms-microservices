// One request helper for every test: JSON, bearer token, timeout, tags and the extra metrics.
import http from 'k6/http';
import { check } from 'k6';
import { Rate, Counter } from 'k6/metrics';
import { API, REQUEST_TIMEOUT } from './config.js';

// Share of answers that were 429 (rate limited) or 503 (service unavailable), per request. The `vus` and
// `phase` tags the tests set on the VU go with them, so the summary can show the share per load level.
export const rateLimited = new Rate('rate_limited');
export const unavailable = new Rate('unavailable');
// Requests that got no answer within REQUEST_TIMEOUT (k6 error code 1050): a "hang" for NFR-005. Every
// request adds 0 or 1, so the metric exists (and its threshold is checked) even when nothing timed out.
export const timeouts = new Counter('timeouts');

// Statuses a test expects by default: any 2xx/3xx, and 429. 429 is the gateway's rate limiter doing its
// job: expected under stress (NFR-005), and in load and smoke (raised limits) it should not appear at all;
// the summary still counts it (http_reqs{status:429}). Everything else (4xx, 5xx, timeouts) is a failure.
export const DEFAULT_EXPECTED = http.expectedStatuses({ min: 200, max: 399 }, 429);
http.setResponseCallback(DEFAULT_EXPECTED);

/**
 * Sends one API call.
 * @param {string} method GET, POST, PUT...
 * @param {string} path   path after /api/v1, e.g. /courses/<id>
 * @param {object} o      { token, body, name (grouped path for the per-endpoint table), kind (read, write,
 *                        poll, auth), expected (list of statuses that are not failures for this call) }
 */
export function call(method, path, o) {
  const headers = { Accept: 'application/json' };
  if (o.token) headers.Authorization = `Bearer ${o.token}`;
  if (o.body !== undefined) headers['Content-Type'] = 'application/json';
  const params = {
    headers,
    timeout: REQUEST_TIMEOUT,
    tags: { name: o.name, kind: o.kind },
  };
  if (o.expected) params.responseCallback = http.expectedStatuses(...o.expected);

  const res = http.request(method, `${API}${path}`, o.body === undefined ? null : JSON.stringify(o.body), params);

  rateLimited.add(res.status === 429, { name: o.name });
  unavailable.add(res.status === 503, { name: o.name });
  timeouts.add(res.error_code === 1050 ? 1 : 0, { name: o.name });
  const allowed = o.expected || null;
  check(res, {
    [`${o.name}: expected status`]: (r) => (allowed ? allowed.includes(r.status)
      : (r.status >= 200 && r.status < 400) || r.status === 429),
  }, { name: o.name });
  return res;
}

/** The JSON body, or null when there is none or it isn't JSON. */
export function json(res) {
  try {
    return res.json();
  } catch (e) {
    return null;
  }
}

/** Seconds from a 429's Retry-After header, at least 1. */
export function retryAfter(res) {
  const s = parseInt(res.headers['Retry-After'] || '1', 10);
  return Number.isFinite(s) && s > 0 ? s : 1;
}
