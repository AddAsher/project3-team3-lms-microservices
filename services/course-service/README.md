# course-service

**Owns:** courses, categories (HLD section 3.3). Publishes CoursePublished, CourseArchived.

| | |
|---|---|
| Port | `8082` |
| Database | `course_db`, user `course_user` (Flyway migrations in `src/main/resources/db/migration`) |
| Package root | `com.syskan.lms.course` |
| Swagger UI | http://localhost:8082/swagger-ui.html |

Built from the service template. Read [`docs/SERVICE_TEMPLATE.md`](../../docs/SERVICE_TEMPLATE.md) before adding code.

## Run locally

You need JDK 21 or 25. Run these from `services\course-service`.

**Option A: with a throwaway Postgres in Docker** (no local database needed; Docker Desktop must be running):

```powershell
.\mvnw.cmd spring-boot:test-run
```

**Option B: against your own Postgres** (database `course_db`, user `course_user`):

```powershell
$env:LMS_DB_PASSWORD = "<course_user password>"
.\mvnw.cmd spring-boot:run
```

The config server is optional: if nothing answers on port 8888 the service starts with its local defaults.

| Variable | Default |
|---|---|
| `SERVER_PORT` | `8082` |
| `LMS_DB_URL` | `jdbc:postgresql://localhost:5432/course_db` |
| `LMS_DB_USERNAME` | `course_user` |
| `LMS_DB_PASSWORD` | none (required) |
| `CONFIG_SERVER_URL` | `http://localhost:8888` |
| `JWKS_URI` | `http://localhost:8081/.well-known/jwks.json` |
| `OTLP_TRACING_ENABLED` | `false` |

## Tests and coverage

Docker Desktop must be running (integration tests start a real Postgres with Testcontainers).

```powershell
.\mvnw.cmd verify
```

The build fails if line or branch coverage drops below 95%. Open the report at `target\site\jacoco\index.html`.

## Docker

```powershell
docker build -t lms/course-service:dev .
```

The image runs as a non-root user and has a healthcheck on `/actuator/health/readiness`.

## Endpoints

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/api/v1/course/info` | any valid token | Service name, version and active profiles |
| GET | `/actuator/health/readiness`, `/actuator/health/liveness` | public | Probes (readiness includes the database) |
| GET | `/actuator/prometheus` | public | Metrics (the actuator exposes only health and prometheus, P3-SEC-001) |
| GET | `/swagger-ui.html`, `/v3/api-docs` | public | API docs |

## Kafka integration

Set `KAFKA_BOOTSTRAP_SERVERS` to the broker address (default `localhost:9092`).
Provision `lms.course.events`, `lms.saga.enrolment.commands`, `lms.saga.enrolment.replies`
and their `.DLT` topics with the partition counts in the HLD. The outbox relay retries failed
sends and can deliver an event more than once. Consumers deduplicate by `eventId`.
Course validation uses `enrolmentId` as the Kafka key. Each repeated command `eventId`
returns the stored reply, including its original `eventId`.

The relay checks up to 100 pending events per run under a PostgreSQL advisory lock.
If the batch transaction rolls back, acknowledged events can be sent again with their original IDs.

## Catalogue data

Use `BEGINNER`, `INTERMEDIATE`, or `ADVANCED` for a course's level. The API accepts these
values case-insensitively and returns the canonical spelling. The level migration maps unsupported
legacy values to `BEGINNER`.

The `dev` profile seeds the 12 P2 demo courses with the same UUIDs and trainer owners as
the content-service sample data. Eleven are published. Advanced Spring Boot stays a draft.
Course IDs follow `00000000-0000-4000-8100-0000000000CC`, where `CC` is the position
in P2's `demo-courses.sql`. Existing courses keep their IDs and data.
