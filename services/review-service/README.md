# review-service

**Owns:** reviews, eligibility_projection (HLD section 3.3). Publishes ReviewCreated.

| | |
|---|---|
| Port | `8085` |
| Database | `review_db`, user `review_user` (Flyway migrations in `src/main/resources/db/migration`) |
| Package root | `com.syskan.lms.review` |
| Swagger UI | http://localhost:8085/swagger-ui.html |

Built from the service template. Read [`docs/SERVICE_TEMPLATE.md`](../../docs/SERVICE_TEMPLATE.md) before adding code.

## Run locally

You need JDK 21 or 25. Run these from `services\review-service`.

**Option A: with a throwaway Postgres in Docker** (no local database needed; Docker Desktop must be running):

```powershell
.\mvnw.cmd spring-boot:test-run
```

**Option B: against your own Postgres** (database `review_db`, user `review_user`):

```powershell
$env:LMS_DB_PASSWORD = "<review_user password>"
.\mvnw.cmd spring-boot:run
```

The config server is optional: if nothing answers on port 8888 the service starts with its local defaults.

| Variable | Default |
|---|---|
| `SERVER_PORT` | `8085` |
| `LMS_DB_URL` | `jdbc:postgresql://localhost:5432/review_db` |
| `LMS_DB_USERNAME` | `review_user` |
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
docker build -t lms/review-service:dev .
```

The image runs as a non-root user and has a healthcheck on `/actuator/health/readiness`.

## Endpoints

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/api/v1/review/info` | any valid token | Service name, version and active profiles |
| GET | `/actuator/health/readiness`, `/actuator/health/liveness` | public | Probes (readiness includes the database) |
| GET | `/actuator/prometheus` | public | Metrics (the actuator exposes only health and prometheus, P3-SEC-001) |
| GET | `/swagger-ui.html`, `/v3/api-docs` | public | API docs |


## Sprint 2: review moderation (P3-RV-002)

| Method | Path | Access | Purpose |
|---|---|---|---|
| POST | /api/v1/enrolments/{id}/reviews | LEARNER (owner) | Submit one review for a completed enrolment |
| PATCH | /api/v1/admin/reviews/{id}/moderation | ADMIN | Set status to HIDDEN or VISIBLE |
| GET | /api/v1/admin/reviews?courseId={id} | ADMIN | List all course reviews, including hidden reviews |
| GET | /api/v1/review/courses/{id}/reviews | Authenticated | List visible reviews only |
| GET | /api/v1/courses/{id}/rating | Authenticated | Count and average of visible ratings |

PATCH body: `{"status":"HIDDEN"}` or `{"status":"VISIBLE"}`. New and existing
reviews default to VISIBLE. Repeating a moderation request is idempotent.
A real status change and its actor/previous status/new status/trace ID audit
row commit in the same transaction; the AUDIT logger records the action
without review content or credentials. The admin listing includes hidden reviews
so an administrator can restore them. A hidden review is not deleted.

Rating summaries return courseId, reviewCount and averageRating (rounded to two
decimal places). If an eligible enrolment exists but no visible reviews exist,
the response has reviewCount 0 and averageRating null. When no completed enrolment
for a course is known to this service, the rating endpoint returns 404; it does not
query the course database. A valid course with no completed enrolments is therefore
not distinguishable from an unknown course by this service alone.

### API smoke test through the gateway

Use the gateway URL for your running environment, an eligible course ID,
and an existing submitted review ID. Use valid access tokens for your test
learner and administrator (do not commit them).

```powershell
$gateway = 'http://localhost:8080'
curl.exe -H "Authorization: Bearer $learnerToken" "$gateway/api/v1/courses/$courseId/rating"
curl.exe -H "Authorization: Bearer $learnerToken" "$gateway/api/v1/review/courses/$courseId/reviews"
curl.exe -H "Authorization: Bearer $adminToken" "$gateway/api/v1/admin/reviews?courseId=$courseId"
curl.exe -X PATCH -H "Authorization: Bearer $adminToken" -H "Content-Type: application/json" --data-raw '{"status":"HIDDEN"}' "$gateway/api/v1/admin/reviews/$reviewId/moderation"
curl.exe -H "Authorization: Bearer $learnerToken" "$gateway/api/v1/courses/$courseId/rating"
curl.exe -X PATCH -H "Authorization: Bearer $adminToken" -H "Content-Type: application/json" --data-raw '{"status":"VISIBLE"}' "$gateway/api/v1/admin/reviews/$reviewId/moderation"
```

With Docker running, execute `.\mvnw.cmd verify` from review-service to run
the PostgreSQL/Kafka integration suite and the existing 95% JaCoCo gates.
