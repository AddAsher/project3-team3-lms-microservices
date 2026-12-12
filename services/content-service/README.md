# content-service

**Owns:** course modules, lessons, lesson progress and course completion (HLD §3.3, FR-009, FR-010). Publishes LessonCompleted, CourseCompleted. Owner: M3.

| | |
|---|---|
| Port | `8083` |
| Database | `content_db`, user `content_user` (Flyway migrations in `src/main/resources/db/migration`) |
| Package root | `com.syskan.lms.content` |
| Swagger UI | http://localhost:8083/swagger-ui.html |
| API contract | [`contracts/openapi/content-service.yaml`](../../contracts/openapi/content-service.yaml) |

Built from the service template. Read [`docs/SERVICE_TEMPLATE.md`](../../docs/SERVICE_TEMPLATE.md) before adding code.

## Run locally

You need JDK 21 or 25. Run these from `services\content-service`.

**Option A: with a throwaway Postgres in Docker** (no local database needed; Docker Desktop must be running):

```powershell
.\mvnw.cmd spring-boot:test-run
```

**Option B: against your own Postgres** (database `content_db`, user `content_user`):

```powershell
$env:LMS_DB_PASSWORD = "<content_user password>"
.\mvnw.cmd spring-boot:run
```

The config server is optional: if nothing answers on port 8888 the service starts with its local defaults.

| Variable | Default |
|---|---|
| `SERVER_PORT` | `8083` |
| `LMS_DB_URL` | `jdbc:postgresql://localhost:5432/content_db` |
| `LMS_DB_USERNAME` | `content_user` |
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
docker build -t lms/content-service:dev .
```

The image runs as a non-root user and has a healthcheck on `/actuator/health/readiness`.

## Endpoints (P3-CN-001)

| Method and path | Who |
|---|---|
| `GET /api/v1/courses/{courseId}/content` | owning TRAINER, ADMIN, enrolled LEARNER |
| `POST /api/v1/courses/{courseId}/modules` | owning TRAINER, ADMIN |
| `PATCH /api/v1/modules/{moduleId}/order` | owning TRAINER, ADMIN |
| `POST /api/v1/modules/{moduleId}/lessons` | owning TRAINER, ADMIN |
| `GET /api/v1/lessons/{lessonId}` | owning TRAINER, ADMIN, enrolled LEARNER |
| `PATCH /api/v1/lessons/{lessonId}/order` | owning TRAINER, ADMIN |
| `PUT /api/v1/lessons/{lessonId}/progress` | enrolled LEARNER |
| `GET /api/v1/courses/{courseId}/progress` | enrolled LEARNER (own progress) |
| `GET /api/v1/content/info` | any valid token (template sample endpoint) |
| `GET /actuator/health/readiness`, `/actuator/health/liveness` | public (readiness includes the database) |
| `GET /actuator/info`, `/actuator/prometheus`, `/swagger-ui.html`, `/v3/api-docs` | public |

A course is complete when every required lesson is completed. Completing a lesson writes
`LessonCompleted` to the `outbox` table, and completing the last required lesson also writes
`CourseCompleted` (schemas in `contracts/events/lms.content.events/`).

Not built yet: the outbox relay that publishes to Kafka, and the Kafka consumers that fill
`course_ref` and `course_enrolment`. Until those exist, insert rows into both tables by hand to try the API.
