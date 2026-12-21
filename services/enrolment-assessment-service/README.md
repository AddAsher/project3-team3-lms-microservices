# enrolment-assessment-service

**Owns:** enrolments, assessments, questions, attempts, outbox, saga state (HLD section 3.3). Runs the enrolment saga.

| | |
|---|---|
| Port | `8084` |
| Database | `enrolment_db`, user `enrolment_user` (Flyway migrations in `src/main/resources/db/migration`) |
| Package root | `com.syskan.lms.enrolment` |
| Swagger UI | http://localhost:8084/swagger-ui.html |

Built from the service template. Read [`docs/SERVICE_TEMPLATE.md`](../../docs/SERVICE_TEMPLATE.md) before adding code.

## Run locally

You need JDK 21 or 25. Run these from `services\enrolment-assessment-service`.

**Option A: with a throwaway Postgres in Docker** (no local database needed; Docker Desktop must be running):

```powershell
.\mvnw.cmd spring-boot:test-run
```

**Option B: against your own Postgres** (database `enrolment_db`, user `enrolment_user`):

```powershell
$env:LMS_DB_PASSWORD = "<enrolment_user password>"
.\mvnw.cmd spring-boot:run
```

The config server is optional: if nothing answers on port 8888 the service starts with its local defaults.

| Variable | Default |
|---|---|
| `SERVER_PORT` | `8084` |
| `LMS_DB_URL` | `jdbc:postgresql://localhost:5432/enrolment_db` |
| `LMS_DB_USERNAME` | `enrolment_user` |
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
docker build -t lms/enrolment-assessment-service:dev .
```

The image runs as a non-root user and has a healthcheck on `/actuator/health/readiness`.

## Endpoints

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/api/v1/enrolment/info` | any valid token | Service name, version and active profiles |
| GET | `/actuator/health/readiness`, `/actuator/health/liveness` | public | Probes (readiness includes the database) |
| GET | `/actuator/prometheus` | public | Metrics (the actuator exposes only health and prometheus, P3-SEC-001) |
| GET | `/swagger-ui.html`, `/v3/api-docs` | public | API docs |
| POST | `/api/v1/courses/{courseId}/enrolments` | learner | Request enrolment; returns `202` while the saga validates the course |
| GET | `/api/v1/enrolments/me` | learner | List the caller's enrolments |
| GET | `/api/v1/courses/{courseId}/enrolments/me` | learner | Read the caller's latest enrolment for a course |
| GET | `/api/v1/enrolments/{id}` | owning learner or admin | Read enrolment and current saga outcome |
| DELETE | `/api/v1/enrolments/{id}` | owning learner | Withdraw from an enrolment |
| POST | `/api/v1/courses/{courseId}/assessments` | course owner or admin | Create a draft assessment |
| GET | `/api/v1/courses/{courseId}/assessments` | trainer, learner, or admin | List assessments; learners with confirmed or completed enrolments see published and archived assessments |
| GET | `/api/v1/assessments/{id}` | trainer, learner, or admin | Read an assessment; learners cannot access drafts |
| GET | `/api/v1/assessments/{id}/questions` | trainer, learner, or admin | Read questions without answer keys; learners see published or archived approved questions |
| GET | `/api/v1/assessments/{id}/review-questions` | course owner or admin | Read question keys and approval metadata for trainer review |
| POST | `/api/v1/assessments/{id}/questions` | course owner or admin | Add a validated question to a draft assessment |
| PATCH | `/api/v1/assessments/{assessmentId}/questions/{questionId}/approve` | course owner or admin | Approve a question for publication |
| PATCH | `/api/v1/assessments/{id}/publish` | course owner or admin | Publish an assessment with approved questions |
| PATCH | `/api/v1/assessments/{id}/archive` | course owner or admin | Archive a published assessment while retaining attempts |
| DELETE | `/api/v1/assessments/{id}` | course owner or admin | Delete a draft and return its bank questions |
| GET | `/api/v1/assessments/{id}/results` | course owner or admin | Read attempts for a trainer-owned assessment |
| POST | `/api/v1/assessments/{id}/attempts` | enrolled learner | Submit answers; attempt limits and enrolment are checked |
| GET | `/api/v1/assessments/{id}/attempts` | enrolled learner | Read the caller's own attempts, including after archive |
| GET/POST | `/api/v1/courses/{courseId}/question-bank` | course owner or admin | List or add course-bank questions |
| POST | `/api/v1/courses/{courseId}/question-bank/batch` | course owner or admin | Add multiple course-bank questions |
| DELETE | `/api/v1/question-bank/{questionId}` | course owner or admin | Delete an unused bank question |
| POST | `/api/v1/assessments/ai-drafts` | course owner or admin | Generate unsaved question-bank suggestions for review and editing |
| POST | `/api/v1/assessments/{id}/questions/ai-draft` | course owner or admin | Generate draft questions from a lesson |

## AI quiz drafting

Configure `CONTENT_SERVICE_URL` and `COURSE_SERVICE_URL` when using Compose service names.
For OpenAI, set `AI_CHAT_PROVIDER=openai` and supply `OPENAI_API_KEY` through your environment.
CI uses a stub model and no provider key.

The trainer UI uses `POST /api/v1/assessments/ai-drafts` to receive unsaved suggestions. The trainer can edit
or remove them, add questions, and save the accepted set through the normal question-bank endpoint before
creating an assessment from the bank.

An administrator or the trainer who owns the course can call
`POST /api/v1/assessments/{id}/questions/ai-draft` on an existing draft assessment with
`lessonId` and `count` (1 to 10). The lesson must belong to that course.
This legacy endpoint stores generated questions with source `AI_DRAFT` and status `DRAFT`; the assessment
owner must approve every generated question through the assessment review workflow before publishing.
Learner question responses omit correct-answer data. A learner must have a confirmed or completed enrolment
before viewing or submitting assessment content; the attempt is associated with that enrolment.
