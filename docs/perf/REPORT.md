# Performance test report (P3-TST-005)

**Date:** 2026-12-13. **Branch:** `module/m1-identity` (= `dev` + the ME6 commits). **Tool:** k6 2.4.0 in Docker.
How to run the tests yourself: [`tests/perf/README.md`](../../tests/perf/README.md). Decisions: [`ASSUMPTIONS.md`](../ASSUMPTIONS.md) D-21.

**In one sentence:** on one laptop, at 100 simultaneous virtual users the LMS answers reads in 4 ms and writes in
6 ms (p95), handles about 290 requests per second with no errors, and confirms an enrolment in about 1.6 s (p95);
at 2-3 times that load it turns the extra requests away with a 429 in about 2 ms instead of slowing down.
**Every NFR target is met.**

## 1. Setup

| | |
|---|---|
| Machine | one Windows 11 laptop/desktop: AMD Ryzen 7 9800X3D (8 cores, 16 threads), 47 GB RAM |
| Docker | Docker Desktop 29.9.2 (WSL 2), 16 CPUs and 23 GB memory for all containers; each Java service limited to 768 MB |
| What runs on it | **everything at once**: k6 (the load generator), the gateway, six services, config-server, Postgres, Kafka, Redis (and in HA mode the nginx edge and a second copy of gateway, identity, course and enrolment-assessment) |
| Entry point | all traffic goes through the gateway, as a browser's would (JWT check, role check, rate limiter, routing) |
| Data | the dev seed data (27 users, 11 published courses, content and progress for learner1-3). Enrolments use throwaway learners created by the test. Afterwards `.\scripts\lms.ps1 reset`, then `up` and `smoke.ps1`: a clean demo state, all smoke checks passed. |

| Test | Virtual users | Duration | Rate limits |
|---|---|---|---|
| **Load**, normal mode | ramp to 100 in 1 min, hold 5 min, ramp down 30 s | 6.5 min | **raised** for this run (100,000/min) |
| **Load**, HA mode | the same, through the edge to two gateways | 6.5 min | **raised** for this run |
| **Stress** | ramp to 100, 200 (2× the target), hold, 300, hold, down | 9 min | **normal** (100/min per user, 20/min per IP on sign-in) |
| **perf-smoke** | 50 for 60 s, reads only | 1 min | **raised** for this run |

**The workload** (the same in every test): 60% catalogue reads (course list with paging, sorting and filters;
course details), 20% content reads (modules, a lesson, my progress), 10% "my account", 10% writes (half: enrol in
a course and wait for the saga to confirm it; half: save lesson progress). Each virtual user waits 0.25-0.5 s
between actions. **Why the limits were raised for load:** k6 sends everything from one machine with 25 accounts,
so each account makes about 8 requests per second; with the normal limit of 100 per minute per user the test would
only measure the rate limiter. They were raised through the gateway's two environment overrides, for those runs
only. The stress test keeps the normal limits, because the 429s are what it checks.

## 2. Results per NFR

### Normal mode, 100 virtual users

| NFR | What | Target | Measured | Result |
|---|---|---|---|---|
| NFR-003 | response time, reads | p95 ≤ 500 ms | **4 ms** | PASS |
| NFR-003 | response time, writes | p95 ≤ 800 ms | **6 ms** | PASS |
| NFR-004 | throughput during the 5-minute hold | ≥ 200 req/s | **294 req/s** | PASS |
| NFR-004 | throughput over the whole run (ramps included) | ≥ 200 req/s | 259 req/s | PASS |
| NFR-004 | error rate | < 1% | **0.00%** (0 of 101,285) | PASS |
| NFR-011 | enrolment saga, request to confirmed | p95 ≤ 5 s | **1.63 s** (p50 1.02 s) | PASS |

### HA mode, 100 virtual users

