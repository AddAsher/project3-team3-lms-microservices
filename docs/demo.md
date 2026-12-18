# Demo script (P3-DOC-001)

The live demo of the LMS microservices, run from one laptop through the gateway (`http://localhost:8080`). Each
team member owns one part. Rehearse the whole script once, end to end, before the presentation.

There is no frontend, so the demo uses HTTP calls. The commands below are for bash (Mac, Linux, or Git Bash on
Windows) and need `curl` and `jq`. Every call can also be made in the gateway's Swagger UI,
http://localhost:8080/swagger-ui.html: pick the service in the dropdown, and paste a token under **Authorize**.

## Before you start

1. **Start from clean demo data.** The demo changes data: it publishes a course and completes lessons. Reset first
   (this deletes every service's data, then reloads the demo data):
   ```bash
   make reset
   make up ENV=dev
   ```
   On Windows: `.\scripts\lms.ps1 reset`, then `.\scripts\lms.ps1 up`.
2. **Load the helpers** in the terminal you will present from. The password is the dev seed password in
   [`docs/SEED_USERS.md`](SEED_USERS.md); it is typed, not shown.
   ```bash
   GW=http://localhost:8080
   read -rsp 'Seed password: ' PW; echo
   token() { curl -s "$GW/api/v1/auth/login" -H 'Content-Type: application/json' \
     -d "{\"email\":\"$1@lms.test\",\"password\":\"$PW\"}" | jq -r .accessToken; }
   # api TOKEN METHOD PATH [curl options]: prints the HTTP status, then the body through jq (filter in $JQ, default .)
   api() { local t=$1 m=$2 p=$3; shift 3; local out
     out=$(curl -s -w '\n%{http_code}' -X "$m" "$GW$p" -H "Authorization: Bearer $t" -H 'Content-Type: application/json' "$@")
     echo "HTTP ${out##*$'\n'}"; printf '%s' "${out%$'\n'*}" | jq "${JQ:-.}"; }
   ```
3. **Sign in the demo accounts** (tokens last 15 minutes; run this again if a call answers 401):
   ```bash
   TRAINER1=$(token trainer1); TRAINER2=$(token trainer2); LEARNER1=$(token learner1); LEARNER5=$(token learner5)
   JAVA=00000000-0000-4000-8100-000000000001      # Java Fundamentals, published, trainer1
   DATABASE=00000000-0000-4000-8100-000000000003  # Database Essentials, published, trainer3
   ASB=00000000-0000-4000-8100-000000000012       # Advanced Spring Boot, still a draft, trainer1
   ```

The accounts are in [`docs/SEED_USERS.md`](SEED_USERS.md), and the demo courses, enrolments and progress in the
content-service README ("Sample data").

---

## Part: course content and progress (M3, content-service, about 6 minutes)

**What to show:** trainers build ordered course content; only enrolled learners can read it; progress and
completion are worked out from the required lessons; and content-service gets courses and enrolments from Kafka
events, not by calling other services.

### 1. A learner's progress (1 minute)

learner1 (Elena) finished Database Essentials and is half-way through Java Fundamentals:

```bash
JQ='{completionPercent, requiredLessons, completedRequiredLessons, courseCompleted}' api $LEARNER1 GET /api/v1/courses/$DATABASE/progress
JQ='{completionPercent, requiredLessons, completedRequiredLessons, courseCompleted}' api $LEARNER1 GET /api/v1/courses/$JAVA/progress
```

Expect `HTTP 200` both times: **100%**, `courseCompleted: true`, then **50%** (2 of 4 required lessons).

> Say: "Only required lessons count. Optional lessons, like a cheat sheet, never block completion."

### 2. A trainer builds a course (2 minutes)

trainer1 (Marcus) is still writing Advanced Spring Boot, a draft. It has three modules:

```bash
JQ='[.[] | {position, title, lessons: [.lessons[].title]}]' api $TRAINER1 GET /api/v1/courses/$ASB/modules
```

He adds a module and a required lesson in it:

```bash
MODULE=$(curl -s -X POST "$GW/api/v1/courses/$ASB/modules" -H "Authorization: Bearer $TRAINER1" -H 'Content-Type: application/json' \
  -d '{"title":"Observability","description":"Metrics, logs and traces"}' | jq -r .id)
JQ='{title, lessonType, required, position}' api $TRAINER1 POST /api/v1/modules/$MODULE/lessons \
  -d '{"title":"Tracing a request","lessonType":"VIDEO","resourceUrl":"https://media.lms.test/asb/tracing","durationMinutes":12,"required":true}'
```

Expect `HTTP 201`. Now he moves the new module to the top:

```bash
IDS=$(curl -s "$GW/api/v1/courses/$ASB/modules" -H "Authorization: Bearer $TRAINER1" | jq -c --arg m "$MODULE" '{ids: ([$m] + [.[].id | select(. != $m)])}')
JQ='[.[] | {position, title}]' api $TRAINER1 PUT /api/v1/courses/$ASB/modules/order -d "$IDS"
```

Expect `HTTP 200` and **Observability** at position 1.

> Say: "Positions are always 1, 2, 3 with no gaps. The database enforces that, so two trainers editing at the
> same time can't break the order."

Another trainer cannot change it:

```bash
api $TRAINER2 POST /api/v1/courses/$ASB/modules -d '{"title":"Not my course"}'
```

Expect `HTTP 403`, `NOT_COURSE_OWNER`.

### 3. Only enrolled learners get in (2 minutes)

learner5 (Maya) tries to open the course:

```bash
api $LEARNER5 GET /api/v1/courses/$ASB/modules
```

Expect `HTTP 403`, `ACTIVE_ENROLLMENT_REQUIRED`.

trainer1 publishes the course in course-service (M2's service). content-service hears about it from Kafka:

```bash
JQ='{title, status}' api $TRAINER1 PATCH /api/v1/courses/$ASB/publish
```

learner5 enrols in enrolment-assessment-service (M4's service). The answer is `PENDING`; the saga confirms it a
moment later:

```bash
ENROLMENT=$(curl -s -X POST "$GW/api/v1/courses/$ASB/enrolments" -H "Authorization: Bearer $LEARNER5" | jq -r .id)
sleep 2
JQ='{status}' api $LEARNER5 GET /api/v1/enrolments/$ENROLMENT
```

Expect `CONFIRMED` (if it still says `PENDING`, wait a second and run the last line again). Now she can read the
course:

```bash
JQ='[.[] | {position, title}]' api $LEARNER5 GET /api/v1/courses/$ASB/modules
```

Expect `HTTP 200` and the four modules.

> Say: "content-service never called the enrolment service. It keeps its own copy of each enrolment, updated
> from the `EnrolmentConfirmed` event on Kafka. So if the enrolment service is down, learners can still study."

### 4. Progress and completion (1 minute)

Maya completes the optional lesson first; the percentage does not move:

```bash
JQ='{status, course: {percentComplete: .course.percentComplete, courseCompleted: .course.courseCompleted}}' \
  api $LEARNER5 PUT /api/v1/lessons/00000000-0000-4000-8300-000000120202/progress -d '{"status":"COMPLETED"}'
```

Then the five required lessons, one by one:

```bash
for LESSON in $(curl -s "$GW/api/v1/courses/$ASB/modules" -H "Authorization: Bearer $LEARNER5" | jq -r '.[].lessons[] | select(.required) | .id'); do
  curl -s -X PUT "$GW/api/v1/lessons/$LESSON/progress" -H "Authorization: Bearer $LEARNER5" -H 'Content-Type: application/json' \
    -d '{"status":"COMPLETED"}' | jq -c '{percent: .course.percentComplete, courseCompleted: .course.courseCompleted}'
done
```

Expect the percentage to climb **20, 40, 60, 80, 100**, and `courseCompleted: true` on the last line.

The events that left content-service (sent to Kafka through the outbox):

```bash
docker exec lms-postgres-1 psql -U content_user -d content_db -c "select event_type, published_at is not null as sent from outbox order by occurred_at desc limit 3"
```

Expect `CourseCompleted` on top, then `LessonCompleted` rows, all `sent = t`.

> Say: "Saving the progress and the event happen in one database transaction, and a background job sends the
> event. So an event is never lost, even if Kafka is down. Let me show that."

### 5. Optional, if there is time: Kafka goes down (1.5 minutes)

```bash
docker stop lms-kafka-1
JQ='{status, percent: .course.percentComplete}' api $LEARNER1 PUT /api/v1/lessons/00000000-0000-4000-8300-000000010201/progress -d '{"status":"COMPLETED"}'
docker exec lms-postgres-1 psql -U content_user -d content_db -c "select event_type, published_at is not null as sent from outbox order by occurred_at desc limit 1"
```

Expect `HTTP 200` and **75%** (learner1 keeps working), and the new `LessonCompleted` with `sent = f`: it is
waiting. Start Kafka again; a few seconds after it is healthy, the event goes out:

```bash
docker start lms-kafka-1
sleep 15
docker exec lms-postgres-1 psql -U content_user -d content_db -c "select event_type, published_at is not null as sent from outbox order by occurred_at desc limit 1"
```

Expect `sent = t`.

Rehearsed on 18 Dec 2026 (dev stack, Mac): every step above gave the expected result, including step 5.

### If something goes wrong

| What you see | What to do |
|---|---|
| `HTTP 401` | The tokens expired (15 minutes): run step 3 of "Before you start" again |
| Advanced Spring Boot already has an Observability module, publishing answers `HTTP 409` "Cannot move a course from PUBLISHED to PUBLISHED", or enrolling answers `HTTP 409` "already has an enrolment" | The data is left over from an earlier run: `make reset`, `make up ENV=dev` |
| Enrolment stays `PENDING` | Wait a few seconds. Still pending: check `make ps` (Kafka and enrolment-assessment-service healthy) |
| learner5 still gets 403 after `CONFIRMED` | The event is on its way: try again in a second. See the [runbook](runbook/content-service.md) |

More checks and fixes: [`docs/runbook/content-service.md`](runbook/content-service.md).

---

## Other parts

Each owner adds their part above or below this one, in the same format: what to show, the commands with what to
expect, and one line to say. Suggested order: sign-in and the gateway (M1), the catalogue (M2), content (M3),
enrolment and assessments (M4), reviews (M5), notifications and observability (M6).
