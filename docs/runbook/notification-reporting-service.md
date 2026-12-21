# Runbook: notification-reporting-service

Part of the team runbook (P3-DOC-001). Owner: M6 (Mike). What the service does and its API are in
[`services/notification-reporting-service/README.md`](../../services/notification-reporting-service/README.md);
this page is about running it.

Mac and Linux use `make`; Windows uses `.\scripts\lms.ps1` with the same words. The `docker exec`
commands work in both shells.

## At a glance

| | |
|---|---|
| Container | `lms-notification-reporting-service-1` (one copy, also in HA mode) |
| Port | `8086` on your machine; through the gateway, `http://localhost:8080/api/v1/...` |
| Health | `http://localhost:8086/actuator/health/readiness` (no token needed) |
| Metrics | `http://localhost:8086/actuator/prometheus` (no token needed) |
| Database | `notification_db`, user `notification_user`, in `lms-postgres-1` |
| Needs | Postgres, config-server, and identity-service's keys (to check tokens). Compose also waits for Kafka, but the service does not consume it yet (see "Notification event flow") |

The service owns in-app notifications (FR-018) and the admin dashboard summary (FR-019). It has
its own database and never reads another service's tables.

## Start, stop, restart

| What | Mac / Linux | Windows |
|---|---|---|
| Start the whole stack | `make up ENV=dev` | `.\scripts\lms.ps1 up` |
| Status of every container | `make ps` | `.\scripts\lms.ps1 ps` |
| Restart this service only | `make restart NAME=notification-reporting-service` | `.\scripts\lms.ps1 restart notification-reporting-service` |
| Build and start new code | `make rebuild NAME=notification-reporting-service` | `.\scripts\lms.ps1 rebuild notification-reporting-service` |
| Stop everything (data kept) | `make down` | `.\scripts\lms.ps1 down` |

Is it healthy?

```bash
curl -s http://localhost:8086/actuator/health/readiness
```

`{"status":"UP"}` means it is ready (readiness includes the database). The container checks this
itself; `make ps` shows the result. The web app is at http://localhost:5173 and the gateway at
http://localhost:8080.

## Logs

```bash
make logs NAME=notification-reporting-service
```

On Windows: `.\scripts\lms.ps1 logs notification-reporting-service`. Without the tool:
`docker logs -f --tail 200 lms-notification-reporting-service-1`. Every log line carries
`[traceId,spanId,requestId]`, so one request can be followed across services by its traceId.

## API endpoints

Through the gateway (http://localhost:8080), or directly on port 8086. All of them need a login
token; Swagger UI is at http://localhost:8080/swagger-ui.html (choose
notification-reporting-service, Authorize with the access token from a demo login,
[SEED_USERS.md](../SEED_USERS.md)).

| Method | Path | Who | What |
|---|---|---|---|
| GET | `/api/v1/notifications` | any signed-in user | Your notifications, newest first |
| PATCH | `/api/v1/notifications/{id}/read` | the recipient | Mark one read (safe to repeat) |
| GET | `/api/v1/admin/reports/summary` | ADMIN | Dashboard summary metrics |
| GET | `/api/v1/notification/info` | any signed-in user | Service name, version, instance, profiles |
| GET | `/actuator/health/readiness`, `/actuator/health/liveness` | public | Probes |
| GET | `/actuator/prometheus` | public | Prometheus metrics |
| GET | `/v3/api-docs`, `/swagger-ui.html` | public | OpenAPI document and Swagger UI |

Notes:

- The recipient is always the token's subject. The frontend still sends a `recipientId` query
  parameter; the service accepts and ignores it, so nobody can read another user's notifications.
- Marking another user's notification read returns 404, the same as an unknown id.
- In the summary, enrolments, completed courses, active learners and the completion rate are
  counted from the notifications in `notification_db`. `totalCourses` and `totalLearningContent`
  are `null` (the page shows "Unavailable") until course-service and content-service provide
  those metrics.
- The published contract is `contracts/openapi/notification-reporting-service.yaml`, exported
  from `/v3/api-docs.yaml`. After changing an endpoint, re-export it and run `npm run gen:api`
  in `frontend/`.

## Notification event flow

Intended flow (HLD Flow C): enrolment-assessment, course and review services publish events
(`EnrolmentConfirmed`, `EnrolmentRejected`, `AssessmentGraded`, `CourseArchived`,
`ReviewCreated`) to Kafka topics that already exist (`lms.enrolment.events`,
`lms.course.events`, `lms.assessment.events`, `lms.review.events`), and this service consumes
them and stores one notification per event.

