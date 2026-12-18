import { execFileSync } from 'node:child_process';
import { defineConfig } from 'cypress';

// DEV ONLY, API mode only (cypress/support/e2e.ts): the same as tests/api/reset-rate-limits.ps1. The
// gateway allows 20 sign-ins per minute per IP (ASSUMPTIONS D-17) and the specs sign in more often than
// that, so each test starts with empty rate-limit buckets in the dev stack's Redis. Deletes only the rate
// limiter's keys, never the token revocation markers. The limits themselves are unchanged.
const REDIS_CONTAINER = process.env.LMS_REDIS_CONTAINER ?? 'lms-redis-1';
const RESET_SCRIPT =
  "local n = 0 for _, k in ipairs(redis.call('KEYS', ARGV[1])) do redis.call('DEL', k) n = n + 1 end return n";

function resetRateLimits(): number | null {
  try {
    const output = execFileSync(
      'docker',
      ['exec', REDIS_CONTAINER, 'redis-cli', 'EVAL', RESET_SCRIPT, '0', 'request_rate_limiter.*'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 10_000 },
    );
    return Number(output.trim());
  } catch (error) {
    console.warn(
      `Rate limits not reset (dev stack Redis '${REDIS_CONTAINER}' not reachable): ${error}`,
    );
    return null;
  }
}

export default defineConfig({
  e2e: {
    baseUrl: 'http://localhost:5173',
    // Desktop size: below 1024px (Tailwind `lg`) the sidebar becomes a hidden drawer.
    viewportWidth: 1280,
    viewportHeight: 800,
    video: false,
    setupNodeEvents(on) {
      on('task', { resetRateLimits });
    },
  },
});
