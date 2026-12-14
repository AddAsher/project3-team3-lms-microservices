// Stress test: the same mix, ramped to 2x the target (200 VUs) and beyond (300), with the NORMAL rate limits
// (P3-TST-005; NFR-005). Above capacity the system must say no quickly (429 or 503, p95 < 1 s) instead of
// hanging. 429s are expected here: they are the gateway's rate limiter (100/min per user, 20/min per IP on
// /auth/**) doing its job, so they don't count as failures.
//   .\tests\perf\run.ps1 -Test stress
//
// Stages: 0 -> 100 VUs (1 min), -> 200 (2 min), hold 200 (2 min), -> 300 (2 min), hold 300 (1 min), -> 0 (1 min).
import { STRESS_P95_MS, SEED_PASSWORD, SUMMARY_TREND_STATS, breakdownThresholds } from './lib/config.js';
import { loginAll } from './lib/auth.js';
import { mixedIteration, seedAccounts, tagVu } from './lib/workload.js';
import exec from 'k6/execution';

// Load levels for the "when did 429s start" table: active VUs rounded up to a multiple of 50.
const LEVELS = [50, 100, 150, 200, 250, 300];

export const options = {
  scenarios: {
    stress: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '1m', target: 100 },
        { duration: '2m', target: 200 },
        { duration: '2m', target: 200 },
        { duration: '2m', target: 300 },
        { duration: '1m', target: 300 },
        { duration: '1m', target: 0 },
      ],
      gracefulRampDown: '30s',
    },
  },
  setupTimeout: '5m',
  summaryTrendStats: SUMMARY_TREND_STATS,
  thresholds: {
    // NFR-005: every answer, 429s and 503s included, within 1 s at p95, and no request left hanging.
    http_req_duration: [`p(95)<${STRESS_P95_MS}`],
    timeouts: ['count<1'],
    ...breakdownThresholds([
      'rate_limited',
      'unavailable',
      'http_req_failed',
      'http_req_duration{expected_response:true}',
      'http_req_duration{status:429}',
      'http_req_duration{kind:read}',
      'http_req_duration{kind:write}',
      'saga_duration',
      'saga_server_duration',
      'saga_outcome{outcome:CONFIRMED}',
      'saga_outcome{outcome:REJECTED}',
      'saga_outcome{outcome:timeout}',
      'saga_outcome{outcome:rate_limited}',
      ...LEVELS.map((v) => `rate_limited{vus:${v}}`),
      ...LEVELS.map((v) => `unavailable{vus:${v}}`),
      ...LEVELS.map((v) => `http_req_duration{vus:${v}}`),
      ...LEVELS.map((v) => `http_reqs{vus:${v}}`),
    ]),
  },
};

export function setup() {
  // With the normal limits only 20 sign-ins per minute pass from one IP: loginAll waits out the 429s.
  return {
    tokens: loginAll(seedAccounts(), SEED_PASSWORD),
    runId: Date.now().toString(36),
    startedAt: Date.now(),
  };
}

export default function (data) {
  const active = exec.instance.vusActive;
  tagVu('vus', Math.min(300, Math.max(50, Math.ceil(active / 50) * 50)));
  mixedIteration(data, true);
}
