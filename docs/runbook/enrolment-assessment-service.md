# Runbook: enrolment-assessment-service

Part of the team runbook (P3-DOC-001). Owner: M4. The service's design and full API are in
[`services/enrolment-assessment-service/README.md`](../../services/enrolment-assessment-service/README.md); this page is about running and troubleshooting it.

The commands below assume the dev stack. Mac and Linux use `make`; Windows uses `.\scripts\lms.ps1` with the same
words. The `docker exec` commands work in both shells.

## At a glance

| | |
|---|---|
| What it does | Owns course enrolments, assessment drafts and questions, learner attempts, and the enrolment saga |
| Container | `lms-enrolment-assessment-service-1` |
| Port | `8084` on your machine; through the gateway, `http://localhost:8080/api/v1/...` |
| Health | `http://localhost:8084/actuator/health/readiness` (no token needed) |
| Database | `enrolment_db`, user `enrolment_user`, in `lms-postgres-1` |
| Reads from Kafka | `lms.saga.enrolment.replies` (`enrolment-saga`); `lms.course.events` and `lms.content.events` (`enrolment-projections`) |
| Writes to Kafka | `lms.enrolment.events`, `lms.saga.enrolment.commands`, and `lms.assessment.events` (through `outbox_event`) |
| Dead letters | `lms.saga.enrolment.replies.DLT`, `lms.course.events.DLT`, `lms.content.events.DLT` |
| Needs | Postgres and Kafka; config-server is optional when using local defaults. Token validation uses identity-service's keys; AI drafting also needs content-service, course-service, and a configured model |

## Start, stop, restart

| What | Mac / Linux | Windows |
|---|---|---|
| Start the whole stack | `make up ENV=dev` | `.\scripts\lms.ps1 up` |
| Status of every container | `make ps` | `.\scripts\lms.ps1 ps` |
| Restart this service | `make restart NAME=enrolment-assessment-service` | `.\scripts\lms.ps1 restart enrolment-assessment-service` |
| Build and start new code | `make rebuild NAME=enrolment-assessment-service` | `.\scripts\lms.ps1 rebuild enrolment-assessment-service` |
| Stop everything (data kept) | `make down` | `.\scripts\lms.ps1 down` |

Is it healthy?

```bash
curl -fsS http://localhost:8084/actuator/health/readiness
```

In PowerShell:

```powershell
Invoke-RestMethod http://localhost:8084/actuator/health/readiness
```

`{"status":"UP"}` means the service is ready. Readiness includes the database check. Docker checks it every 15 seconds;
`make ps` or `.\scripts\lms.ps1 ps` shows each container's health.

To run the Java app from an IDE while using the Compose dependencies, stop its Compose container first so port `8084` is
free (`docker stop lms-enrolment-assessment-service-1`). Configure `LMS_DB_URL=jdbc:postgresql://localhost:5432/enrolment_db`, `LMS_DB_USERNAME=enrolment_user`,
`LMS_DB_PASSWORD` to the `ENROLMENT_DB_PASSWORD` value from `.env.dev`, and `KAFKA_BOOTSTRAP_SERVERS=localhost:9094`.
The service's default Kafka port is `9092`; Compose exposes its host listener on `9094`. The local defaults for
`JWKS_URI`, `CONTENT_SERVICE_URL`, and `COURSE_SERVICE_URL` use host ports `8081`, `8083`, and `8082` respectively.
When finished, stop the IDE app and restart its container with `docker start lms-enrolment-assessment-service-1`.

## Logs

```bash
make logs NAME=enrolment-assessment-service
```

On Windows: `.\scripts\lms.ps1 logs enrolment-assessment-service`. Without the helper: `docker logs -f --tail 200 lms-enrolment-assessment-service-1`.

What to check in the logs:

| Symptom | Meaning | Action |
|---|---|---|
| Database connection or Flyway migration failure | Postgres is unreachable, credentials are wrong, or migration validation failed | Check `lms-postgres-1` health and the startup stack trace; do not edit Flyway history by hand |
| Kafka connection errors or outbox publish failures | Kafka is down or unreachable | Check `lms-kafka-1`; pending outbox rows are retried automatically |
| `Unsupported ... event` or JSON parsing exception | An inbound message has an unsupported version or invalid payload | Inspect the relevant `.DLT` topic and notify the event producer/owner |
| Token/JWKS errors or HTTP 401/503 during token validation | The token is invalid or identity-service's keys are unavailable | Check `lms-identity-service-1` and that the caller uses a current LMS token |
| Quiz drafting reports unavailable content/model | A downstream service or AI provider is unavailable or not configured | Check content/course service health and the AI settings below |
| Unhandled exception and HTTP 500 | Unexpected service error | Read the stack trace and report it to M4 with the request/trace ID; don't include tokens or learner data |

## Checks in the database and Kafka

Show enrolment and saga state (replace `<enrolment-id>` with the UUID):

