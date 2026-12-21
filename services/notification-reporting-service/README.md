# notification-reporting-service

**Owns:** notifications and the admin dashboard summary (HLD section 3.3, FR-018/FR-019). Consumes the
enrolment, assessment, course, review and identity events and turns them into notifications; the
[runbook](../../docs/runbook/notification-reporting-service.md) lists which event notifies whom.

| | |
|---|---|
| Port | `8086` |
| Database | `notification_db`, user `notification_user` (Flyway migrations in `src/main/resources/db/migration`) |
| Package root | `com.syskan.lms.notification` |
| Swagger UI | http://localhost:8086/swagger-ui.html |

Built from the service template. Read [`docs/SERVICE_TEMPLATE.md`](../../docs/SERVICE_TEMPLATE.md) before adding code.

## Run locally

You need JDK 21 or 25. Run these from `services\notification-reporting-service`.

**Option A: with a throwaway Postgres in Docker** (no local database needed; Docker Desktop must be running):

```powershell
.\mvnw.cmd spring-boot:test-run
```

**Option B: against your own Postgres** (database `notification_db`, user `notification_user`):

```powershell
$env:LMS_DB_PASSWORD = "<notification_user password>"
.\mvnw.cmd spring-boot:run
```

The config server is optional: if nothing answers on port 8888 the service starts with its local defaults.

| Variable | Default |
|---|---|
| `SERVER_PORT` | `8086` |
| `LMS_DB_URL` | `jdbc:postgresql://localhost:5432/notification_db` |
| `LMS_DB_USERNAME` | `notification_user` |
| `LMS_DB_PASSWORD` | none (required) |
| `CONFIG_SERVER_URL` | `http://localhost:8888` |
| `JWKS_URI` | `http://localhost:8081/.well-known/jwks.json` |
| `KAFKA_BOOTSTRAP_SERVERS` | `localhost:9094` |
| `OTLP_TRACING_ENABLED` | `false` |

## Tests and coverage

Docker Desktop must be running (integration tests start a real Postgres and Kafka with Testcontainers).

```powershell
.\mvnw.cmd verify
```

The build fails if line or branch coverage drops below 95%. Open the report at `target\site\jacoco\index.html`.

## Docker

```powershell
docker build -t lms/notification-reporting-service:dev .
```

The image runs as a non-root user and has a healthcheck on `/actuator/health/readiness`.

## Endpoints

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/api/v1/notifications` | any valid token | The caller's notifications, newest first |
| PATCH | `/api/v1/notifications/{id}/read` | the recipient | Mark one notification read |
| GET | `/api/v1/admin/reports/summary` | ADMIN | Dashboard summary metrics (course/content totals are null for now) |
| GET | `/api/v1/notification/info` | any valid token | Service name, version and active profiles |
| GET | `/actuator/health/readiness`, `/actuator/health/liveness` | public | Probes (readiness includes the database) |
| GET | `/actuator/prometheus` | public | Metrics (the actuator exposes only health and prometheus, P3-SEC-001) |
| GET | `/swagger-ui.html`, `/v3/api-docs` | public | API docs |
