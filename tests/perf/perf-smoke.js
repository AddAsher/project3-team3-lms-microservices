// perf-smoke (HLD §6): 50 virtual users for 60 seconds, reads only, with the read thresholds. The nightly and
// on-demand CI job (.github/workflows/perf.yml) runs it, and it is the quick local check. Needs the raised rate
// limits like the load test (50 VUs over 25 seed accounts is above 100 requests/min per user).
//   .\tests\perf\run.ps1 -Test smoke
import { READ_P95_MS, ERROR_RATE, SEED_PASSWORD, SUMMARY_TREND_STATS, breakdownThresholds } from './lib/config.js';
import { loginAll } from './lib/auth.js';
import { mixedIteration, seedAccounts } from './lib/workload.js';

export const options = {
  scenarios: {
    smoke: { executor: 'constant-vus', vus: 50, duration: '60s' },
  },
  setupTimeout: '2m',
  summaryTrendStats: SUMMARY_TREND_STATS,
  thresholds: {
    'http_req_duration{kind:read}': [`p(95)<${READ_P95_MS}`], // NFR-003 reads
    http_req_failed: [`rate<${ERROR_RATE}`],
    ...breakdownThresholds(['http_req_duration{kind:auth}', 'rate_limited', 'unavailable', 'timeouts']),
  },
};

export function setup() {
  return { tokens: loginAll(seedAccounts(), SEED_PASSWORD), runId: Date.now().toString(36) };
}

export default function (data) {
  mixedIteration(data, false);
}
