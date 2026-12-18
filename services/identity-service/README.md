# identity-service

**Owns:** users, roles, user_roles, refresh_tokens, audit_log, outbox_event (HLD §3.3). Issues the RS256 access tokens every service accepts and publishes the public keys (JWKS). Publishes UserRegistered, UserStatusChanged and UserRolesChanged on `lms.identity.events`.

| | |
|---|---|
| Port | `8081` |
| Database | `identity_db`, user `identity_user` (Flyway migrations in `src/main/resources/db/migration`) |
| Package root | `com.syskan.lms.identity` |
| Swagger UI | http://localhost:8081/swagger-ui.html |

Built from the service template. Read [`docs/SERVICE_TEMPLATE.md`](../../docs/SERVICE_TEMPLATE.md) before adding code. How the tokens work, in plain language: [`docs/security/identity.md`](../../docs/security/identity.md).

## Run locally

You need JDK 21 or 25. Run these from `services\identity-service`.

**Option A: with a throwaway Postgres in Docker** (no local database needed; Docker Desktop must be running):

```powershell
.\mvnw.cmd spring-boot:test-run
```

**Option B: against your own Postgres** (database `identity_db`, user `identity_user`):

```powershell
$env:LMS_DB_PASSWORD = "<identity_user password>"
.\mvnw.cmd spring-boot:run
```

The config server is optional: if nothing answers on port 8888 the service starts with its local defaults.

Outside compose there is usually no key file: the service then signs with a **temporary in-memory key** and logs a warning (dev or no profile only). Tokens stop working when it restarts. With no broker on `localhost:9092`, set `LMS_IDENTITY_KAFKA_ENABLED=false` to keep the relay quiet; events wait in `outbox_event`.

## Environment variables

| Variable | Default | What |
|---|---|---|
| `SERVER_PORT` | `8081` | |
| `LMS_DB_URL` | `jdbc:postgresql://localhost:5432/identity_db` | |
| `LMS_DB_USERNAME` | `identity_user` | |
| `LMS_DB_PASSWORD` | none (required) | |
| `CONFIG_SERVER_URL` | `http://localhost:8888` | |
| `JWKS_URI` | `http://localhost:8081/.well-known/jwks.json` | identity checks its own tokens through its own JWKS, like every other service |
| `JWT_ISSUER` / `JWT_AUDIENCE` | `lms-identity` / `lms-api` | written into tokens and checked on every request (ASSUMPTIONS D-14) |
| `LMS_JWT_PRIVATE_KEY_PATH` | none | RS256 private key, PKCS#8 PEM. compose: `/run/secrets/jwt_private.pem` |
| `LMS_JWT_PREVIOUS_PUBLIC_KEY_PATH` | none | optional previous public key (X.509 PEM), published during a key change |
| `KAFKA_BOOTSTRAP_SERVERS` | `localhost:9092` | compose: `kafka:9092` |
| `LMS_IDENTITY_KAFKA_ENABLED` | `true` | `false` stops the outbox relay (the test profile does this) |
| `OTLP_TRACING_ENABLED` | `false` | |
| `LMS_BOOTSTRAP_ADMIN_EMAIL` / `LMS_BOOTSTRAP_ADMIN_PASSWORD` | none | the first admin, created only when no active admin exists (see Demo accounts); prod-like: docker secrets |

Login policy, in `application.yml` (`lms.auth.*`, `lms.jwt.access-token-ttl`): 5 failed logins lock the account for 15 minutes; access tokens last 15 minutes, refresh tokens 7 days.

## Demo accounts

dev, test and stage load the 27 P2 demo users, password `Password123!` (`admin1@lms.test`, `trainer1@lms.test`, `learner1@lms.test`, ...). The list, their fixed UUIDs and how teammates use them: [`docs/SEED_USERS.md`](../../docs/SEED_USERS.md).

They live in `src/main/resources/db/seed/dev/R__seed_users.sql`, which Flyway loads only where `spring.flyway.locations` adds `classpath:db/seed/dev`: `config-repo/identity-service-dev.yml`, `identity-service-stage.yml` and `application-test.yml`. **Prod never loads it.** The roles themselves (ADMIN, TRAINER, LEARNER) are reference data in migration `V2` and exist everywhere.

