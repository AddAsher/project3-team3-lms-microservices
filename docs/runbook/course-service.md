# Runbook: course-service

Part of the team runbook (P3-DOC-001). Owner: M2. The service owns the course catalogue, categories, and course lifecycle. It answers course validation commands from enrolment-assessment-service.

## At a glance

| Item | Value |
|---|---|
| Container | `lms-course-service-1` in the standard dev stack |
| Direct port | `8082` |
| Gateway and Swagger | `http://localhost:8080/swagger-ui.html`, select course-service |
| Readiness | `http://localhost:8082/actuator/health/readiness` in standard dev |
| Database | PostgreSQL `course_db`, user `course_user`, managed by Flyway |
| Dependencies | PostgreSQL, Kafka and topic initialization, config-server, identity JWKS |

## Start and check

Run from the repository root with Docker Desktop running.

| Operation | Windows | Mac or Linux |
|---|---|---|
| Start dev stack | `./scripts/lms.ps1 up` | `make up ENV=dev` |
| Check containers | `./scripts/lms.ps1 ps` | `make ps` |
| Read course logs | `./scripts/lms.ps1 logs course-service` | `make logs NAME=course-service` |
| Restart the existing image | `./scripts/lms.ps1 restart course-service` | `make restart NAME=course-service` |
| Rebuild after code changes | `./scripts/lms.ps1 rebuild course-service` | `make rebuild NAME=course-service` |
| Stop the stack and keep data | `./scripts/lms.ps1 down` | `make down` |

In PowerShell, run `Invoke-RestMethod http://localhost:8082/actuator/health/readiness`. Expect status `UP`. Run `./tests/api/smoke.ps1` for the stack smoke test.

For the presentation, open `http://localhost:5173/`. Log in with the dev learner and browse the catalogue, filter by level, and open a published course. Log in as a dev trainer, open course management, then create, edit, publish, and archive a disposable course. Check that published courses appear in the learner catalogue and archived courses disappear. Demo accounts are in [SEED_USERS.md](../SEED_USERS.md). The dev catalogue starts with 11 published courses and one draft on a fresh database. Their fixed UUIDs match the content-service demo data.

## API and authorization

All paths below are under `/api/v1`. Use a bearer token from `POST /api/v1/auth/login`.

| Method and path | Behavior |
|---|---|
| `GET /courses` | Browse published courses with title search, category and level filters, sorting and pagination |
| `GET /courses/{id}` | View a course subject to visibility and ownership |
| `GET /courses/manage` | Trainer lists their own courses. Admin can manage all courses. |
| `POST /courses`, `PUT /courses/{id}` | Create or update a course as a trainer or admin, subject to ownership |
| `PATCH /courses/{id}/publish`, `PATCH /courses/{id}/archive` | Change lifecycle state as an owning trainer or admin |
| `GET /course/info` | Check service metadata with an authorized token |

The [OpenAPI contract](../../contracts/openapi/course-service.yaml) defines request fields and responses. Course levels are `BEGINNER`, `INTERMEDIATE`, and `ADVANCED`.

## Kafka events

| Topic | Direction and message |
|---|---|
| `lms.course.events` | Publishes `CoursePublished` and `CourseArchived` (both with the course title, used in notifications) through the transactional outbox |
| `lms.saga.enrolment.commands` | Consumes `ValidateCourse` |
| `lms.saga.enrolment.replies` | Sends `CourseValidated` or `CourseRejected`, keyed by `enrolmentId` |
| `lms.saga.enrolment.commands.DLT` | Records malformed validation commands |

The relay checks up to 100 pending events per run under a PostgreSQL advisory lock. An acknowledged event may be sent again after a rollback. Consumers deduplicate by `eventId`. A repeated validation command returns the stored reply with its original event ID.

## Common failures

| Symptom | What to check |
|---|---|
| Compose waits on `kafka-init` | Run `docker logs --tail 100 lms-kafka-init-1`. Check broker health and topic initialization before troubleshooting course-service startup. |
| PostgreSQL cannot bind host port 5432 | Set `POSTGRES_HOST_PORT=5433` in the local `.env.dev` and rerun startup. Service containers still use `postgres:5432`. |
| Course readiness is down or Flyway fails | Check the course logs and PostgreSQL health. Confirm the database URL, user, and credentials. Review the first Flyway error before retrying. |
| Gateway returns 401 or 403 | Sign in again, verify the role and course ownership, and check `X-Rejected-By: api-gateway` to identify a gateway rejection. |
| Course save returns 400 or 409 | Check the Swagger schema and supported levels for 400. For `CONCURRENT_MODIFICATION`, reload the course and reapply your edit. |
| Catalogue is empty | Check the dev profile, seed migration, and current filters. The learner catalogue only shows published records. |
| Publication succeeds but downstream data is stale | Check relay and consumer logs. Count pending rows in `outbox` using `SELECT count(*) FROM outbox WHERE published_at IS NULL` on `course_db`. Verify topics and consumer lag before retrying. |

For service verification, run `mvn clean verify` from `services/course-service` with JDK 21 and Docker running. The JaCoCo report is at `target/site/jacoco/index.html`. Both line and branch coverage must exceed 95%.
