# Milestone M2: Identity Service (P3 LMS, Team 3)

> **For Claude Code.** Read this whole file before changing anything. Also read:
> - `docs/ASSUMPTIONS.md` and `docs/SERVICE_TEMPLATE.md`
> - `services/identity-service/` (the template)
> - `services/course-service/`, for its transactional outbox and Kafka setup: `OutboxWriter`, `CourseOutboxRelay`, `CourseKafkaConfig`
> - `infra/compose/compose.yml` and `config-repo/`
> - HLD sections 2.1 (FR-001–005), 2.2 (NFR-006, 007, 017), 3.5 Flow A, 4.2 (identity ERD), 4.7, 4.8 (identity rows), 4.9 and 4.14
>
> Then read the **P2 identity code** (below). Do the tasks in order, run the checks after each one, and stop and report if a check fails and you can't fix it without breaking a rule below.
>
> Naming: milestone numbers are Albert's work sequence, not team member numbers. Albert is team member **M1 (identity / platform / integration lead)**.

## Goal

Make `identity-service` the real identity service:
- register, log in, refresh and log out;
- profile and password;
- admin role and status management;
- account lockout;
- **RS256 tokens published through JWKS**, which every other service already checks (D-14: `iss=lms-identity`, `aud=lms-api`);
- audit records;
- `UserRegistered`, `UserStatusChanged` and `UserRolesChanged` events through the outbox.

Backlog: **P3-ID-001**, plus the identity half of **P3-GW-002** (issuing the RS256 tokens and the JWKS endpoint; the gateway half is milestone M3).

The code comes from **Albert's P2 identity module**. Reuse its business rules, error codes, tests and seed users, and change what P3 requires.

## Where the P2 code is (read only)

- Path: **`..\P2-T3-LMS`**, a separate repo next to this one (`C:\Users\Albert\Documents\Code-Local\Revature\P2-T3-LMS`).
- Read `backend/src/main/java/**/identity/**`, `backend/src/main/java/**/common/**` (security, logging, exceptions), `backend/src/test/java/**/identity/**`, the identity sections of `backend/src/main/resources/db/postgres/schema.sql` and `data-dev.sql`, `frontend/src/mocks/identity.ts`, `frontend/src/types/auth.ts`, and `docs/security/backend-security.md` if it exists.
- **Never** write to the P2 folder, and never run Git commands there that change anything. `git -C ..\P2-T3-LMS log -1` and `status` are fine, to report which commit you read.
- If you can't read the folder, stop and tell Albert to start Claude Code with `claude --add-dir ..\P2-T3-LMS`.

### What P2 had, and what changes in P3

