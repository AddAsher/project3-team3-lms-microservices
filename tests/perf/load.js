// Load test: the nominal mixed workload at 100 virtual users (P3-TST-005; NFR-003, NFR-004, NFR-011).
//   ramp 0 -> 100 VUs in 1 min, hold 100 for 5 min, ramp down in 30 s.
// Run it with the raised rate limits (run.ps1 checks): at 100 VUs over 25 seed accounts each account sends
// about 8 requests/s, far above the normal 100/min per user, and that is not what this test measures.
//   .\tests\perf\run.ps1 -Test load
import {
  READ_P95_MS, WRITE_P95_MS, ERROR_RATE, MIN_RPS, SAGA_P95_MS, SEED_PASSWORD, SUMMARY_TREND_STATS,
  breakdownThresholds,
} from './lib/config.js';
import { loginAll } from './lib/auth.js';
import { mixedIteration, seedAccounts, tagVu } from './lib/workload.js';

const RAMP_UP_S = 60;
const HOLD_S = 300;

export const options = {
  scenarios: {
    load: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: `${RAMP_UP_S}s`, target: 100 },
        { duration: `${HOLD_S}s`, target: 100 },
        { duration: '30s', target: 0 },
      ],
      gracefulRampDown: '30s',
    },
  },
  setupTimeout: '3m',
  summaryTrendStats: SUMMARY_TREND_STATS,
  thresholds: {
    'http_req_duration{kind:read}': [`p(95)<${READ_P95_MS}`], // NFR-003 reads
    'http_req_duration{kind:write}': [`p(95)<${WRITE_P95_MS}`], // NFR-003 writes
    http_req_failed: [`rate<${ERROR_RATE}`], // NFR-004 errors
    http_reqs: [`rate>=${MIN_RPS}`], // NFR-004 throughput (whole run, ramps included)
    saga_duration: [`p(95)<${SAGA_P95_MS}`], // NFR-011
    ...breakdownThresholds([
      // The 5-minute hold at 100 VUs on its own: run.ps1 divides this count by HOLD_S for the
      // steady-state throughput, since k6's http_reqs rate also averages over the ramps.
      'http_reqs{phase:steady}',
      'http_req_failed{phase:steady}',
      'http_req_duration{phase:steady}',
      'http_req_duration{kind:poll}',
      'http_req_duration{kind:auth}',
      'saga_server_duration',
      'saga_outcome{outcome:CONFIRMED}',
      'saga_outcome{outcome:REJECTED}',
      'saga_outcome{outcome:timeout}',
      'rate_limited',
      'unavailable',
      'timeouts',
    ]),
  },
};

export function setup() {
  return {
    tokens: loginAll(seedAccounts(), SEED_PASSWORD),
    runId: Date.now().toString(36),
    startedAt: Date.now(),
    holdSeconds: HOLD_S,
  };
}

export default function (data) {
  const elapsed = (Date.now() - data.startedAt) / 1000;
  tagVu('phase', elapsed < RAMP_UP_S ? 'ramp-up' : elapsed < RAMP_UP_S + HOLD_S ? 'steady' : 'ramp-down');
  mixedIteration(data, true);
}
