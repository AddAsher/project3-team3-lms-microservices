# k6 performance tests (P3-TST-005)

Load, stress and a short perf-smoke for the whole stack, through the gateway, with [k6](https://grafana.com/docs/k6/).
k6 runs **in Docker** (`grafana/k6:2.4.0`): nothing to install. Decisions: [`docs/ASSUMPTIONS.md`](../../docs/ASSUMPTIONS.md)
D-21. Latest results, in plain words: [`docs/perf/REPORT.md`](../../docs/perf/REPORT.md).

| Test | Script | Virtual users | Time | Checks |
|---|---|---|---|---|
| **load** | `load.js` | ramp to 100, hold 5 min | about 7 min | NFR-003 (p95 reads ≤ 500 ms, writes ≤ 800 ms), NFR-004 (≥ 200 req/s, errors < 1%), NFR-011 (saga p95 ≤ 5 s) |
| **stress** | `stress.js` | ramp to 200 (2× target), then 300 | about 10 min | NFR-005 (p95 < 1 s *including* 429/503, no request hangs) |
| **smoke** | `perf-smoke.js` | 50 for 60 s, reads only | about 1.5 min | p95 reads ≤ 500 ms, errors < 1% (HLD §6; nightly in CI) |

## The workload

Every test uses the same mix (`lib/workload.js`), one action per iteration, then a 0.25–0.5 s pause:

| Share | Requests | Accounts |
|---|---|---|
| 60% | `GET /courses` (paging, sorting, level and text filters), `GET /courses/{id}` | the 25 active seed users |
| 20% | `GET /courses/{id}/modules`, `GET /lessons/{id}`, `GET /courses/{id}/progress` | learner1–3 (seeded enrolments) |
| 10% | `GET /users/me` | the 25 active seed users |
| 10% | half: enrol in a published course (`POST /courses/{id}/enrolments` → 202), then poll `GET /enrolments/{id}` every 200 ms until CONFIRMED or REJECTED (`saga_duration`); half: `PUT /lessons/{id}/progress` with the status the lesson already has (changes nothing) | enrol: **throwaway learners** `k6-<run>-<vu>-<n>@lms.test`, registered by the test; progress: learner1–3 |

perf-smoke leaves the 10% writes out. The demo data is never changed: seed users only sign in and read, and the
progress PUT sends the status a lesson already has. Enrolments go to fresh throwaway learners, which
`.\scripts\lms.ps1 reset` removes along with everything else.

Sign-in: `setup()` signs in each seed account **once**, and every virtual user reuses those tokens (signing in
again only within a minute of the 15-minute expiry). Tokens are never printed.

## How to run

Start the stack first (`.\scripts\lms.ps1 up`, or `up -Ha`), then:

```powershell
.\tests\perf\run.ps1 -Test smoke        # 1.5 min, the quick check
.\tests\perf\run.ps1 -Test load         # about 7 min
.\tests\perf\run.ps1 -Test stress       # about 10 min, normal rate limits
.\tests\perf\run.ps1 -Test load -Ha     # HA mode: through the edge (nginx) to the two gateways
```

`run.ps1` (Windows PowerShell 5.1 and PowerShell 7):

- runs `grafana/k6` attached to `lms-net` with `BASE_URL=http://api-gateway:8080` (or, with `-Ha`, to
  `lms-edge-net` with `http://edge:8080`, because the edge is only on that network);
- checks the gateway's rate limits with `docker inspect` (see below) and prints the exact commands if they're wrong;
- empties the gateway's rate-limit counters first (`tests\api\reset-rate-limits.ps1`);
- takes one `docker stats --no-stream` snapshot in the busiest part of the run;
- writes everything to `tests\perf\results\<test>-<mode>-<time>\` (git-ignored; `-OutDir` to change it);
- exits with k6's code: 0 when every threshold passed, 99 when one failed.

### Rate limits

The gateway allows 100 requests/min per user and 20/min per IP on `/auth/**` (NFR-009, D-17), and every k6
request comes from one container. The load test sends about 8 requests/s per seed account, so it would mostly
measure the rate limiter. So:

- **load and smoke** run with the limits **raised, for that run only**, through the two environment overrides
  (the gateway reads them when it starts, so `up` must run after setting them):

  ```powershell
  $env:LMS_RATE_LIMIT_USER_PER_MINUTE='100000'
  $env:LMS_RATE_LIMIT_AUTH_IP_PER_MINUTE='100000'
  .\scripts\lms.ps1 up
  ```

- **stress** runs with the **normal limits**: the 429s are what NFR-005 expects to see. Clear the overrides and
  restart:

  ```powershell
  Remove-Item Env:LMS_RATE_LIMIT_USER_PER_MINUTE, Env:LMS_RATE_LIMIT_AUTH_IP_PER_MINUTE
  .\scripts\lms.ps1 down
  .\scripts\lms.ps1 up
  ```

After the runs, `.\scripts\lms.ps1 reset` (then `up`) brings back a clean demo state: the throwaway learners and
their enrolments are gone.

## Reading the results

| File | What it is |
|---|---|
| `results.md` | The NFR table (target, measured, PASS/MISS), the top 10 endpoints with p50/p95/p99, the status codes, the saga times and (stress) the 429 share per load level. Also printed at the end of the run. |
| `report.html` | k6's web dashboard report. Open it in a browser: requests per second, response times and VUs over time, plus per-metric tables. Look at the **Timings** tab for the p95 over time; in a stress run you can see where 429s start. |
| `summary.json` | Every metric as k6 exports it (`--summary-export`), including the per-endpoint (`{name:...}`) and per-status (`{status:...}`) sub-metrics. `run.ps1` removes k6's `setup_data` from it (it would hold the sign-in tokens). |
| `docker-stats.txt` | CPU and memory of every container in the middle of the run (the bottleneck is the one near its limit). |

A few words used in the results:

- **p95**: 95% of requests were faster than this. It ignores the slowest 5% (a typical user's worst-case), unlike
  the average, which a few very slow requests can hide in.
- **kind** tag: `read` (the catalogue, content and identity GETs), `write` (enrol POST and progress PUT),
  `poll` (the saga's `GET /enrolments/{id}`), `auth` (sign-in and sign-up). NFR-003 is checked on `read` and
  `write`.
- **Expected responses:** 2xx/3xx, plus 409 and 429 on enrol, and 429 anywhere (the rate limiter, expected under
  stress and absent with the raised limits). Anything else, or no answer within 10 s, is a failure
  (`http_req_failed`).
- **saga_duration** is what a user waits: from the enrol POST to the poll that sees CONFIRMED or REJECTED (so up to
  200 ms of polling on top). `saga_server_duration` is the server's own `decidedAt - requestedAt`.
- **Throughput:** k6's `http_reqs` rate averages over the whole run, ramps included; `results.md` also gives the
  rate during the 5-minute hold at 100 VUs.

## Files

```
tests/perf/
  load.js, stress.js, perf-smoke.js   the three tests (options, thresholds)
  lib/config.js                       base URL, seed IDs, think time, thresholds
  lib/auth.js                         sign-in once, token reuse
  lib/http.js                         one request helper (tags, timeout, 429/503/timeout metrics)
  lib/workload.js                     the mix and the enrol saga
  run.ps1                             runs a test in Docker and summarises it
```

CI: `.github/workflows/perf.yml` runs perf-smoke nightly on `dev` and on demand (not on PRs) and keeps the
report as an artifact for 14 days.