```bash
docker exec lms-postgres-1 psql -U enrolment_user -d enrolment_db -c "select e.id, e.status, e.rejection_reason, e.requested_at, e.decided_at, s.step, s.status as saga_status, s.updated_at from enrolments e left join saga_state s on s.enrolment_id = e.id where e.id = '<enrolment-id>'"
```

Count events waiting for Kafka (normally zero or a few briefly):

```bash
docker exec lms-postgres-1 psql -U enrolment_user -d enrolment_db -c "select event_type, count(*) from outbox_event where published_at is null group by event_type order by event_type"
```

Check whether the two consumer groups are keeping up. `LAG` should normally be `0`; `-` means the partition has no
messages yet:

```bash
docker exec lms-kafka-1 /opt/kafka/bin/kafka-consumer-groups.sh --bootstrap-server localhost:9092 --describe --group enrolment-saga
docker exec lms-kafka-1 /opt/kafka/bin/kafka-consumer-groups.sh --bootstrap-server localhost:9092 --describe --group enrolment-projections
```

## Endpoints

All application endpoints use UUID identifiers and require a bearer token unless marked public. They are available on
port `8084` directly or through the gateway on port `8080`.

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/api/v1/enrolment/info` | Any valid token | Service name, version, and active profiles |
| GET | `/actuator/health/readiness`, `/actuator/health/liveness` | Public | Health probes (readiness checks the database) |
| GET | `/actuator/prometheus` | Public | Prometheus metrics |
| GET | `/swagger-ui.html`, `/v3/api-docs` | Public | Interactive API docs and OpenAPI |
| POST | `/api/v1/courses/{courseId}/enrolments` | Learner | Request enrolment; responds `202` with `PENDING` while course validation runs |
| GET | `/api/v1/enrolments/me` | Learner | List the caller's enrolments |
| GET | `/api/v1/courses/{courseId}/enrolments/me` | Learner | Read the caller's latest enrolment for a course |
| GET | `/api/v1/enrolments/{id}` | Owning learner or admin | Read enrolment and saga outcome |
| DELETE | `/api/v1/enrolments/{id}` | Owning learner | Withdraw from an enrolment |
| POST | `/api/v1/courses/{courseId}/assessments` | Course-owning trainer or admin | Create a draft assessment |
| GET | `/api/v1/courses/{courseId}/assessments` | Trainer, learner, or admin | List assessments; enrolled learners see published and archived assessments |
| GET | `/api/v1/assessments/{id}` | Trainer, learner, or admin | Read an assessment; learners cannot see drafts |
| GET | `/api/v1/assessments/{id}/questions` | Trainer, learner, or admin | Read questions without answer keys; learners see published or archived approved questions |
| GET | `/api/v1/assessments/{id}/review-questions` | Course-owning trainer or admin | Read question keys, source, and approval status |
| POST | `/api/v1/assessments/{id}/questions` | Course-owning trainer or admin | Add a question to a draft |
| PATCH | `/api/v1/assessments/{assessmentId}/questions/{questionId}/approve` | Course-owning trainer or admin | Approve a question for publication |
| PATCH | `/api/v1/assessments/{id}/publish` | Course-owning trainer or admin | Publish a draft with approved questions |
| PATCH | `/api/v1/assessments/{id}/archive` | Course-owning trainer or admin | Archive a published assessment and retain learner attempts |
| DELETE | `/api/v1/assessments/{id}` | Course-owning trainer or admin | Delete a draft and return its questions to the bank |
| GET | `/api/v1/assessments/{id}/results` | Course-owning trainer or admin | Read all attempts for the assessment |
| POST | `/api/v1/assessments/{id}/attempts` | Enrolled learner | Submit an attempt; requires confirmed or completed enrolment and remaining attempts |
| GET | `/api/v1/assessments/{id}/attempts` | Enrolled learner | Read the caller's attempts, including after archive |
| GET/POST | `/api/v1/courses/{courseId}/question-bank` | Course-owning trainer or admin | List or add course-bank questions |
| POST | `/api/v1/courses/{courseId}/question-bank/batch` | Course-owning trainer or admin | Add a batch of course-bank questions |
| DELETE | `/api/v1/question-bank/{questionId}` | Course-owning trainer or admin | Delete an unused bank question |
| POST | `/api/v1/assessments/ai-drafts` | Course-owning trainer or admin | Generate unsaved suggestions for review and editing in the question-bank form |
| POST | `/api/v1/assessments/{id}/questions/ai-draft` | Course-owning trainer or admin | Draft 1–10 questions from a lesson in the same course; drafts require review and approval |

The trainer UI uses the unsaved suggestion endpoint, then saves reviewed or edited questions through the normal
question-bank endpoint. Assessment creation requires a title; omitted `passMark` and `attemptLimit` default to
`75` and `1`. A new assessment is a `DRAFT` and may be created before it has questions, but publishing requires
at least one approved question. Questions added through the normal assessment or question-bank endpoints are
approved immediately. The legacy assessment AI-draft endpoint stores questions as `DRAFT`; all such questions
must be approved before that assessment can be published.

For enrolment, poll `GET /api/v1/enrolments/{id}` (or the `/courses/{courseId}/enrolments/me` endpoint) after the `202`
response until the status is `CONFIRMED` or `REJECTED`. `PENDING` is an expected intermediate status. A repeated request
while an active enrolment exists returns `409`. A completed enrolment remains eligible to read and submit assessments.

## Events

Events use the standard versioned envelope and are idempotently processed. Kafka topics and their `.DLT` topics are
created by the `kafka-init` container when the stack starts.

| Direction | Topic | Events / behavior |
|---|---|---|
| Consumes (`enrolment-saga`) | `lms.saga.enrolment.replies` | `CourseValidated` confirms an enrolment; `CourseRejected` rejects it |
| Consumes (`enrolment-projections`) | `lms.course.events` | `CourseArchived` marks the course archived; unrelated valid event types are ignored |
| Consumes (`enrolment-projections`) | `lms.content.events` | `CourseCompleted` completes only a confirmed enrolment requested before the event's `occurredAt`; `LessonCompleted` is recorded for deduplication; unrelated valid event types are ignored |
| Publishes | `lms.enrolment.events` | `EnrolmentRequested`, `EnrolmentConfirmed`, `EnrolmentRejected`, `EnrolmentCompleted`, and `EnrolmentWithdrawn` |
| Publishes | `lms.saga.enrolment.commands` | `ValidateCourse` asks course-service to validate an enrolment request |
| Publishes | `lms.assessment.events` | `AssessmentGraded` after an attempt is scored |

Malformed or unsupported events consumed from the three inbound topics are sent to the corresponding `.DLT` topic;
most failures are retried first, while invalid-argument event errors are not retried. To inspect a reply dead letter's
key and headers (replace the topic to inspect a different inbound stream):

```bash
docker exec lms-kafka-1 /opt/kafka/bin/kafka-console-consumer.sh --bootstrap-server localhost:9092 --topic lms.saga.enrolment.replies.DLT --from-beginning --timeout-ms 5000 --formatter-property print.key=true --formatter-property print.headers=true
```

A dead-lettered message will not be automatically replayed.

## Common problems

**An enrolment stays `PENDING`.**
1. Check the row and `saga_state` using the query above. Confirm the outbox query has no long-lived unpublished
   `EnrolmentRequested` or `ValidateCourse` event.
2. Check Kafka health and consumer lag. The course-service must be up to process the validation command and publish a
   reply; the reply is consumed from `lms.saga.enrolment.replies`.
3. Check `lms.saga.enrolment.replies.DLT` for invalid replies. By default, a missing validation reply is recorded as
   `REJECTED` with reason `VALIDATION_TIMEOUT` after 30 seconds (checked every 5 seconds); don't manually change the
   enrolment or saga rows.

**The enrolment is `REJECTED`.** Read `rejectionReason` from the GET response. A course that is unpublished, archived,
or otherwise invalid may be rejected by the validation flow. Correct the course state with its owner before requesting
another enrolment; an already active enrolment request is rejected with `409`.

**A learner gets `403` submitting an attempt.** Check that the caller is a learner and the enrolment is `CONFIRMED`;
`PENDING` or `REJECTED` does not grant attempt access. A `409` means the assessment's configured attempt limit has
been reached. Learners can read only published assessments and their own attempts.

**A trainer cannot create, approve, or publish an assessment.** Verify the token has the trainer role and the trainer
owns the course (or use an admin token). Questions must be valid and approved before the draft can be published; an
assessment can only be published once.

**Readiness is down or the service keeps restarting.** Run `.\scripts\lms.ps1 ps` (or `make ps`), then inspect the
service logs from startup. Readiness requires PostgreSQL; check that `lms-postgres-1` is healthy and the enrolment
database credentials are correct. A failed Flyway migration needs investigation; do not delete the database volume
or edit migration history as a quick fix.

**Events are not reaching other services.** Check the pending outbox query. If rows remain, restore Kafka connectivity;
the relay retries automatically. If there are no pending rows, check the downstream service's consumer group and its
dead-letter topic.

**A message lands in a dead-letter topic.** Check the topic and logs for malformed JSON, unsupported schema version,
missing fields, or an invalid UUID. Inspect the event and notify its producer/owner with the event ID and error. The
service does not provide a replay tool; do not copy a dead letter into the original topic by hand.

**AI question drafting returns `503`.** The default `AI_CHAT_PROVIDER=none` disables model generation. Configure an
available provider and its key (for Compose, `AI_CHAT_PROVIDER` and `LLM_API_KEY` in `.env.dev`), then check that
content-service and course-service are reachable. Never commit provider keys. The referenced lesson must exist and
belong to the assessment's course; generated questions remain drafts until approved.

**The gateway returns `503` for enrolment or assessment URLs.** Check readiness and the Compose service status. If the
service is healthy but only authenticated calls fail, check the token and identity-service JWKS availability instead.

## Rollback and data safety

Use the previous service image to roll back code; do not roll back or manually edit the database. Flyway migrations move
forward, and the service expects the schema produced by its migrations. Before a risky database operation, follow the
platform's supported backup procedure; never include database dumps in git because they may contain learner data.