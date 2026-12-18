# Runbook: content-service

Part of the team runbook (P3-DOC-001). Owner: M3. What the service does and its API are in
[`services/content-service/README.md`](../../services/content-service/README.md); this page is about running it.

Every command was run on the dev stack. Mac and Linux use `make`; Windows uses `.\scripts\lms.ps1` with the same
words. The `docker exec` commands work in both shells.

## At a glance

| | |
|---|---|
| Container | `lms-content-service-1` (one copy, also in HA mode) |
| Port | `8083` on your machine; through the gateway, `http://localhost:8080/api/v1/...` |
| Health | `http://localhost:8083/actuator/health/readiness` (no token needed) |
| Database | `content_db`, user `content_user`, in `lms-postgres-1` |
| Reads from Kafka | `lms.course.events`, `lms.enrolment.events` (consumer group `content-service`) |
| Writes to Kafka | `lms.content.events` (through the `outbox` table) |
| Dead letters | `lms.course.events.DLT`, `lms.enrolment.events.DLT` |
| Needs | Postgres, Kafka, config-server, and identity-service's keys (to check tokens) |

## Start, stop, restart

| What | Mac / Linux | Windows |
|---|---|---|
| Start the whole stack | `make up ENV=dev` | `.\scripts\lms.ps1 up` |
| Status of every container | `make ps` | `.\scripts\lms.ps1 ps` |
| Restart content-service only | `make restart NAME=content-service` | `.\scripts\lms.ps1 restart content-service` |
| Build and start new code | `make rebuild NAME=content-service` | `.\scripts\lms.ps1 rebuild content-service` |
| Stop everything (data kept) | `make down` | `.\scripts\lms.ps1 down` |

Is it healthy?

```bash
curl -s http://localhost:8083/actuator/health/readiness
```

`{"status":"UP"}` means it is ready. The container also checks this itself every 15 s; `make ps` shows the result.

## Logs

```bash
make logs NAME=content-service
```

On Windows: `.\scripts\lms.ps1 logs content-service`. Without the tool: `docker logs -f --tail 200 lms-content-service-1`.

What the lines mean:

| Log line | Meaning | Action |
|---|---|---|
| `Could not publish outbox event ...; will retry on the next run` | Kafka did not accept an event | None if Kafka is coming back; the relay retries every second |
| `Ignoring ... a newer change is already applied` | An old course or enrolment event arrived after a newer one | None; this is the staleness guard working |
| `Token not checked, the identity service's keys are unavailable` | identity-service is down or starting; callers get 503 | Check `lms-identity-service-1` |
| `Error sending fetch request ... DisconnectException` | Kafka connection dropped for a moment | None if it does not repeat; otherwise check `lms-kafka-1` |
| `Unhandled error on ...` | A bug: the caller got 500 | Read the stack trace under it and tell M3 |

## Checks in the database and Kafka

Events waiting to leave (should be 0, or a few for a second):

```bash
docker exec lms-postgres-1 psql -U content_user -d content_db -Atc "select count(*) from outbox where published_at is null"
```

What content-service knows about a learner's enrolment (replace the two ids):

```bash
docker exec lms-postgres-1 psql -U content_user -d content_db -c "select status, synced_at from course_enrolment where course_id = '<course id>' and learner_id = '<learner id>'"
```

Is content-service keeping up with Kafka? The `LAG` column should be 0 (`-` means the partition has had no
messages yet):

```bash
docker exec lms-kafka-1 /opt/kafka/bin/kafka-consumer-groups.sh --bootstrap-server localhost:9092 --describe --group content-service
```

## Common problems

**A learner gets 403 `ACTIVE_ENROLLMENT_REQUIRED` but says they enrolled.**
1. Ask enrolment-assessment-service: `GET /api/v1/enrolments/{id}`. Access starts only when the saga says
   `CONFIRMED`. `PENDING` is normal for a second or two.
2. If it is `CONFIRMED`, run the `course_enrolment` query above. No row, or an old status, means the event has not
   arrived: check the consumer lag and the dead-letter topics.

**A trainer cannot add modules to their new course (403 `NOT_COURSE_OWNER`; an admin gets 404 `COURSE_NOT_FOUND`).**
content-service learns about a course only when it is published (course-service sends no event for a new draft).
Publish the course first. This is a known gap, listed in the service README. (A trainer gets 403 rather than
404 for any course content-service does not know, so trainers cannot probe which course ids exist.)

**Completed lessons do not reach other services.**
Run the outbox query. Rows waiting means Kafka is down or unreachable: fix Kafka and they leave on their own, oldest
first (drill below). No rows waiting means content-service sent them; look at the consumer on the other side.

**A message is in a dead-letter topic.** content-service sends an event there when it cannot read it (bad JSON,
wrong schema version, missing field, key that does not match the payload). How many are there:

```bash
docker exec lms-kafka-1 /opt/kafka/bin/kafka-get-offsets.sh --bootstrap-server localhost:9092 --topic-partitions 'lms.course.events.DLT,lms.enrolment.events.DLT'
```

