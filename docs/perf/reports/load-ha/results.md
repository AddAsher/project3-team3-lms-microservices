# k6 load test, ha mode (2026-12-13 19:42)

Rate limits: 100000/min per user, 100000/min per IP on /auth/**. k6 exit code: 0 (all thresholds passed).

| NFR | Target | Measured | Result |
|---|---|---|---|
| NFR-003 reads | p95 <= 500 ms | 6 ms | PASS |
| NFR-003 writes | p95 <= 800 ms | 8 ms | PASS |
| NFR-004 throughput (whole run, k6 threshold) | >= 200 req/s | 254.4 req/s | PASS |
| NFR-004 throughput (5-min hold at 100 VUs) | >= 200 req/s | 289.7 req/s | PASS |
| NFR-004 errors | < 1 % | 0.00 % | PASS |
| NFR-011 saga | p95 <= 5 s | 1,433 ms (p50 823 ms) | PASS |

Requests: 99,881 in total, 254.4/s over the whole run. 429: 0. 503: 0. Timeouts: 0.

| Endpoint | Requests | p50 | p95 | p99 | max |
|---|---:|---:|---:|---:|---:|
| GET /courses | 24,405 | 3 ms | 6 ms | 10 ms | 236 ms |
| GET /courses/{id} | 24,023 | 3 ms | 5 ms | 8 ms | 103 ms |
| GET /enrolments/{id} | 17,879 | 3 ms | 5 ms | 8 ms | 152 ms |
| GET /users/me | 8,146 | 4 ms | 8 ms | 12 ms | 130 ms |
| GET /courses/{id}/progress | 5,566 | 4 ms | 7 ms | 12 ms | 147 ms |
| GET /lessons/{id} | 5,416 | 4 ms | 6 ms | 10 ms | 67 ms |
| GET /courses/{id}/modules | 5,397 | 4 ms | 6 ms | 10 ms | 105 ms |
| POST /courses/{id}/enrolments | 4,146 | 5 ms | 8 ms | 16 ms | 151 ms |
| PUT /lessons/{id}/progress | 4,026 | 5 ms | 8 ms | 14 ms | 206 ms |
| POST /auth/login | 451 | 52 ms | 66 ms | 76 ms | 439 ms |

| Status | Requests | Share |
|---:|---:|---:|
| 200 | 95,309 | 95.42 % |
| 201 | 426 | 0.43 % |
| 202 | 4,146 | 4.15 % |

Sagas: CONFIRMED 4146. Client-side saga time p50 823 ms, p95 1,433 ms; server-side (decidedAt - requestedAt) p50 758 ms, p95 1,221 ms.

```
docker stats --no-stream, 210 s after k6 started (2026-12-13 19:39:44)

NAME                                   CPU %     MEM USAGE / LIMIT     MEM %
lms-k6-load                            16.40%    112.1MiB / 23.05GiB   0.48%
lms-edge-1                             11.52%    22.44MiB / 64MiB      35.06%
lms-notification-reporting-service-1   0.12%     318.1MiB / 768MiB     41.42%
lms-api-gateway-1                      23.03%    422.7MiB / 768MiB     55.04%
lms-identity-service-2                 26.87%    437.6MiB / 768MiB     56.98%
lms-content-service-1                  10.77%    475.1MiB / 768MiB     61.86%
lms-enrolment-assessment-service-2     4.71%     494.3MiB / 768MiB     64.37%
lms-course-service-2                   16.38%    444MiB / 768MiB       57.82%
lms-identity-service-1                 26.09%    422.9MiB / 768MiB     55.06%
lms-api-gateway-2                      20.15%    423.3MiB / 768MiB     55.11%
lms-enrolment-assessment-service-1     38.71%    490.4MiB / 768MiB     63.85%
lms-course-service-1                   8.55%     463.7MiB / 768MiB     60.38%
lms-review-service-1                   0.06%     310.8MiB / 768MiB     40.47%
lms-postgres-1                         15.81%    250.6MiB / 512MiB     48.95%
lms-redis-1                            4.45%     6.23MiB / 256MiB      2.43%
lms-config-server-1                    0.07%     226.5MiB / 768MiB     29.49%
lms-kafka-1                            4.87%     386.6MiB / 1GiB       37.75%
```
