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
Running it in the stack (logs, checks, common problems, rollback, drills): [`docs/runbook/content-service.md`](../../docs/runbook/content-service.md).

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
| `KAFKA_BOOTSTRAP_SERVERS` | `localhost:9094` (the compose stack's Kafka, from your machine) |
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

Same paths and bodies as the P2 monolith's M3 module (ids are UUIDs). Full contract:
[`contracts/openapi/content-service.yaml`](../../contracts/openapi/content-service.yaml).

| Method and path | Who |
|---|---|
| `GET /api/v1/courses/{courseId}/modules` | any TRAINER or ADMIN, enrolled LEARNER |
| `POST /api/v1/courses/{courseId}/modules` | owning TRAINER, ADMIN |
| `PUT /api/v1/courses/{courseId}/modules/order` | owning TRAINER, ADMIN |
| `PUT /api/v1/modules/{moduleId}`, `DELETE /api/v1/modules/{moduleId}` | owning TRAINER, ADMIN |
| `POST /api/v1/modules/{moduleId}/lessons` | owning TRAINER, ADMIN |
| `PUT /api/v1/modules/{moduleId}/lessons/order` | owning TRAINER, ADMIN |
| `GET /api/v1/lessons/{lessonId}` (new in P3, for AI drafting) | any TRAINER or ADMIN, enrolled LEARNER |
| `PUT /api/v1/lessons/{lessonId}`, `DELETE /api/v1/lessons/{lessonId}` | owning TRAINER, ADMIN |
| `PUT /api/v1/lessons/{lessonId}/progress` | enrolled LEARNER |
| `GET /api/v1/courses/{courseId}/progress` | enrolled LEARNER (own progress) |
| `GET /api/v1/content/my-courses` (new in P3, for the Learn page) | LEARNER: own CONFIRMED and COMPLETED enrolments with progress, most recently changed first |
| `GET /api/v1/content/info` | any valid token (template sample endpoint) |
| `GET /actuator/health/readiness`, `/actuator/health/liveness` | public (readiness includes the database) |
| `GET /actuator/prometheus`, `/swagger-ui.html`, `/v3/api-docs` | public |

Lessons are a VIDEO, ARTICLE, PDF or LINK with an http(s) URL, optional duration and description,
plus optional `bodyText` for AI quiz drafting. Deletes are soft. A course is complete when every
required lesson is completed.

## Events (Kafka)

| Direction | Topic | Events |
|---|---|---|
| Consumes | `lms.course.events` | `CoursePublished`, `CourseArchived` (from course-service) |
| Consumes | `lms.enrolment.events` | `EnrolmentRequested`, `EnrolmentConfirmed`, `EnrolmentRejected`, `EnrolmentCompleted`, `EnrolmentWithdrawn` (from enrolment-assessment-service) |
| Publishes | `lms.content.events` | `LessonCompleted`, `CourseCompleted` (schemas in `contracts/events/lms.content.events/`) |

- **Course copy.** content-service keeps its own copy of each course's status and trainer
  (`course_ref`), filled from `lms.course.events`. Its access rules read only this copy, so it
  never calls course-service while serving a request. Each event is applied once (its id is kept in
  `processed_events`), and an event older than the copy is ignored. Other event types are ignored.
  A malformed event goes to `lms.course.events.DLT`.
- **Enrolment copy.** The same for each learner's enrolment (`course_enrolment`), filled from
  `lms.enrolment.events`. A learner may read a course and record progress only while the
  enrolment is CONFIRMED or COMPLETED. The contract is in `contracts/events/lms.enrolment.events/`:
  key = `learnerId`, payload `{enrolmentId, learnerId, courseId}`, the event type gives the status.
  A malformed event goes to `lms.enrolment.events.DLT`.
- **Outbox.** Completing a lesson writes `LessonCompleted` to the `outbox` table in the same
  transaction, and completing the last required lesson also writes `CourseCompleted`. A relay sends
  unpublished rows to Kafka, oldest first, every second, and marks each one published only after
  Kafka confirms it.
- **Several replicas.** content-service runs as one container, even in HA mode (D-18), but it is safe
  to run more: replicas share the topics' partitions (one consumer group), and the relay takes a
  Postgres advisory lock, so only one replica publishes at a time and no row is sent twice
  (`ContentOutboxTwoRelaysTest`; also checked by hand with two replicas in the HA stack).
- `lms.content.kafka.enabled=false` switches all of this off (the test profile does).

Known gap: course-service has no event for a new draft course, so a trainer can add content only
once the course is published.

## Sample data (P3-ENV-001)

`src/main/resources/db/seed/dev/R__seed_content.sql` loads demo content in the **dev** and **stage**
profiles only (`config-repo/content-service-dev.yml` and `-stage.yml` add `classpath:db/seed/dev` to
Flyway's locations). prod never loads it. It is a Flyway repeatable migration: it runs again when the
file changes, every insert is idempotent, and rows users have changed or deleted are left alone.
`SeedDataIntegrationTest` loads it twice and checks the demo accounts below.

- **Courses:** the 12 P2 demo courses (11 published, *Advanced Spring Boot* still a draft), each with
  3 modules and 6 lessons (4 required). Every lesson has body text for AI quiz drafting.
- **Enrolments and progress:** enrolment-assessment-service seeds the same CONFIRMED and COMPLETED
  rows with the same ids (`db/seed/dev/R__seed_demo_enrolments.sql`), so both services agree on access.

| Account | Course | Enrolment | Progress |
|---|---|---|---|
| learner1 | Java Fundamentals | CONFIRMED | 50% |
| learner1 | React Development | CONFIRMED | 25% |
| learner1 | Database Essentials | COMPLETED | 100%, course complete |
| learner2 | Java Fundamentals, Python for Data Analysis | CONFIRMED | some lessons |
| learner3 | Cloud Foundations, Cybersecurity Basics | CONFIRMED | some lessons |
| learner4 | none (enrol live to try the saga) | none | no access (403) until the saga confirms |

- **Trainers** (course owners): trainer1 Java Fundamentals and the Advanced Spring Boot draft,
  trainer2 React and TypeScript, trainer3 Database Essentials and SQL, trainer4 Python, Responsive
  Web Design and Object-Oriented Python, trainer5 Cloud, Cybersecurity and Machine Learning.

Fixed UUIDs, so other services' seeds can refer to the same rows (users as in `docs/SEED_USERS.md`):

| Rows | UUID | Meaning |
|---|---|---|
| courses | `00000000-0000-4000-8100-0000000000CC` | CC = the course's position in P2's `demo-courses.sql` (01 Java Fundamentals ... 12 Advanced Spring Boot) |
| modules | `00000000-0000-4000-8200-00000000CCMM` | course, module |
| lessons | `00000000-0000-4000-8300-000000CCMMLL` | course, module, lesson |
| progress | `00000000-0000-4000-8400-0000NNCCMMLL` | learner NN, lesson |
| enrolments | `00000000-0000-4000-8500-00000000NNCC` | learner NN, course CC |

course-service's seed (`R__seed_catalogue.sql`) uses the same course ids, so the demo courses are in the
catalogue too. The enrolment ids are a proposal for enrolment-assessment-service's seed, which doesn't
exist yet. A real event for a seeded id replaces the seeded copy (its `synced_at` is old on purpose).