The numbers after the last `:` are message counts per partition. To read the messages and the reason:

```bash
docker exec lms-kafka-1 /opt/kafka/bin/kafka-console-consumer.sh --bootstrap-server localhost:9092 --topic lms.course.events.DLT --from-beginning --timeout-ms 5000 --formatter-property print.key=true
docker exec lms-kafka-1 /opt/kafka/bin/kafka-console-consumer.sh --bootstrap-server localhost:9092 --topic lms.course.events.DLT --from-beginning --timeout-ms 5000 --formatter-property print.headers=true | grep -aoE 'threw exception; [^,]*'
```

There is no replay tool. A dead letter is almost always a bug in the sender: tell its owner (course events: M2,
enrolment events: M4) with the key and the reason. Once fixed, the sender sends the event again. Do not copy a
dead letter back into the main topic by hand.

**Gateway answers 503 `SERVICE_UNAVAILABLE` for content URLs.** content-service is down or restarting. Check
`make ps`; it restarts by itself after a crash (drill below). If it keeps restarting, read the logs from the start.

## Rollback

Code changes are rolled back by running the previous image. The database is never rolled back by hand: Flyway
migrations only go forward, and an older version runs on the newer schema.

1. **Before** you rebuild, keep the image that works:
   ```bash
   docker tag lms/content-service:dev lms/content-service:previous
   ```
2. Rebuild as usual (`make rebuild NAME=content-service`).
3. If the new version is bad, put the old image back and start it without building:
   ```bash
   docker tag lms/content-service:previous lms/content-service:dev
   docker compose -p lms -f infra/compose/compose.yml --env-file .env.dev up -d --no-deps --wait content-service
   ```
   In HA mode add `-f infra/compose/compose.ha.yml` after the first `-f`.

**Going back to a version from before the demo seed (before commit `123a788`).** That image does not contain
`R__seed_content.sql`, so Flyway stops it at start-up with `Detected applied migration not resolved locally: seed
content`. Start it with Flyway told to ignore migrations it does not know. Save this as `compose.rollback.yml`
(outside the repo):

```yaml
services:
  content-service:
    environment:
      SPRING_FLYWAY_IGNOREMIGRATIONPATTERNS: "*:missing,*:future"
```

and add `-f compose.rollback.yml` to the `docker compose` command in step 3. Once the fixed version is out, start it
without this file.

**Backup before a risky change** (a new migration, a manual fix in the data):

```bash
docker exec lms-postgres-1 pg_dump -U content_user -d content_db -Fc > content_db.dump
```

Restore it (this **replaces** the content data; stop content-service first with `docker stop lms-content-service-1`):

```bash
docker exec -i lms-postgres-1 pg_restore -U content_user -d content_db --clean --if-exists < content_db.dump
```

Keep the dump out of git: it contains user data.

## Replica kill and running more copies

content-service runs as one copy, even in HA mode (D-18). If it dies, learners cannot open lessons for a few
seconds; sign-in, the catalogue and enrolment keep working. Docker restarts it on its own (`restart: unless-stopped`).

It is safe to run more copies: they share the Kafka partitions, and only one copy publishes the outbox at a time
(`ContentOutboxTwoRelaysTest`). To try two copies, save this override outside the repo and add it with `-f` to the
compose command in Rollback step 3 (the host port has to go: two copies cannot both use 8083):

```yaml
services:
  content-service:
    deploy:
      replicas: 2
    ports: !reset []
```

## Demo data

The demo courses, enrolments and progress (README, "Sample data") load by themselves in dev and stage. To get back
to clean demo data after a demo or a test run, reset the whole stack. This deletes **every** service's data, not
only content's:

```bash
make reset
make up ENV=dev
```

On Windows: `.\scripts\lms.ps1 reset`, then `.\scripts\lms.ps1 up`.

## Drill results

Dev stack, normal mode, Docker Desktop on a Mac, 14 Dec 2026:

| Drill | What was done | Result |
|---|---|---|
| Crash | `docker exec lms-content-service-1 kill 1`, polling a learner's course outline through the gateway every 0.5 s | Docker restarted it; 9 requests got 503 `SERVICE_UNAVAILABLE`; the first 200 came **9.7 s** after the kill |
| Kafka down 60 s | `docker stop lms-kafka-1`; learner1 completed the last required lesson of a test course; `docker start lms-kafka-1` after 60 s | Outline read 200 and progress update 200 while Kafka was down, readiness stayed `UP`; `LessonCompleted` and `CourseCompleted` waited in the outbox and were published **5.2 s** after Kafka started; consumer lag back to 0 |
| Rollback | Ran the image from before the enrolment consumer (commit `6613e9f`'s parent) on today's database | Without the override: refused to start (`seed content` not resolved). With `compose.rollback.yml`: healthy in 7 s, learner1's outline and progress (100%) served. Current image put back afterwards |
| Backup | `pg_dump` of `content_db`, restored as `content_user` into a throwaway database, then progress deleted and the restore run again with `--clean --if-exists` | Same row counts as the source both times (91 lessons, 29 progress rows); tables still owned by `content_user` |
