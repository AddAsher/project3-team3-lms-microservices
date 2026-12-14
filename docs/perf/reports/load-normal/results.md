# k6 load test, normal mode (2026-12-13 19:35)

Rate limits: 100000/min per user, 100000/min per IP on /auth/**. k6 exit code: 0 (all thresholds passed).

| NFR | Target | Measured | Result |
|---|---|---|---|
| NFR-003 reads | p95 <= 500 ms | 4 ms | PASS |
| NFR-003 writes | p95 <= 800 ms | 6 ms | PASS |
| NFR-004 throughput (whole run, k6 threshold) | >= 200 req/s | 258.7 req/s | PASS |
| NFR-004 throughput (5-min hold at 100 VUs) | >= 200 req/s | 294.0 req/s | PASS |
| NFR-004 errors | < 1 % | 0.00 % | PASS |
| NFR-011 saga | p95 <= 5 s | 1,631 ms (p50 1,021 ms) | PASS |

Requests: 101,285 in total, 258.7/s over the whole run. 429: 0. 503: 0. Timeouts: 0.

| Endpoint | Requests | p50 | p95 | p99 | max |
|---|---:|---:|---:|---:|---:|
| GET /courses/{id} | 24,091 | 2 ms | 3 ms | 5 ms | 27 ms |
| GET /courses | 23,959 | 3 ms | 4 ms | 5 ms | 23 ms |
| GET /enrolments/{id} | 20,256 | 3 ms | 4 ms | 6 ms | 166 ms |
| GET /users/me | 8,017 | 3 ms | 5 ms | 6 ms | 10 ms |
| GET /courses/{id}/progress | 5,336 | 4 ms | 5 ms | 7 ms | 19 ms |
| GET /courses/{id}/modules | 5,323 | 4 ms | 5 ms | 6 ms | 9 ms |
| GET /lessons/{id} | 5,273 | 3 ms | 4 ms | 6 ms | 12 ms |
| POST /courses/{id}/enrolments | 4,117 | 4 ms | 7 ms | 10 ms | 140 ms |
| PUT /lessons/{id}/progress | 4,052 | 5 ms | 6 ms | 8 ms | 13 ms |
| POST /auth/login | 443 | 50 ms | 54 ms | 59 ms | 87 ms |

| Status | Requests | Share |
|---:|---:|---:|
| 200 | 96,750 | 95.52 % |
| 201 | 418 | 0.41 % |
| 202 | 4,117 | 4.06 % |

Sagas: CONFIRMED 4117. Client-side saga time p50 1,021 ms, p95 1,631 ms; server-side (decidedAt - requestedAt) p50 879 ms, p95 1,431 ms.

```
docker stats --no-stream, 210 s after k6 started (2026-12-13 19:32:10)

NAME                                   CPU %     MEM USAGE / LIMIT     MEM %
lms-k6-load                            21.96%    111.4MiB / 23.05GiB   0.47%
lms-enrolment-assessment-service-1     11.05%    494.6MiB / 768MiB     64.40%
lms-identity-service-1                 23.70%    492.6MiB / 768MiB     64.14%
lms-api-gateway-1                      42.22%    474.1MiB / 768MiB     61.73%
lms-review-service-1                   3.28%     312.8MiB / 768MiB     40.73%
lms-content-service-1                  14.21%    487MiB / 768MiB       63.41%
lms-course-service-1                   15.50%    498.2MiB / 768MiB     64.87%
lms-notification-reporting-service-1   0.07%     333.3MiB / 768MiB     43.40%
lms-postgres-1                         21.88%    195.4MiB / 512MiB     38.17%
lms-redis-1                            4.88%     12.18MiB / 256MiB     4.76%
lms-kafka-1                            53.79%    410.6MiB / 1GiB       40.10%
lms-config-server-1                    0.07%     260.9MiB / 768MiB     33.98%
```
