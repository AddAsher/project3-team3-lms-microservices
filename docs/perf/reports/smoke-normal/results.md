# k6 smoke test, normal mode (2026-12-13 19:28)

Rate limits: 100000/min per user, 100000/min per IP on /auth/**. k6 exit code: 0 (all thresholds passed).

| NFR | Target | Measured | Result |
|---|---|---|---|
| NFR-003 reads (50 VUs, 60 s) | p95 <= 500 ms | 5 ms | PASS |
| errors | < 1 % | 0.00 % | PASS |

Requests: 7,987 in total, 129.3/s over the whole run. 429: 0. 503: 0. Timeouts: 0.

| Endpoint | Requests | p50 | p95 | p99 | max |
|---|---:|---:|---:|---:|---:|
| GET /courses/{id} | 2,718 | 3 ms | 4 ms | 6 ms | 20 ms |
| GET /courses | 2,626 | 3 ms | 4 ms | 6 ms | 21 ms |
| GET /users/me | 900 | 4 ms | 6 ms | 8 ms | 23 ms |
| GET /courses/{id}/progress | 587 | 5 ms | 6 ms | 8 ms | 22 ms |
| GET /courses/{id}/modules | 570 | 4 ms | 6 ms | 7 ms | 19 ms |
| GET /lessons/{id} | 561 | 4 ms | 5 ms | 6 ms | 21 ms |
| POST /auth/login | 25 | 52 ms | 55 ms | 55 ms | 55 ms |

| Status | Requests | Share |
|---:|---:|---:|
| 200 | 7,987 | 100.00 % |

```
docker stats --no-stream, 40 s after k6 started (2026-12-13 19:28:13)

NAME                                   CPU %     MEM USAGE / LIMIT     MEM %
lms-k6-smoke                           10.48%    54.57MiB / 23.05GiB   0.23%
lms-enrolment-assessment-service-1     0.30%     460.8MiB / 768MiB     60.00%
lms-identity-service-1                 11.82%    457.2MiB / 768MiB     59.53%
lms-api-gateway-1                      21.56%    448.3MiB / 768MiB     58.37%
lms-review-service-1                   0.17%     311.4MiB / 768MiB     40.54%
lms-content-service-1                  8.09%     467MiB / 768MiB       60.81%
lms-course-service-1                   11.87%    489MiB / 768MiB       63.67%
lms-notification-reporting-service-1   0.07%     332.5MiB / 768MiB     43.29%
lms-postgres-1                         5.76%     178.2MiB / 512MiB     34.81%
lms-redis-1                            4.43%     12.87MiB / 256MiB     5.03%
lms-kafka-1                            1.34%     384.6MiB / 1GiB       37.56%
lms-config-server-1                    0.07%     260.4MiB / 768MiB     33.91%
```
