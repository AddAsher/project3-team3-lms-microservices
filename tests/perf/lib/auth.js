// Sign-in for the k6 tests. Tokens are never logged or printed. k6 copies setup()'s return value (with these
// tokens) into --summary-export as setup_data: run.ps1 removes it from summary.json as soon as k6 ends.
//
// setup() signs in each seed account once (loginAll) and hands the tokens to every VU. A VU then reuses that
// token and signs in again itself only when it is within a minute of expiry (access tokens last 15 minutes,
// D-16). So a run does one login per account, not one per request or per VU: the gateway allows 20 sign-in
// requests per minute per IP (D-17), and every k6 request comes from one container address.
import { sleep, fail } from 'k6';
import { call, json, retryAfter } from './http.js';

const REFRESH_MARGIN_MS = 60 * 1000;

// Per VU: each VU has its own JavaScript runtime, so this cache is never shared between VUs.
const cache = {};

/** POST /auth/login. Returns { token, expiresAt } or null. 429 is returned as { limited: <seconds> }. */
export function login(email, password) {
  const res = call('POST', '/auth/login', {
    body: { email, password },
    name: 'POST /auth/login',
    kind: 'auth',
    expected: [200, 429],
  });
  if (res.status === 429) return { limited: retryAfter(res) };
  if (res.status !== 200) return null;
  const body = json(res);
  if (!body || !body.accessToken) return null;
  return { token: body.accessToken, expiresAt: body.expiresAt };
}

/**
 * For setup(): signs in every account once, waiting out the per-IP sign-in limit (429 + Retry-After) when
 * the stack runs with the normal limits (stress). Fails the test if an account can't sign in.
 */
export function loginAll(emails, password) {
  const tokens = {};
  for (const email of emails) {
    let result = null;
    for (let attempt = 0; attempt < 30; attempt++) {
      result = login(email, password);
      if (result && result.limited) {
        sleep(result.limited);
        continue;
      }
      break;
    }
    if (!result || result.limited) fail(`setup: could not sign in as ${email}`);
    tokens[email] = result;
  }
  return tokens;
}

/**
 * The bearer token for this account: the cached one (from setup or an earlier login), or a fresh login when
 * it is missing or about to expire. null when the login failed (e.g. 429 under stress): the caller skips.
 */
export function tokenFor(email, password, setupTokens) {
  let entry = cache[email] || (setupTokens && setupTokens[email]);
  if (!entry || entry.expiresAt - Date.now() < REFRESH_MARGIN_MS) {
    const fresh = login(email, password);
    if (!fresh || fresh.limited) return null;
    entry = fresh;
  }
  cache[email] = entry;
  return entry.token;
}