**Not implemented yet:** there is no Kafka consumer in this service, so no new notifications are
created from events today. For the demo, dev and stage load seed notifications
(`db/seed/dev/R__seed_notifications.sql`, wired by
`config-repo/notification-reporting-service-dev.yml` and `-stage.yml`): signing in as
learner1@lms.test shows three notifications, two of them unread. Prod never loads the seed.
Adding the consumer (with a `processed_events` table for idempotency) is the next step; it needs
no new infrastructure, only the `spring-kafka` dependency and a listener.

## Reporting

Sign in as an admin (admin1@lms.test) and open the Reports page, or call
`GET /api/v1/admin/reports/summary` with an admin token. With the seed data it returns 5
enrolments, 2 completed courses, 5 active learners and a 40.0% completion rate, with course and
content totals `null`. A learner or trainer token gets 403; the gateway also restricts
`/api/v1/admin/**` to ADMIN.

## Observability (simple demo version)

- **Health:** `curl -s http://localhost:8086/actuator/health/readiness` → `{"status":"UP"}`.
- **Prometheus metrics:** `curl -s http://localhost:8086/actuator/prometheus | head` shows JVM
  and HTTP metrics (`jvm_memory_used_bytes`, `http_server_requests_seconds`, ...). Only health
  and prometheus are exposed (P3-SEC-001); `/actuator/info` and friends are 404 on purpose.
- **Gateway metrics:** the gateway exposes the same two endpoints on its management port 8090,
  which is not published to the host. From inside the network:
  `docker exec lms-api-gateway-1 wget -qO- http://localhost:8090/actuator/prometheus | head`
  (if `wget` is missing in the image, use `docker exec lms-notification-reporting-service-1
  curl -s http://api-gateway:8090/actuator/prometheus | head`).
- **Tracing:** traceId/spanId are in every log line and the gateway sends `traceparent`
  downstream, so a request can be followed across services in the logs. There is no tracing
  backend yet: OTLP export is off (`OTLP_TRACING_ENABLED=false`) and `infra/observability/` is
  empty, so there is no Jaeger/Grafana to open. Turning export on also needs the OpenTelemetry
  exporter dependency; that is future work, not a demo blocker.

## Checks in the database

```bash
docker exec lms-postgres-1 psql -U notification_user -d notification_db -c "select type, message, read_at from notifications order by created_at desc limit 10"
docker exec lms-postgres-1 psql -U notification_user -d notification_db -Atc "select count(*) from notifications where read_at is null"
```

## Common problems

| Symptom | Check and fix |
|---|---|
| Notifications page is empty | Sign in as learner1@lms.test (the seed is addressed to the demo users). A newly registered user legitimately has none. Also check the top bar does not say "Mock: notification" — if it does, the web image was built with `VITE_MOCK_NOTIFICATION=true`; rebuild web (`make rebuild NAME=web`). |
| 401 on every call | Token expired (15 minutes) or identity-service is down. Sign in again; check `lms-identity-service-1` health. |
| 403 on the Reports page | Reports are ADMIN only. Sign in as admin1@lms.test, not a learner. |
| 404 marking a notification read | The id belongs to another user or does not exist. Refresh the list and use an id from it. |
| Gateway answers 503 for notification URLs | This service is down or restarting. Check `make ps` and the logs; it restarts by itself after a crash. |
| Service will not start, Flyway error in logs | A migration failed or was edited after being applied. Never edit an applied migration; add a new `V3__...` instead. For a clean demo database, reset the stack (below). |
| Summary shows "Unavailable" for courses/content | Expected today: those totals belong to M2/M3 and are `null` until they provide metrics. The other four numbers are real. |
| No new notification after enrolment/grading | Expected today: the Kafka consumer is not implemented yet (see "Notification event flow"). The seed notifications are the demo data. |

## Demo data

The seed notifications load by themselves in dev and stage and are idempotent: marking one read
stays read after a restart. To get back to clean demo data after a demo, reset the whole stack.
This deletes **every** service's data, not only this one's:

```bash
make reset
make up ENV=dev
```

On Windows: `.\scripts\lms.ps1 reset`, then `.\scripts\lms.ps1 up`.

## Tests

Backend (Docker must be running; integration tests use Testcontainers Postgres):

```bash
cd services/notification-reporting-service && ./mvnw verify
```

On Windows: `.\mvnw.cmd verify`. The build fails if line or branch coverage drops below 95%.
Frontend, from `frontend/`: `npm test`, `npm run build`, `npm run check:api`.
