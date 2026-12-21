# Runbook: review-service

Part of P3-DOC-001 (owner M5). See the service [README](../../services/review-service/README.md)
and [frontend wiring guide](../FRONTEND.md). This runbook describes the dev environment; commands
and expected results must be confirmed against the running stack before presentation.

## At a glance

| Item | Details |
|---|---|
| Container | lms-review-service-1 |
| Local port | 8085; gateway 8080 |
| Health | http://localhost:8085/actuator/health/readiness |
| Swagger | http://localhost:8080/swagger-ui.html (Review Service), or port 8085 directly |
| Database | review_db, review_user, PostgreSQL |
| Kafka input | lms.enrolment.events (EnrolmentCompleted v1), group review-service |
| Kafka output | lms.review.events (ReviewCreated v1, courseId key) |
| Dead letters | lms.enrolment.events.DLT |
| Dependencies | PostgreSQL, Kafka, config-server, identity-service JWKS |

Review Service owns feedback, eligibility, moderation and rating aggregates. It has its own database;
it does not query another service's database. Learner eligibility is projected from completed
enrolment events. The review and outbox event are written in one transaction.

## Start and check

From the repository root, with Docker Desktop running:

| Action | Windows PowerShell | Mac/Linux |
|---|---|---|
| Start dev | .\scripts\lms.ps1 up | make up ENV=dev |
| Status | .\scripts\lms.ps1 ps | make ps |
| Rebuild after editing | .\scripts\lms.ps1 rebuild review-service | make rebuild NAME=review-service |
| Logs | .\scripts\lms.ps1 logs review-service | make logs NAME=review-service |
| Stop (keep data) | .\scripts\lms.ps1 down | make down |

Open http://localhost:8085/actuator/health/readiness and expect status UP.
For frontend changes rebuild web, and open http://localhost:5173.
If PowerShell blocks a trusted local script, set the process policy to RemoteSigned before running it.

## API and role checks