**Bootstrap admin (prod, ME7):** at startup `BootstrapAdminRunner` creates one ADMIN **only if no active admin exists**, from `LMS_BOOTSTRAP_ADMIN_EMAIL` and `LMS_BOOTSTRAP_ADMIN_PASSWORD` (`lms.bootstrap-admin.*`; in prod-like docker secrets read through the config tree, made and printed once by `lms.ps1`). A Postgres advisory lock makes two replicas create it once. It is audited as `USER_REGISTERED` with `actor: system` and published as `UserRegistered`. Under the `prod` profile a missing secret with no admin stops the startup; a password that breaks the sign-up rules always does. Elsewhere, without the secrets, nothing happens. [`docs/ENVIRONMENTS.md`](../../docs/ENVIRONMENTS.md), ASSUMPTIONS D-22.

## Endpoints

Every error body is the template's `ErrorResponse`. Swagger UI shows examples for each status code.

| Method | Path | Who | Success | Errors |
|---|---|---|---|---|
| POST | `/api/v1/auth/register` | public | 201 + `Location`, the user (always an active LEARNER, no tokens) | 400, 409 `EMAIL_EXISTS` |
| POST | `/api/v1/auth/login` | public | 200 `{accessToken, tokenType, expiresAt, refreshToken, refreshExpiresAt, user}` (expiries in epoch ms) | 400, 401 `INVALID_CREDENTIALS`, 403 `ACCOUNT_INACTIVE`, 423 `ACCOUNT_LOCKED` + `Retry-After` |
| POST | `/api/v1/auth/refresh` | public (body `{refreshToken}`) | 200, same shape as login; the old refresh token stops working | 400, 401 `INVALID_REFRESH_TOKEN` |
| POST | `/api/v1/auth/logout` | public (body `{refreshToken}`) | 204, also for an unknown token | 400 |
| GET | `/.well-known/jwks.json` | public | 200 JWK set, `Cache-Control: max-age=300` | |
| GET | `/api/v1/users/me` | any role | 200 the caller, read from the database by the token's `sub` | 401, 403, 404 |
| PATCH | `/api/v1/users/me` | any role | 200, body `{firstName, lastName}` | 400, 401, 403, 404 |
| PUT | `/api/v1/users/me/password` | any role | 204; the caller's **other** sessions are signed out | 400 `INVALID_CURRENT_PASSWORD` or `VALIDATION_FAILED`, 401, 403, 404 |
| GET | `/api/v1/admin/users` | ADMIN | 200 page `{content, page, size, totalElements, totalPages}`; `page`, `size` (10, max 100), `search`, `role`, `status`; oldest first | 400, 401, 403 |
| GET | `/api/v1/admin/users/{id}` | ADMIN | 200 | 400, 401, 403, 404 |
| PATCH | `/api/v1/admin/users/{id}/roles` | ADMIN | 200, body `{roles: ["TRAINER"]}` replaces the whole set | 400 `CANNOT_MODIFY_SELF`, 401, 403, 404, 409 `LAST_ADMIN` |
| PATCH | `/api/v1/admin/users/{id}/status` | ADMIN | 200, body `{status: "INACTIVE"}`; `ACTIVE` also clears a lockout | 400 `CANNOT_MODIFY_SELF`, 401, 403, 404, 409 `LAST_ADMIN` |
| GET | `/api/v1/identity/info` | any valid token | Service name, version and active profiles | 401 |
| GET | `/actuator/health/readiness`, `/actuator/health/liveness` | public | Probes (readiness includes the database) | |
| GET | `/actuator/prometheus` | public | Metrics (the actuator exposes only health and prometheus, P3-SEC-001) | |
| GET | `/swagger-ui.html`, `/v3/api-docs` | public | API docs | |

A user is `{id, email, firstName, lastName, roles, status, createdAt, lastLoginAt}`. The password hash, lockout fields and tokens are never returned.

