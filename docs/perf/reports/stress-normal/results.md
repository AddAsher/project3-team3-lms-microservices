# k6 stress test, normal mode (2026-12-13 19:52)

Rate limits: 100/min per user, 20/min per IP on /auth/**. k6 exit code: 0 (all thresholds passed).

| NFR | Target | Measured | Result |
|---|---|---|---|
| NFR-005 answer time, 429/503 included | p95 < 1 s | 3 ms | PASS |
| NFR-005 no hangs | 0 timeouts (10 s) | 0 | PASS |
| 429 share (rate limited) | expected | 90.88 % | info |
| 503 share | expected | 0.00 % | info |
| failed (not 2xx/3xx/429) | info | 0.00 % | info |

Requests: 270,479 in total, 487.2/s over the whole run. 429: 245,810. 503: 0. Timeouts: 0.

| Endpoint | Requests | p50 | p95 | p99 | max |
|---|---:|---:|---:|---:|---:|
| GET /courses | 81,251 | 1 ms | 3 ms | 6 ms | 178 ms |
| GET /courses/{id} | 80,825 | 1 ms | 3 ms | 6 ms | 130 ms |
| GET /users/me | 26,675 | 1 ms | 5 ms | 8 ms | 122 ms |
| GET /lessons/{id} | 18,149 | 1 ms | 3 ms | 7 ms | 171 ms |
| GET /courses/{id}/progress | 18,049 | 1 ms | 3 ms | 7 ms | 115 ms |
| GET /courses/{id}/modules | 17,996 | 1 ms | 3 ms | 6 ms | 104 ms |
| PUT /lessons/{id}/progress | 13,818 | 1 ms | 3 ms | 8 ms | 139 ms |
| POST /auth/register | 13,463 | 1 ms | 1 ms | 50 ms | 157 ms |
| POST /auth/login | 209 | 1 ms | 65 ms | 74 ms | 446 ms |
| GET /enrolments/{id} | 33 | 8 ms | 14 ms | 16 ms | 17 ms |

| Status | Requests | Share |
|---:|---:|---:|
| 200 | 24,479 | 9.05 % |
| 201 | 179 | 0.07 % |
| 202 | 11 | 0.00 % |
| 429 | 245,810 | 90.88 % |

Sagas: CONFIRMED 11. Client-side saga time p50 641 ms, p95 1,137 ms; server-side (decidedAt - requestedAt) p50 493 ms, p95 959 ms.

| Active VUs (up to) | Requests | 429 share | 503 share | p95 |
|---:|---:|---:|---:|---:|
| 50 | 2,725 | 31.12 % | 0.00 % | 13 ms |
| 100 | 8,166 | 57.53 % | 0.00 % | 6 ms |
| 150 | 23,215 | 87.27 % | 0.00 % | 4 ms |
| 200 | 96,414 | 91.72 % | 0.00 % | 3 ms |
| 250 | 41,830 | 92.97 % | 0.00 % | 3 ms |
| 300 | 98,099 | 94.48 % | 0.00 % | 3 ms |

```
docker stats --no-stream, 460 s after k6 started (2026-12-13 19:51:14)

NAME                                   CPU %     MEM USAGE / LIMIT     MEM %
lms-k6-stress                          37.19%    337.2MiB / 23.05GiB   1.43%
lms-notification-reporting-service-1   0.06%     313.1MiB / 768MiB     40.76%
lms-course-service-1                   2.81%     456.4MiB / 768MiB     59.43%
lms-content-service-1                  3.96%     480.4MiB / 768MiB     62.55%
lms-identity-service-1                 9.64%     445.7MiB / 768MiB     58.03%
lms-enrolment-assessment-service-1     3.25%     459.8MiB / 768MiB     59.87%
lms-api-gateway-1                      65.60%    490.5MiB / 768MiB     63.87%
lms-review-service-1                   0.05%     300.1MiB / 768MiB     39.08%
lms-redis-1                            9.64%     6.461MiB / 256MiB     2.52%
lms-postgres-1                         4.55%     188.8MiB / 512MiB     36.87%
lms-kafka-1                            2.42%     375.9MiB / 1GiB       36.71%
lms-config-server-1                    0.06%     215.1MiB / 768MiB     28.01%
```