| NFR | Target | Measured | Result |
|---|---|---|---|
| NFR-003 reads | p95 ≤ 500 ms | **6 ms** | PASS |
| NFR-003 writes | p95 ≤ 800 ms | **8 ms** | PASS |
| NFR-004 throughput (hold) | ≥ 200 req/s | **290 req/s** (254 whole run) | PASS |
| NFR-004 errors | < 1% | **0.00%** (0 of 99,881) | PASS |
| NFR-011 saga | p95 ≤ 5 s | **1.43 s** (p50 0.82 s) | PASS |

### Stress, up to 300 virtual users, normal rate limits

| NFR | What | Target | Measured | Result |
|---|---|---|---|---|
| NFR-005 | response time of every answer, 429s included, at 2× load and above | p95 < 1 s | **3 ms** | PASS |
| NFR-005 | requests left hanging (no answer within 10 s) | none | **0** | PASS |
| NFR-005 | the system says "no" instead of failing | 429 or 503 | **91% 429**, **0** 503, **0** other errors | PASS |

### perf-smoke, 50 virtual users, reads only

| Check | Target | Measured | Result |
|---|---|---|---|
| read response time | p95 ≤ 500 ms | **5 ms** | PASS |
| errors | < 1% | **0.00%** (0 of 7,987) | PASS |

**About the throughput number:** 290 req/s is what 100 users with a 0.25-0.5 s pause can send; the system kept up
with all of it. It is the target met, not the system's maximum: no container was close to its limit (section 7).

## 3. Per endpoint (load, normal mode, top 10 by requests)

| Endpoint | Requests | p50 | p95 | p99 | max |
|---|---:|---:|---:|---:|---:|
| `GET /courses/{id}` | 24,091 | 2 ms | 3 ms | 5 ms | 27 ms |
| `GET /courses` (list, filters) | 23,959 | 3 ms | 4 ms | 5 ms | 23 ms |
| `GET /enrolments/{id}` (saga polling) | 20,256 | 3 ms | 4 ms | 6 ms | 166 ms |
| `GET /users/me` | 8,017 | 3 ms | 5 ms | 6 ms | 10 ms |
| `GET /courses/{id}/progress` | 5,336 | 4 ms | 5 ms | 7 ms | 19 ms |
| `GET /courses/{id}/modules` | 5,323 | 4 ms | 5 ms | 6 ms | 9 ms |
| `GET /lessons/{id}` | 5,273 | 3 ms | 4 ms | 6 ms | 12 ms |
| `POST /courses/{id}/enrolments` | 4,117 | 4 ms | 7 ms | 10 ms | 140 ms |
| `PUT /lessons/{id}/progress` | 4,052 | 5 ms | 6 ms | 8 ms | 13 ms |
| `POST /auth/login` | 443 | 50 ms | 54 ms | 59 ms | 87 ms |

Sign-in is the slowest endpoint by design: the password check (BCrypt) is deliberately expensive, about 50 ms.
It runs once per session, not per request. Every other endpoint answers in single-digit milliseconds.

## 4. Enrolment saga (NFR-011)

| | p50 | p95 | sagas |
|---|---:|---:|---|
| Normal mode, as the user sees it (request → poll shows CONFIRMED) | 1.02 s | 1.63 s | 4,117, all CONFIRMED |
| Normal mode, server's own times (`decidedAt - requestedAt`) | 0.88 s | 1.43 s | |
| HA mode, as the user sees it | 0.82 s | 1.43 s | 4,146, all CONFIRMED |
| HA mode, server's own times | 0.76 s | 1.22 s | |

None timed out and none was rejected (every course was published). **Where the second goes:** the saga crosses
Kafka twice (enrolment-assessment → course-service → back), and each side's outbox relay looks for new messages
every 1 s (`relay-delay: 1000`). So a saga waits 0-2 s, about 1 s on average, almost all of it waiting for the next
relay poll, not doing work. In HA mode there are two relays on each side taking turns, which is probably why it is a bit
faster. Well inside the 5 s target; if it ever needs to be faster, the relay delay is a setting (owners: M4 Dennis
and M2 Tushar).