Use Swagger through the gateway (http://localhost:8080/swagger-ui.html). Sign in with a documented
dev seed account from [SEED_USERS.md](../SEED_USERS.md); authorize with its access token.

| Method | Route (under /api/v1) | Role / result |
|---|---|---|
| GET | /review/info | Authenticated, service info |
| GET | /review/eligible-enrolments | LEARNER, own completed enrolments |
| POST | /enrolments/{id}/reviews | LEARNER owner; 201, rating 1–5 and nonblank comment up to 2000 characters |
| GET | /review/courses/{id}/reviews | Authenticated, visible reviews |
| GET | /courses/{id}/rating | Authenticated, visible count and average |
| GET | /admin/reviews/courses | ADMIN, distinct courses with reviews (including hidden), review counts |
| GET | /admin/reviews?courseId={id} | ADMIN, visible and hidden |
| PATCH | /admin/reviews/{id}/moderation | ADMIN, body {"status":"HIDDEN"} or {"status":"VISIBLE"} |

A hidden review is retained for audit; only visible reviews count toward the average. A repeated
moderation request is idempotent. A known eligible course with zero visible reviews returns
reviewCount=0 and averageRating=null. A course not yet known from an enrolment completion returns
404 for the rating summary. The completed list includes already-reviewed enrolments so learners can
still view feedback; duplicate submissions are rejected by the unique enrolment constraint.

## Database and event checks

Inspect **only review_db**. These commands are read-only:

```powershell
docker exec lms-postgres-1 psql -U review_user -d review_db -c "select enrolment_id, learner_id, course_id, completed_at from eligibility_projection order by completed_at desc limit 10"
docker exec lms-postgres-1 psql -U review_user -d review_db -c "select id, enrolment_id, rating, moderation_status from reviews order by created_at desc limit 10"
docker exec lms-postgres-1 psql -U review_user -d review_db -Atc "select count(*) from review_outbox"
docker exec lms-postgres-1 psql -U review_user -d review_db -c "select review_id, actor_id, previous_status, new_status, created_at from review_moderation_audit order by created_at desc limit 10"
docker exec lms-kafka-1 /opt/kafka/bin/kafka-consumer-groups.sh --bootstrap-server localhost:9092 --describe --group review-service
```

The outbox count should fall to zero when Kafka is healthy. The relay locks pending rows with
FOR UPDATE SKIP LOCKED and deletes each row only after Kafka acknowledges it. A crash between
publish and deletion can cause an at-least-once duplicate; consumers should deduplicate by eventId.

## Common failures

| Symptom | Check and action |
|---|---|
| 401 Unauthorized | Sign in again with a valid access token; verify gateway and identity health. |
| 403 on submission | Confirm the JWT subject owns the completed enrolment. Check M4's EnrolmentCompleted event and the eligibility projection; an enrolment merely being confirmed is not sufficient. |
| 403 on moderation | Sign in as ADMIN, not LEARNER or TRAINER. |
| 409 on submission | This enrolment already has a review. Do not retry as a new submission. |
| Empty eligible-course list | Confirm completion in M4 and Kafka lag; no completed enrolments is a legitimate empty list. If learner1's seeded Database Essentials is missing in dev or stage, the demo seed did not load (see "Demo data"). |
| 404 on rating | No completed enrolment for that course is known to review-service. Check course UUID and projection. |
| Review event not received by M6 | Check outbox count, Kafka health and notification consumer lag; share eventId with M6. |
| Review event will be retried | Kafka did not acknowledge the send; relay retries automatically. |
| 503 from gateway | Check container health, config-server, identity JWKS and review logs. |
| PostgreSQL host port conflict on Windows | Set POSTGRES_HOST_PORT=5433 in local .env.dev and restart. Do not commit .env.dev. |
| Flyway failure | Inspect startup logs and migration history. Never edit an applied migration or delete the database casually. Coordinate with M1. |

Malformed enrolment messages may reach the DLT. Check the topic and consumer logs with M4;
do not manually replay messages before the sender's problem is corrected.

## Demo data

Dev and stage load `db/seed/dev/R__seed_eligibility.sql` (wired by `config-repo/review-service-dev.yml`
and `-stage.yml`): learner1's completed Database Essentials enrolment, with the same ids as
enrolment-assessment-service's seed. That seed inserts the enrolment directly and publishes no
EnrolmentCompleted event, so the eligibility row has to be seeded too. A new COMPLETED row in M4's seed
needs a matching row here. Prod never loads it.

## Demo and verification

1. Start the dev stack, log in as a learner with a genuinely completed enrolment.
2. Open Reviews, select the completed course and submit a review.
3. Confirm the review and rating appear; re-submit to confirm 409 handling.
4. Log in as an admin; open Review moderation, choose the course by its name in the dropdown and load reviews. Hide that review; the course remains in the dropdown for restoration. Refresh courses if a first review was submitted while this page was open.
5. Verify learner-visible reviews and rating exclude it, then restore it.
6. Confirm the two moderation audit rows and that the ReviewCreated outbox was drained.

Run backend tests from services/review-service: `.\mvnw.cmd clean verify`.
Run frontend lint, build, generated type check and coverage in frontend/. Get the current
OpenAPI contract from /v3/api-docs.yaml; regenerate types using npm run gen:api.

## Deployment, backup and rollback

ME7: follow the platform runbook/CD process for stage and prod-like deployments. CI builds
once, deploys the promoted image, smoke-tests and rolls back on failure. Do not modify deployment
secrets, production data, Flyway history or shared Docker templates independently. Coordinate backups
and recovery with M1 before a destructive operation; do not commit database dumps or credentials.

The service-level tests passed previously (87 tests; 96.71% lines and 96.15% branches).
The final frontend integration, latest coverage and full-stack demo still require verification
on the updated dev stack. No manual disaster recovery drill has been claimed for M5.