| Topic | P2 | P3 |
|---|---|---|
| Database | H2/MySQL/Postgres scripts, `Long` ids, no Flyway | Postgres only, **UUID** ids, **Flyway** (`V2__...`; `V1__baseline` stays) |
| Token | HS256 with a shared secret, 30 min, `role` claim | **RS256**, **15 min**, `roles` **array** claim, `iss`, `aud`, `jti`, `kid` header (HLD §4.9) |
| Refresh tokens | none | **7 days**, stored **hashed**, rotated on every use, reuse detected (Task 4) |
| Lockout | none | **5 failed logins → locked for 15 min → 423 `ACCOUNT_LOCKED`** |
| Roles | exactly one active role per user | **set of roles** (the ERD is many-to-many). An admin replaces the whole set; it can't be empty |
| Role/status change takes effect | next request (role read from the DB on every request, 401 `ROLE_CHANGED`) | Other services can't read identity's DB. On a role or status change, identity **revokes the user's refresh tokens** and publishes an event. Old access tokens stay valid for at most 15 min; milestone M3 makes the gateway reject them sooner. Document this trade-off (Task 8). |
| Endpoints | `/users/{id}` owner-or-admin, `DELETE` = soft delete | HLD §4.8 paths: `/users/me` for yourself, `/admin/users/...` for admins (Task 5) |
| Env vars | `LMS_` prefix (Albert's PC has unrelated global `DB_*` vars) | **Same fix needed here** (Task 1) |
| Audit | `SECURITY_AUDIT` log lines | Log lines **plus** an `audit_log` table (NFR-017) |
| Events | none | outbox → `lms.identity.events` |

**Keep from P2:**
- BCrypt (strength 10; HLD allows bcrypt cost 12, but keep 10 so seed hashes match P2);
- emails trimmed and lower-cased;
- unknown email and wrong password give **the same 401 `INVALID_CREDENTIALS`**, with a dummy BCrypt check for unknown emails so timing doesn't reveal which accounts exist;
- inactive account with the correct password → 403 `ACCOUNT_INACTIVE`; with the wrong password → the generic 401;
- change password: wrong current password → **400 `INVALID_CURRENT_PASSWORD`** with `fieldErrors.currentPassword` (not 401); the new password must differ and have at least 8 characters with a letter and a number;
- `CANNOT_MODIFY_SELF` (400) and `LAST_ADMIN` (409) rules on role and status changes;
- audit events never contain passwords, hashes or tokens;
- the **27 seed users** (same names, emails, roles and active flags, password `Password123!`), so the team's demo accounts stay the same.

## Git rules

- **You make the commits. Albert pushes.** You may run `git status`, `diff`, `log`, `show`, `add` and `commit` in this repo.
- **Never** run `push`, `pull`, `fetch`, `merge`, `rebase`, `reset`, `checkout`/`switch` (to change branch), `stash`, `restore`, `revert`, `tag`, or anything that rewrites history.
- **Before starting:** run `git status`. You should be on `module/m1-identity`, and the only untracked file allowed is this milestone file in `docs/milestones/`. If there's anything else, stop and report. **Include the milestone file in commit 1.**
- Make **exactly the commits in "Commits"**. Each commit leaves every Maven project it touches passing `.\mvnw.cmd verify`. Use Conventional Commit messages.
- Never commit `target/`, IDE files, `.env*` (other than `.env.example`), **keys or anything under `secrets/`**, or `.claude/`.

## Hard rules

1. **Template files stay identical across all six services**, apart from the names the script replaces (as in M1). Task 1 changes the template; make each change in identity-service first, then apply it to the other five. Everything else in identity-service is identity-only.
2. **Don't change teammates' code.** That means anything outside the template files in course, content, enrolment-assessment, review and notification services, and their `contracts/` files. The only exception is when a Task 1 template change breaks one of their tests: then change the test as little as possible and list it in the report.
3. **Private keys never go in Git or Docker images.** The repo-root `.gitignore` already ignores `secrets/` and `*.pem`; check that before creating any key.
4. **Allowed new dependency:** `nimbus-jose-jwt` for signing and JWKS. It probably comes in with `spring-security-oauth2-jose` through the resource-server starter already; use that rather than adding jjwt. Nothing else unless a check can't pass without it; explain any addition.
5. **The 95% line and branch gate stays** in every Maven project you touch.
6. **Docker must be running.**
7. **Files you may not touch:** `frontend/`, `.github/`, `scripts/github_bootstrap.py`, `scripts/backlog.json`, `.gitattributes`, `platform/api-gateway/` (milestone M3).

## Tasks

### Task 1: Template changes (all six services) and seed user IDs (published first)

1. **Prefix the database env vars with `LMS_`.** Rename `DB_URL`, `DB_USERNAME` and `DB_PASSWORD` to **`LMS_DB_URL`, `LMS_DB_USERNAME`, `LMS_DB_PASSWORD`**. That covers all six services' `application.yml`, `compose.yml`, `.env.example`, the READMEs, `SERVICE_TEMPLATE.md` and `new-service.ps1`. Keep the current localhost defaults. Albert's PC has unrelated global `DB_*` variables (from another project) that would otherwise point a service run from the IDE at the wrong database. Check the stack still starts.
2. **Configurable public paths.** The template's `SecurityConfig` reads a list property **`lms.security.public-paths`** (default empty) and adds those paths to the public list. Identity sets it to `/api/v1/auth/**` and `/.well-known/jwks.json`. No other service sets it. Add a test for each case (property set, property empty).
3. Run `.\mvnw.cmd verify` in all six services.
4. **Seed user IDs (needed by teammates now).** Use fixed UUIDs that map clearly to the P2 IDs: **`00000000-0000-4000-8000-0000000000NN`**, where `NN` is the P2 id, zero-padded to two digits (`...01` = admin1, `...03` = trainer1, `...08` = learner1, `...26` and `...27` = the inactive learners). Write **`docs/SEED_USERS.md`** with a table of all 27 (UUID, name, email, roles, active), the password, and how teammates use these IDs. For example, course-service seeds use trainer UUIDs `...03`–`...07`; enrolment, progress and review seeds use active learner UUIDs `...08`–`...25`. Also say these accounts exist in dev, test and stage, never in prod.

**Commit 1** here. Then print a **Phase A handoff** and keep going without waiting:
- the commit hash;
- "Albert can push and merge this into `dev` now";
- a short team message covering: pull `dev`; `DB_*` env vars are now `LMS_DB_*` (update your own `.env.dev` the next time you run `lms.ps1`); the new `lms.security.public-paths` property; the seed user UUIDs in `docs/SEED_USERS.md` (use them in your seed data instead of inventing IDs).

### Task 2: Schema and seed data

- **`V2__identity_schema.sql`**. Every table has the common columns from HLD §4.2: `id` UUID, `created_at`, `updated_at`, `created_by`, `version` (optimistic lock). Use `CHECK` constraints for the enums.

  | Table | Columns and constraints |
  |---|---|
  | `roles` | `name` unique (`ADMIN`, `TRAINER`, `LEARNER`) |
  | `users` | `email` unique (stored lower-case); `password_hash`; `first_name`, `last_name` (P2 has them; the frontend splits the name); `status` (`ACTIVE` or `INACTIVE`); `failed_login_count` int default 0; `locked_until` timestamp null; `last_login_at` null |
  | `user_roles` | `user_id`, `role_id`; composite PK; FKs to `users` and `roles` |
  | `refresh_tokens` | `user_id` FK; `token_hash` unique; `family_id` UUID (for reuse detection); `expires_at`; `revoked_at` null; `replaced_by` null |
  | `audit_log` | `actor_id` null; `action`; `target_type`; `target_id`; `details` jsonb (never secrets); `trace_id`; `created_at` |
  | `outbox_event` | same shape as course-service's outbox, so the team has one pattern |

  Indexes: `user_roles(role_id)`, `refresh_tokens(user_id)`, `outbox_event` on unsent rows.
- **Roles are reference data** and go in `V2` with fixed UUIDs, so they exist in every environment including prod.
- **Demo users are not a migration.** Put them in **`db/seed/dev/R__seed_users.sql`** (Flyway repeatable, idempotent with `INSERT ... ON CONFLICT DO NOTHING`). Load it only when the active profile adds that location, e.g. `spring.flyway.locations: classpath:db/migration,classpath:db/seed/dev` in `config-repo/identity-service-dev.yml` and `identity-service-stage.yml`.
  - Same 27 users as P2, with the UUIDs from Task 1.
  - One BCrypt (strength 10) hash of `Password123!`, generated with Spring's `BCryptPasswordEncoder`, used for every user (say so in a comment).
  - The test profile loads the same seed through `application-test.yml`.
  - **Prod never loads it.** Write a short README note: in prod, a bootstrap admin would come from a secret (out of scope).

### Task 3: RS256 signing key and JWKS

- **`JwtKeyProvider`** loads the RSA private key (PKCS#8 PEM) from **`${LMS_JWT_PRIVATE_KEY_PATH}`** (compose sets `/run/secrets/jwt_private.pem`) and derives the public key.
  - **`kid`** is a stable value computed from the public key (e.g. the RFC 7638 JWK thumbprint).
  - **No key file:**
    - **dev** creates a **temporary** key in memory and logs a WARN that tokens stop working after a restart;
    - **test** uses a key generated by the test;
    - **stage and prod fail at startup** with a clear message.
  - Optionally loads a **previous public key** (`${LMS_JWT_PREVIOUS_PUBLIC_KEY_PATH:}`) so it can still be published during a key change. Document the rotation steps in the README.
- **`GET /.well-known/jwks.json`** (public) returns the current public key, plus the previous one if set, as a JWK set: `kty`, `n`, `e`, `kid`, `alg=RS256`, `use=sig`. Cache header `max-age=300`, matching the 5-minute JWKS cache in the HLD.
- **`TokenService`** issues access tokens:
  - RS256 with the `kid` header;
  - claims `iss` (`${JWT_ISSUER:lms-identity}`), `aud` (`${JWT_AUDIENCE:lms-api}`), `sub` (user UUID), `email`, `roles` (array), `status`, `iat`, `exp` (**15 min**, configurable), `jti`;
  - an injectable `Clock`.
- **Identity checks its own tokens** through the template resource server, which fetches the JWKS from `JWKS_URI`, i.e. from itself. That keeps the template unchanged.
  - In compose it's `http://identity-service:8081/.well-known/jwks.json`; check it.
  - Add a test showing a token issued by `TokenService` is accepted by a decoder built with the template's validators, and rejected after expiry or with a changed signature.
- **Dev key generation:** extend `scripts/lms.ps1 up` so that, if `secrets/jwt_private.pem` doesn't exist, it creates it with a throwaway OpenSSL container (e.g. `docker run --rm -v ${PWD}/secrets:/out alpine/openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out /out/jwt_private.pem`). It prints one line saying so; Windows doesn't come with OpenSSL. Then:
  - mount it into identity-service as a **compose secret**;
  - set `LMS_JWT_PRIVATE_KEY_PATH=/run/secrets/jwt_private.pem`;
  - add the variable to `.env.example`;
  - make sure the file is readable by the container's non-root user.

  Check that `git status` never shows it.

### Task 4: Auth flows (TDD for login and refresh)

**`AuthService`:**
- **Register** (public): always `LEARNER`, `ACTIVE`. Duplicate email → **409 `EMAIL_EXISTS`**, also catching the database unique violation as a fallback. Returns the user, with no tokens. Writes an audit row and an outbox `UserRegistered` event **in the same transaction**.
- **Login:**
  - **Locked** (`locked_until` in the future) → **423 `ACCOUNT_LOCKED`**, with a `Retry-After` header in seconds. Don't check the password.
  - **Wrong password:** increment `failed_login_count`. At **5**, set `locked_until = now + 15 min` and reset the count. Audit `LOGIN_FAILURE` (reason) and, when it happens, `ACCOUNT_LOCKED`.
  - **Unknown email:** same 401, with the dummy BCrypt check.
  - **Inactive account with the correct password:** 403 `ACCOUNT_INACTIVE`.
  - **Success:** reset the count, set `last_login_at`, issue an access token and a refresh token, audit `LOGIN_SUCCESS`.
  - Response: `{ accessToken, tokenType: "Bearer", expiresAt, refreshToken, refreshExpiresAt, user }`. `expiresAt` and `refreshExpiresAt` are epoch milliseconds, the same format as P2's `expiresAt`.
- **Refresh tokens:**
  - The token value is 32 random bytes, Base64URL. **Store only its SHA-256 hash.**
  - **`POST /auth/refresh`** with `{ refreshToken }`: if it's valid, not expired and not revoked, **rotate it**. Revoke the old one (`replaced_by` = the new one), issue a new refresh token in the same `family_id`, plus a new access token with **the current roles and status from the database**.
  - **Reuse** of an already-revoked token → revoke the **whole family**, audit `REFRESH_TOKEN_REUSE`, return 401 `INVALID_REFRESH_TOKEN`.
  - Expired or unknown → 401 `INVALID_REFRESH_TOKEN`.
  - Inactive user → 401, and revoke the family.
- **`POST /auth/logout`** with `{ refreshToken }`: revoke it, return 204. Idempotent: an unknown token also gets 204.
- **TDD evidence** for `AuthService.login` (all branches above) and the refresh rotation and reuse:
  1. red 1: compile failure;
  2. red 2: a stub that throws;
  3. green.

  Save shortened output of each for the report. No separate commits needed.

### Task 5: User and admin API

Paths follow HLD §4.8, plus the admin listing and single-user read the admin screens need.

| Method + path | Who | Notes |
|---|---|---|
| `POST /api/v1/auth/register` | public | 201 + `Location` |
| `POST /api/v1/auth/login` | public | 200; 401, 403, 423 |
| `POST /api/v1/auth/refresh` | public | 200; 401 |
| `POST /api/v1/auth/logout` | public | 204 |
| `GET /api/v1/users/me` | authenticated | current user, read from the DB by the token's `sub` |
| `PATCH /api/v1/users/me` | authenticated | first and last name only |
| `PUT /api/v1/users/me/password` | authenticated | 204. On success, revoke the user's **other** refresh tokens, and audit `PASSWORD_CHANGED` |
| `GET /api/v1/admin/users` | ADMIN | `page`, `size` (default 10, max 100), `search` (name or email contains, case-insensitive), `role`, `status`; sorted by `createdAt`. Returns the template's page shape (`content`, `page`, `size`, `totalElements`, `totalPages`) |
| `GET /api/v1/admin/users/{id}` | ADMIN | 404 if missing |
| `PATCH /api/v1/admin/users/{id}/roles` | ADMIN | body `{ roles: ["TRAINER"] }` replaces the set; non-empty; `CANNOT_MODIFY_SELF`, `LAST_ADMIN` |
| `PATCH /api/v1/admin/users/{id}/status` | ADMIN | body `{ status: "INACTIVE" }`; `CANNOT_MODIFY_SELF`, `LAST_ADMIN`; reactivating also clears any lockout |

- **On any role or status change:**
  1. bump the user's `version`;
  2. **revoke all their refresh tokens**;
  3. write an audit row (`ROLES_CHANGED` with old and new roles, or `USER_DEACTIVATED`/`USER_ACTIVATED`);
  4. write an outbox `UserRolesChanged` or `UserStatusChanged` event;

  all **in one transaction**.
- **User JSON:** `{ id, email, firstName, lastName, roles, status, createdAt, lastLoginAt }`. Never return the password hash, lock fields or tokens.
- **Every endpoint** has Bean Validation, `@PreAuthorize` and OpenAPI annotations: summary, the roles allowed, examples, and every status code it can return.

### Task 6: Audit log

- **`AuditService.record(action, actorId, targetType, targetId, details)`** writes an `audit_log` row (with `trace_id` from the MDC) and a log line on the **`AUDIT`** logger (HLD §4.11). It runs inside the caller's transaction.
- **Actions:** `USER_REGISTERED`, `LOGIN_SUCCESS`, `LOGIN_FAILURE`, `ACCOUNT_LOCKED`, `PASSWORD_CHANGED`, `ROLES_CHANGED`, `USER_DEACTIVATED`, `USER_ACTIVATED`, `REFRESH_TOKEN_REUSE`.
- **Test:** capture the logs from a full register → login → refresh → change-password run and assert that **no password, hash, access token or refresh token** appears.

### Task 7: Events through the outbox

- **Follow course-service's outbox pattern:** write the event to `outbox_event` in the same transaction; a relay publishes unsent rows to Kafka and marks them sent. **Copy its approach into identity's own classes; don't import it** (D-08).
- **Topic and envelope:**
  - topic **`lms.identity.events`**, key `userId`;
  - envelope as in HLD §4.7: `eventId`, `eventType`, `schemaVersion`, `occurredAt`, `traceId`, `payload`;
  - Kafka header `traceparent`.
- **Payloads:**

  | Event | Payload |
  |---|---|
  | `UserRegistered` | `userId`, `email`, `firstName`, `lastName`, `roles` |
  | `UserStatusChanged` | `userId`, `oldStatus`, `newStatus`, `changedBy` |
  | `UserRolesChanged` | `userId`, `oldRoles`, `newRoles`, `changedBy` |

  `UserRolesChanged` isn't in the HLD. Add it: milestone M3 and notifications will use it. Record it in ASSUMPTIONS (Task 8).
- **JSON Schemas** in `contracts/events/identity/`, in the same style as course's `*.v1.schema.json` files.
- **Tests:** a Testcontainers Kafka test where registering a user results in a `UserRegistered` message on the topic with the right key, envelope and payload. Also check that a failed transaction (e.g. a duplicate email) publishes nothing.
- **Kafka settings:** use the same env vars as course-service (`KAFKA_BOOTSTRAP_SERVERS`) and the same on/off switch style, so the plain unit and integration tests can run without Kafka.

### Task 8: Tests, scripts and docs

- **RBAC scenario table** as one parameterized integration test: every endpoint in Task 5 × {anonymous, LEARNER, TRAINER, ADMIN} → expected status. Plus:
  - an expired token → 401;
  - a token signed by a different key → 401;
  - a wrong `aud` → 401;
  - after a role change, the old refresh token → 401;
  - a locked account → 423 with `Retry-After`.
- **`tests/api/identity-flow.ps1`** (PowerShell 5.1), against the gateway at `http://localhost:8080`, using the seed accounts:
  1. register a new user → 201;
  2. log in → tokens;
  3. `/users/me` → 200;
  4. refresh → a new pair, and the old refresh token → 401;
  5. learner1 calling `GET /admin/users` → 403;
  6. admin1 lists users → 200;
  7. admin1 changes a learner's roles → 200, and that learner's old refresh token → 401;
  8. 5 wrong passwords → 423;
  9. `GET /.well-known/jwks.json` on 8081 → a key with `kid`;
  10. **use the access token on another service**: `GET /api/v1/course/info` through the gateway → **200**. This proves the other services accept identity's tokens through JWKS.

  It prints pass/fail per check and exits non-zero on failure. It must leave the seed data usable: use a fresh random email for the register and lockout checks, and **don't lock or change any seed user**. For step 7, register a throwaway learner first and change its roles.
- **Run it for real:** start the stack with `.\scripts\lms.ps1 up` (check that the key is created on the first run), run `tests\api\smoke.ps1` and `tests\api\identity-flow.ps1`, then **stop the stack**.
- **Docs:**
  - **`services/identity-service/README.md`:** endpoints, error codes (`INVALID_CREDENTIALS`, `ACCOUNT_INACTIVE`, `ACCOUNT_LOCKED`, `EMAIL_EXISTS`, `INVALID_CURRENT_PASSWORD`, `INVALID_REFRESH_TOKEN`, `CANNOT_MODIFY_SELF`, `LAST_ADMIN`), demo accounts (link to `SEED_USERS.md`), keys and rotation, and the env vars.
  - **`docs/security/identity.md`**, in plain language Albert can present:
    - the login → token → JWKS → other services flow, step by step;
    - why RS256 and JWKS instead of P2's shared secret (only identity can sign; everyone can verify);
    - refresh rotation and reuse detection;
    - lockout;
    - **what happens on a role change** (refresh tokens revoked; access tokens live ≤15 min until M3), compared with P2's per-request DB check;
    - what's audited and what's never logged.
  - **`docs/ASSUMPTIONS.md`:**
    - D-14: add the token lifetimes, the `kid`, and how keys are stored per environment;
    - **add D-16 "Identity design"**: UUID seed scheme, roles as a set, the role-change trade-off, the `UserRolesChanged` event, the `LMS_DB_*` rename, and first/last name instead of `full_name`.

## Commits

You make these three commits. Albert pushes.

1. `feat(services): LMS_ env prefix, configurable public paths; seed user UUIDs` — after Task 1. Includes this milestone file and `docs/SEED_USERS.md`.
2. `feat(identity): RS256 tokens with JWKS, register/login/refresh/logout, lockout, user and admin API, audit log` — after Task 6.
3. `feat(identity): identity events via outbox, RBAC tests, identity-flow script and docs` — after Task 8.

If a fix is needed for something already committed, put it in the next commit. If the fix comes after commit 3, make one final `fix: ...` commit and say so.

## Acceptance checks

| Check | Expected |
|---|---|
| `.\mvnw.cmd verify` in all 6 services | passes; for identity-service report tests and line/branch %; for the others, just pass/fail |
| `.\scripts\lms.ps1 up` | creates `secrets/jwt_private.pem` the first time; everything healthy |
| `tests\api\smoke.ps1` | passes |
| `tests\api\identity-flow.ps1` | every check passes, **including the identity token accepted by course-service** |
| JWKS | `curl.exe http://localhost:8081/.well-known/jwks.json` shows one RS256 key with a `kid` |
| Token contents | decode one access token (header and payload only, Base64) and show `kid`, `iss`, `aud`, `roles`, `exp − iat = 900` |
| Lockout | the 6th attempt shows 423 + `Retry-After` |
| Secrets | `git status` / `git ls-files` show no `.pem`, `secrets/` or `.env.dev`; the key isn't in the image (`docker history` / inspect) |
| Logs | no password, hash or token in `.\scripts\lms.ps1 logs identity-service` after running the flow |
| `git log --oneline -3` | the 3 commits above |

## Known gotchas

- **Spring Security 7 adds a `FACTOR_BEARER` authority** to bearer tokens (found in M0); compare `ROLE_*` authorities only.
- **Flyway repeatable migrations** (`R__`) run again whenever their checksum changes. That's fine with `ON CONFLICT DO NOTHING`; don't put timestamps or random values in the file.
- **`ddl-auto: validate`** needs every entity column in a migration. Map `jsonb` with `@JdbcTypeCode(SqlTypes.JSON)`, and enums as strings.
- **PEM parsing:** OpenSSL `genpkey` writes PKCS#8 (`BEGIN PRIVATE KEY`), which Java's `PKCS8EncodedKeySpec` reads. `BEGIN RSA PRIVATE KEY` (PKCS#1) does not; reject it with a clear message.
- **Compose secrets** are mounted read-only, owned by root by default. Make sure the non-root user (uid 10001) can read the file (e.g. compose secret `uid`/`mode`), and check it in the running container.
- **Identity fetching its own JWKS:** the first request with a token triggers the fetch. Don't block startup on it.
- **Windows PowerShell 5.1:** `Invoke-RestMethod` throws on 4xx; read the status and body from the exception, like `smoke.ps1` does. `docker run -v` with `${PWD}` needs a full Windows path; test it.
- **Timing-safe login:** keep the dummy BCrypt check for unknown emails. Don't "optimise" it away.

## Final report

Keep it short, in this order:

1. **Check results:** every acceptance check, with real results. If you didn't run a check, say "not run" and why.
2. **Which P2 commit you read** (`git -C ..\P2-T3-LMS log -1 --oneline`), and what you reused vs rewrote.
3. **What you built** in a few bullets, plus **decisions not covered by this file** and why.
4. **TDD evidence:** red 1 / red 2 / green excerpts for login, and for refresh rotation and reuse.
5. **Teammate code touched:** any tests changed by the Task 1 template change. "None" if none.
6. **Commits made:** `git log --oneline`.
7. **PR description** for `module/m1-identity` → `dev`, filled in using the repo's `.github/pull_request_template.md`, with `Closes #11` for P3-ID-001 (check the issue number with `gh issue list --search P3-ID-001` if `gh` works; otherwise leave the number for Albert to fill in).
8. **Merge commit message:** title and description.
9. **Team message** for Discord:
   - pull `dev`;
   - `LMS_DB_*` env var rename;
   - log in through the gateway with the demo accounts (`admin1@lms.test` / `trainer1@lms.test` / `learner1@lms.test`, password `Password123!`) to get a real token for Swagger and Postman;
   - use the seed UUIDs in your own seed data;
   - tokens now carry `roles` as an array and `sub` as a UUID: read the current user id from `sub`.
10. **Explain it simply,** for the presentation:
    - the login-to-other-service token flow;
    - why RS256 and JWKS;
    - refresh rotation and reuse detection;
    - lockout;
    - the role-change trade-off;

    plus **likely instructor questions** with short answers:
    - what happens when a token expires;
    - how a service you've never talked to can trust your token;
    - how passwords are stored;
    - why 423;
    - how you'd rotate keys;
    - why not keep P2's DB check per request.