A role or status change bumps the user's `version`, revokes all their refresh tokens, writes an audit row and an outbox event, in one transaction. The user's current access token keeps working until it expires (at most 15 minutes); see [the security doc](../../docs/security/identity.md#what-happens-when-an-admin-changes-someones-roles).

## Error codes

Besides the template's (`VALIDATION_FAILED`, `MALFORMED_REQUEST`, `INVALID_PARAMETER`, `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `CONCURRENT_MODIFICATION`, ...):

| Code | Status | When |
|---|---|---|
| `INVALID_CREDENTIALS` | 401 | Wrong password, or no account with that email. Same answer and about the same time for both, so emails can't be probed. |
| `ACCOUNT_INACTIVE` | 403 | Correct password, but an admin deactivated the account. |
| `ACCOUNT_LOCKED` | 423 | 5 wrong passwords in a row. `Retry-After` says how many seconds are left of the 15-minute lock. The password isn't checked while locked. |
| `EMAIL_EXISTS` | 409 | Register with an email that already has an account (case is ignored). |
| `INVALID_CURRENT_PASSWORD` | 400 | Password change with a wrong current password (400, not 401, so a frontend doesn't log the user out). `fieldErrors` names `currentPassword`. |
| `INVALID_REFRESH_TOKEN` | 401 | Refresh token unknown, expired, logged out, already used, or its user is inactive. |
| `CANNOT_MODIFY_SELF` | 400 | An admin changing their own roles or status. |
| `LAST_ADMIN` | 409 | The change would leave no active ADMIN. |

## Keys

Tokens are signed with an RSA private key that only identity-service has. Everyone else verifies with the public key from `/.well-known/jwks.json`.

- **Format:** PKCS#8 PEM (`-----BEGIN PRIVATE KEY-----`), what `openssl genpkey` writes. A PKCS#1 key (`BEGIN RSA PRIVATE KEY`) is refused at startup with the command to convert it.
- **`kid`:** the RFC 7638 thumbprint of the public key. The same key always has the same `kid`.
- **Dev (compose):** `.\scripts\lms.ps1 up` (or `make up`) creates `secrets/jwt_private.pem` the first time with a throwaway `alpine/openssl` container, and compose mounts it read-only as the secret `/run/secrets/jwt_private.pem`. `secrets/` is git-ignored and the key is never copied into the image. To start over with a new key, delete the file and run `up` again (everyone has to log in again).
- **Dev outside compose, and tests:** no key file, so a temporary key is generated in memory (dev logs a warning).
- **Stage and prod:** the service **refuses to start** without `LMS_JWT_PRIVATE_KEY_PATH` pointing at a real key, mounted from that environment's secret store. In stage and prod-like (compose) that is the docker secret `jwt_private.pem` from `secrets/<env>/`, made by `lms.ps1` on first use.

### Changing the key (rotation)

Access tokens live 15 minutes and services cache the JWKS for up to 5 minutes, so a key change needs a 20-minute overlap:

1. Save the current public key: `openssl pkey -in jwt_private.pem -pubout -out jwt_previous_public.pem`.
2. Generate the new private key: `openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out jwt_private.pem`.
3. Mount both as secrets, set `LMS_JWT_PREVIOUS_PUBLIC_KEY_PATH` to the previous public key, restart identity-service. New tokens carry the new `kid`; the JWKS lists the new key first and the old one second, so tokens signed before the change still verify.
4. After 20 minutes, remove the previous key and the variable, and restart. Old tokens have expired by then.

Refresh tokens are random values stored as hashes in the database, not JWTs, so a key change doesn't affect them.

## Events

The outbox relay (`IdentityOutboxRelay`, same approach as course-service) publishes to `lms.identity.events`, key = user id, with the HLD §4.7 envelope `{eventId, eventType, schemaVersion, occurredAt, traceId, payload}` and a `traceparent` header. At least once: consumers dedupe on `eventId`. Schemas: [`contracts/events/identity/`](../../contracts/events/identity/).

| Event | When | Payload |
|---|---|---|
| `UserRegistered` | sign-up | `userId`, `email`, `firstName`, `lastName`, `roles` |
| `UserStatusChanged` | admin activates or deactivates | `userId`, `oldStatus`, `newStatus`, `changedBy` |
| `UserRolesChanged` | admin changes roles (added to the HLD list: ASSUMPTIONS D-16) | `userId`, `oldRoles`, `newRoles`, `changedBy` |

## Audit

`audit_log` gets a row, and the `AUDIT` logger a line, for `USER_REGISTERED`, `LOGIN_SUCCESS`, `LOGIN_FAILURE` (with the reason), `ACCOUNT_LOCKED`, `PASSWORD_CHANGED`, `ROLES_CHANGED`, `USER_DEACTIVATED`, `USER_ACTIVATED` and `REFRESH_TOKEN_REUSE`, each with the trace id. Details hold ids, emails, roles and reasons only; a detail named like a password, hash, token or secret is refused in code. A test runs a whole session and checks that no password, hash or token reaches the logs.

## Tests and coverage

Docker Desktop must be running (integration tests start a real Postgres with Testcontainers; the Kafka test uses an embedded broker, like course-service).

```powershell
.\mvnw.cmd verify
```

The build fails if line or branch coverage drops below 95%. Open the report at `target\site\jacoco\index.html`.

Against the running stack, from the repo root:

```powershell
.\tests\api\identity-flow.ps1
```

## Docker

```powershell
docker build -t lms/identity-service:dev .
```

The image runs as a non-root user (uid 10001) and has a healthcheck on `/actuator/health/readiness`. It contains no key.
