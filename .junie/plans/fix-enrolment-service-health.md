---
sessionId: session-261220-125633-1g5m
---

# Requirements

### Goal
Resolve the `container lms-enrolment-assessment-service-1 is unhealthy` result from ` .\scripts\lms.ps1 up`.

### Confirmed cause
All images built; the service fails Spring startup because Flyway sees version `7` in `enrolment_db` with checksum `1537667968`, while the repository's `V7__trainer_question_bank_and_assessment_archive.sql` has checksum `1636337302`. This is a migration-history mismatch, not a Docker build or health-check configuration issue.

### Scope and safety
- Keep the existing database by default; do not delete the Compose volumes or change Flyway history until the applied schema and migration source are verified.
- If the database is disposable local development data, offer a full dev-stack reset as the simpler alternative, with explicit warning that it deletes database and Kafka data.
- Do not modify the already-applied `V7` migration in place. If its current SQL changes need to be retained, put them in a new migration after `V8`.

# Technical Design

### Current Implementation
- `services/enrolment-assessment-service/src/main/resources/application.yml` enables Flyway at `classpath:db/migration`; Hibernate uses `ddl-auto: validate`, so it expects migrations to leave a schema compatible with the current entities.
- `infra/compose/compose.yml` connects the service to PostgreSQL database `enrolment_db` and checks readiness on port `8084`.
- `scripts/lms.ps1` provides `down` (keeps data), `reset` (deletes that environment's database and Kafka volumes), `up`, `ps`, and `logs`.
- `V7__trainer_question_bank_and_assessment_archive.sql` is clean in the working tree; this checkout did not provide an earlier version of that migration to restore.

### Recovery Steps
1. Decide whether `enrolment_db` data must be retained. If it matters, stop the stack with ` .\scripts\lms.ps1 down` and take a database backup before proceeding. Do not use `reset` or `docker compose down -v` on data that must be kept.
2. Inspect the Flyway history row for version `7` in `enrolment_db` and compare the actual schema with the effects of the current V7 SQL. Recover the exact V7 file that produced checksum `1537667968` from the database's originating branch/release or a trusted backup; do not guess at its contents.
3. If the current V7 file contains intended SQL changes not present in the database, restore the original applied V7 exactly and place those changes in a new `V9__...sql` migration (V8 already exists). Let Flyway apply V9 normally.
4. Use Flyway `repair` only if a schema comparison proves the already-applied V7 effects are equivalent to the current migration and the mismatch is only metadata/checksum drift. Repair updates Flyway's recorded checksum; it does not rerun V7. Never use it to bypass unknown missing schema changes.
5. If the database is disposable local development data, use ` .\scripts\lms.ps1 reset -Yes` and then ` .\scripts\lms.ps1 up`. This resets the environment's database and Kafka volumes, then recreates the schema from the migration files.

### Files
- Restore `services/enrolment-assessment-service/src/main/resources/db/migration/V7__trainer_question_bank_and_assessment_archive.sql` only from a verified original if preserving the current database requires it.
- Add `services/enrolment-assessment-service/src/main/resources/db/migration/V9__<descriptive_name>.sql` only if the desired schema changes need to be applied on top of existing V7/V8.

# Validation

### Success Criteria
- ` .\scripts\lms.ps1 up` completes without the enrolment-assessment service failing readiness.
- ` .\scripts\lms.ps1 ps` reports `enrolment-assessment-service` healthy.
- ` .\scripts\lms.ps1 logs enrolment-assessment-service` shows Flyway completing without a checksum validation error and Spring completing startup.
- The service readiness endpoint at `http://localhost:8084/actuator/health/readiness` responds successfully.
- For a preserved database, verify both migration history and schema compatibility; for a reset database, verify migrations apply cleanly from the beginning.

# Delivery Steps

### ✓ Step 1: Choose a safe database recovery path
The recovery path is chosen based on whether the enrolment database must be preserved.
- Stop the stack with ` .\scripts\lms.ps1 down` before making database changes.
- Back up `enrolment_db` if its contents must be retained.
- Inspect Flyway's version 7 history row and compare the current database schema with the current V7 SQL.
- Use a full dev reset only when all database and Kafka volume data can be discarded.

### ✓ Step 2: Restore migration consistency
Flyway's version 7 checksum and the schema expected by the service are consistent.
- For retained data, recover the exact V7 migration that was originally applied; do not edit an applied migration or blindly update Flyway metadata.
- Move any desired schema changes missing from the applied V7 into a new `V9__...sql` migration after the existing V8.
- Use Flyway `repair` only after confirming the database already has the complete effects of the current V7 migration.
- For disposable data, run ` .\scripts\lms.ps1 reset -Yes` so the schema is recreated from the migration files.

### ✓ Step 3: Start and verify the service
The LMS stack starts with enrolment-assessment reporting healthy.
- Run ` .\scripts\lms.ps1 up` to build/start the stack and wait for health checks.
- Check ` .\scripts\lms.ps1 ps` and ` .\scripts\lms.ps1 logs enrolment-assessment-service` for healthy status and successful Flyway/Spring startup.
- Confirm `http://localhost:8084/actuator/health/readiness` responds successfully.