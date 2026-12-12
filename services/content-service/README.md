# content-service

Owns course modules, lessons, lesson progress and course completion (HLD §3.3, FR-009, FR-010).
Owner: M3. Port **8083**, database `content_db` (user `content_user`).
API contract: [`contracts/openapi/content-service.yaml`](../../contracts/openapi/content-service.yaml).

## Build and test

Needs Java 21+ and Docker running (tests start a real Postgres with Testcontainers).

```bash
./mvnw verify
```

`verify` fails below 95% line or branch coverage (ASSUMPTIONS D-11). Report: `target/site/jacoco/index.html`.

## Run locally

```bash
DB_PASSWORD=... ./mvnw spring-boot:run
```

| Variable | Default |
|---|---|
| `SERVER_PORT` | `8083` |
| `DB_URL` | `jdbc:postgresql://localhost:5432/content_db` |
| `DB_USERNAME` | `content_user` |
| `DB_PASSWORD` | none, required |
| `JWKS_URI` | `http://localhost:8081/.well-known/jwks.json` |
| `CONFIG_SERVER_URL` | `http://localhost:8888` (optional) |
| `TRACING_EXPORT_ENABLED` | `false` |

Public: `/actuator/health/**`, `/actuator/info`, `/actuator/prometheus`, `/v3/api-docs`, `/swagger-ui.html`.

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

A course is complete when every required lesson is completed. Completing a lesson writes
`LessonCompleted` to the `outbox` table, and completing the last required lesson also writes
`CourseCompleted` (schemas in `contracts/events/lms.content.events/`).

Not built yet: the outbox relay that publishes to Kafka, and the Kafka consumers that fill
`course_ref` and `course_enrolment`. Until those exist, insert rows into both tables by hand to try the API.

## Docker

```bash
docker build -t lms/content-service:dev services/content-service
```