**Found by this test:** at first every enrolment stayed PENDING. enrolment-assessment-service didn't read the
Kafka address from `KAFKA_BOOTSTRAP_SERVERS`, so in Docker it tried `localhost:9092` and its saga commands never
left the service. Fixed with one line in its `application.yml` (commit `fix(enrolment): read Kafka bootstrap
servers from KAFKA_BOOTSTRAP_SERVERS`, with the integration lead's OK), before the measured runs.

## 5. Normal mode vs HA mode

| | Normal | HA | Difference |
|---|---:|---:|---|
| reads p95 | 4 ms | 6 ms | +2 ms |
| writes p95 | 6 ms | 8 ms | +2 ms |
| slowest request (max) | 166 ms | 236 ms | |
| throughput during the hold | 294 req/s | 290 req/s | the same |
| errors | 0% | 0% | |
| saga p95 | 1.63 s | 1.43 s | 0.2 s faster |

**Running two copies doesn't make it faster on one machine, and it isn't meant to.** Both copies share the same
CPUs, and throughput was set by what 100 users send, not by a limit of the system. HA adds one network hop (the
nginx edge), which costs about 2 ms; the edge also opens a new connection to a gateway for every request (its
variable upstream, D-18, has no keep-alive pool), which adds a little more. What HA buys is **surviving the loss of
a copy** (the HA drill, `tests/api/ha-drill.ps1`), at the price of 2 ms. On separate machines the second copy would
also add capacity.

## 6. Stress (NFR-005)

The stress test runs the same users with the **normal** rate limits, up to 200 (2× the target) and 300 virtual users.

| Active virtual users | Requests | Answered 429 | 503 | p95 of all answers |
|---:|---:|---:|---:|---:|
| up to 50 | 2,725 | 31% | 0% | 13 ms |
| up to 100 | 8,166 | 58% | 0% | 6 ms |
| up to 150 | 23,215 | 87% | 0% | 4 ms |
| up to 200 | 96,414 | 92% | 0% | 3 ms |
| up to 250 | 41,830 | 93% | 0% | 3 ms |
| up to 300 | 98,099 | 94% | 0% | 3 ms |

- **When 429s started:** almost at once, within the first 50 users, after each account had used its first 100
  requests. A k6 user pausing 0.25-0.5 s makes about 150 requests per minute, more than a person ever does, and the
  limit is 100 per minute per user, so every k6 user is over it. The accepted rate settles at **about 44 requests/s, close to
  25 accounts × 100 per minute (42/s)**: the limiter lets through what is allowed (plus each account's first burst).
- **Answers stay fast:** p95 of all answers 3 ms; a 429 itself takes 1.7 ms (p95). Allowed requests: reads 3 ms,
  writes 3 ms (p95). **Nothing hung** (0 requests without an answer in 10 s) and **nothing failed**: 0 errors other
  than the expected 429s, 0 503s.
- **Error breakdown:** 200/201/202: 24,669 (9%); 429: 245,810 (91%), mostly catalogue and content reads by the same
  25 accounts, plus 13,284 of the 13,463 sign-up attempts, which hit the 20-per-minute sign-in limit; everything else: 0.
- **What this shows:** above capacity, the gateway protects the services by saying "slow down" in about 2 ms, and
  the services behind it only see the allowed traffic (their CPU stayed below 10%; section 7). **What it doesn't
  show:** where the services themselves would break, since the limiter stops the load first. That would be a
  separate capacity test with raised limits.

## 7. Bottleneck (`docker stats` in the busiest part of each run)

CPU is per container, where 100% = one CPU thread; the machine has 16. Memory against each container's limit.

| Container | Load, normal | Load, HA (each copy) | Stress |
|---|---:|---:|---:|
| api-gateway | **42%** | 23% + 20% | **66%** |
| identity-service | 24% | 26% + 27% | 10% |
| course-service | 16% | 9% + 16% | 3% |
| content-service | 14% | 11% | 4% |
| enrolment-assessment-service | 11% | 39% + 5% | 3% |
| postgres | 22% | 16% | 5% |
| kafka | 54% | 5% | 2% |
| redis | 5% | 4% | 10% |
| edge (nginx) | - | 12% | - |
| k6 (load generator) | 22% | 16% | 37% |
| memory, Java services | 61-65% of 768 MB | 55-64% | 58-64% |

- **No bottleneck was reached.** At 100 users the whole stack, k6 included, used about 2.3 of the 16 CPU threads, and no
  container was near its memory limit. The system was waiting for requests, not the other way round.
- **The component to watch is the gateway.** Every request passes through it (token check, rate limiter in Redis,
  routing), so it is consistently among the busiest, and under stress it does nearly all the work (66% of one
  thread at 300 users). It would be the first to need more copies or CPUs (owner: M1).
- Kafka's 54% in the normal run is one moment (outbox relays and consumers polling); in the HA run it was 5%.
  A single snapshot is a rough guide; the HTML reports show response times over the whole run.
- Memory: the Java services sit at about 60% of their 768 MB limit whether idle or busy.

**Improvements (nothing was needed to meet the targets):**

| Suggestion | Why | Owner |
|---|---|---|
| Keep-alive from the HA edge to the gateways | removes a new connection per request (+ about 2 ms in HA) | M1 Albert |
| Gateway first in line for more replicas / CPU | busiest component, does all the work under stress | M1 Albert |
| Lower the outbox relay delay (or publish right after commit) | the saga's ~1 s is mostly waiting for the 1 s relay poll | M4 Dennis, M2 Tushar |
| Cache the catalogue (gateway or Redis) | 60% of traffic, changes rarely | M2 Tushar |
| A capacity test with raised limits beyond 300 users | find the services' own limit, which stress can't (section 6) | M1 Albert |

## 8. What would change in production

These numbers come from one machine that runs everything at once: the k6 load generator, eight Java services,
Postgres, Kafka and Redis share the same CPUs. In production:

- **Separate machines** (or Kubernetes nodes) for the services, so a busy service doesn't take CPU from the
  gateway or the database, and the load generator runs somewhere else entirely. Network hops between machines
  would add a few milliseconds per request that a single machine doesn't have.
- **Managed Postgres and Kafka** (for example Amazon RDS / Aurora and MSK or Confluent Cloud): their own CPUs and
  disks, replicas and automatic failover. Today they are one container each, a single point of failure (HLD R-07).
- **More replicas where the load is**, scaled on CPU: the gateway first (every request passes through it), then
  the catalogue (60% of the traffic). With replicas on their own CPUs, throughput grows roughly with their number,
  which HA mode on one machine can't show (it adds copies, not CPUs).
- **A real load balancer** in front of the gateways, with keep-alive connections to them.
- **Caching** the catalogue, which changes rarely.
- **Rate limits** stay as they are (100/min per user): in production each user is a different person, and the stress
  test shows the limiter answers in about 2 ms, so it protects the system without slowing anyone down.

## 9. The raw results

| Run | HTML dashboard | k6 summary | Table | docker stats |
|---|---|---|---|---|
| Load, normal | [report.html](reports/load-normal/report.html) | [summary.json](reports/load-normal/summary.json) | [results.md](reports/load-normal/results.md) | [docker-stats.txt](reports/load-normal/docker-stats.txt) |
| Load, HA | [report.html](reports/load-ha/report.html) | [summary.json](reports/load-ha/summary.json) | [results.md](reports/load-ha/results.md) | [docker-stats.txt](reports/load-ha/docker-stats.txt) |
| Stress | [report.html](reports/stress-normal/report.html) | [summary.json](reports/stress-normal/summary.json) | [results.md](reports/stress-normal/results.md) | [docker-stats.txt](reports/stress-normal/docker-stats.txt) |
| perf-smoke | [report.html](reports/smoke-normal/report.html) | [summary.json](reports/smoke-normal/summary.json) | [results.md](reports/smoke-normal/results.md) | [docker-stats.txt](reports/smoke-normal/docker-stats.txt) |

Open a `report.html` in a browser (download it from GitHub first): response times, requests per second and
virtual users over time. The CI perf-smoke (`.github/workflows/perf.yml`, nightly on `dev` and by hand) keeps its
own report as a workflow artifact for 14 days.
