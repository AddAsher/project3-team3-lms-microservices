# Runbook: identity-service

Part of the team runbook (P3-DOC-001; index: [README.md](README.md)). Owner: M1 Albert. What the service does and
its API are in [`services/identity-service/README.md`](../../services/identity-service/README.md); how sign-in and
tokens work, in plain language, in [`docs/security/identity.md`](../security/identity.md). This page is about running
it.

Commands are PowerShell from the repo root; Mac and Linux use `make` with the same words. Every command was run on
the dev stack. Read-only commands only in stage and prod-like.

## At a glance

| | |
|---|---|
| Owns | users, roles, status, password hashes, lockout, refresh tokens (hashed), the audit log, the JWT signing key and its public JWKS |
| Container | `lms-identity-service-1`; two copies (`-1`, `-2`) in dev HA and prod-like |
| Port | `8081` in dev normal mode; through the gateway, `/api/v1/auth/**`, `/api/v1/users/**`, `/api/v1/admin/users/**`, `/api/v1/identity/**` |
| Health | http://localhost:8081/actuator/health/readiness (no token; includes the database). Not published (HA, stage, prod-like): `docker exec lms-identity-service-1 curl -s localhost:8081/actuator/health/readiness` |
| JWKS | http://localhost:8081/.well-known/jwks.json (public, `Cache-Control: max-age=300`) |
| Database | `identity_db`, user `identity_user`, in `lms-postgres-1` |
| Writes to Kafka | `lms.identity.events` (`UserRegistered`, `UserStatusChanged`, `UserRolesChanged`), through the `outbox_event` table; read by the gateway (group `api-gateway`, token revocation) |
| Reads from Kafka | nothing |
| Needs | Postgres, Kafka (only for publishing: sign-in works without it), config-server (optional), its JWT key ([platform runbook](platform.md#jwt-signing-key)) |
| Key endpoints | `POST /api/v1/auth/register`, `/login`, `/refresh`, `/logout`; `GET/PATCH /api/v1/users/me`; `PUT /api/v1/users/me/password`; admin: `GET /api/v1/admin/users`, `PATCH .../{id}/roles`, `PATCH .../{id}/status` ([full table](../../services/identity-service/README.md#endpoints)) |
| Policy | 5 wrong passwords lock the account for 15 minutes; access tokens last 15 minutes, refresh tokens 7 days and work once |

## Start, stop, restart

| What | Windows | Mac / Linux |
|---|---|---|
| Restart identity-service only (all copies) | `.\scripts\lms.ps1 restart identity-service` | `make restart NAME=identity-service` |
| Build and start new code | `.\scripts\lms.ps1 rebuild identity-service` | `make rebuild NAME=identity-service` |
| The whole stack | [platform runbook](platform.md#start-stop-status-logs-reset) | |

While identity-service is down, nobody can sign in or refresh. Tokens already issued keep working for up to 5
minutes: the gateway and the services check them with the public key they cached. After that the gateway answers
503 "Sign-in can't be checked right now". In HA mode the other copy carries on.

## Health and logs

```powershell
curl.exe -s http://localhost:8081/actuator/health/readiness
.\scripts\lms.ps1 logs identity-service
```

`{"status":"UP"}` means ready. Without the tool: `docker logs -f --tail 200 lms-identity-service-1`. Stage and
prod-like log JSON, one object per line ([ENVIRONMENTS.md, Logs](../ENVIRONMENTS.md#logs)).

| Log line | Meaning | Action |
|---|---|---|
| `JWT signing key loaded from /run/secrets/jwt_private.pem (kid ...)` | Start-up: the key and its `kid` | Compare the kid with a failing token's ([below](#tokens-are-refused-everywhere-jwks-or-key-mismatch)) |
| `... using a temporary in-memory RSA key ...` | No key file (dev outside compose only) | Tokens die with the restart. In compose this never happens; outside dev the service refuses to start instead |
| Refuses to start, naming `LMS_JWT_PRIVATE_KEY_PATH` or a PKCS#1 key | Stage or prod-like without a valid key | Check `secrets\<env>\jwt_private.pem` exists and is `BEGIN PRIVATE KEY` (PKCS#8); `lms.ps1 up` makes one if it is missing |
| `Bootstrap admin ... created` / `an active admin exists, nothing to do` | prod-like start-up | None |
| Refuses to start, naming a `bootstrap_admin_*` secret | prod-like, no admin yet and that secret missing or its password breaks the sign-up rules | Check `secrets\prod-like\bootstrap_admin_email` and `bootstrap_admin_password` exist ([ENVIRONMENTS.md](../ENVIRONMENTS.md#prod-like-the-bootstrap-admin)) |
| `Unexpected error occurred in scheduled task` with a Kafka timeout | The outbox relay couldn't publish | [Events don't go out](#events-dont-go-out-outbox) |
| `Unhandled error on ...` | A bug: the caller got 500 | Read the stack trace under it; tell M1 |
| a line on the `AUDIT` logger | Every sign-in, failure, lock, role or status change, password change, refresh-token reuse | None; the same rows are in `audit_log` |

Passwords, hashes and tokens never appear in these logs (a test checks it). If you ever see one, treat it as leaked
and report it.

## Checks in the database

Read-only, dev shown (stage and prod-like: same container and names).

```powershell
# Events waiting to leave (0, or a few for a second):
docker exec lms-postgres-1 psql -U identity_user -d identity_db -Atc "select count(*) from outbox_event where published_at is null"
# Accounts locked right now:
docker exec lms-postgres-1 psql -U identity_user -d identity_db -Atc "select email, failed_login_count, locked_until from users where locked_until > now()"
# The last sign-in failures and refresh-token reuses (details hold the email and reason, never a password):
docker exec lms-postgres-1 psql -U identity_user -d identity_db -Atc "select created_at, action, details from audit_log where action in ('LOGIN_FAILURE','ACCOUNT_LOCKED','REFRESH_TOKEN_REUSE') order by created_at desc limit 10"
```

## Common problems

### Sign-in fails (401, 403, 423)

These come from identity-service itself: no `X-Rejected-By` header.

| Answer | Cause | What to do |
|---|---|---|
| 401 `INVALID_CREDENTIALS` | Wrong password, or no account with that email. The same answer and time for both, on purpose | Check the email; the audit query above shows the reason (`UNKNOWN_EMAIL` or `BAD_PASSWORD` with `failedCount`) |
| 403 `ACCOUNT_INACTIVE` | Correct password, but an admin deactivated the account | An admin activates it (below) |
| 423 `ACCOUNT_LOCKED` + `Retry-After` | 5 wrong passwords in a row; locked 15 minutes. The password isn't even checked while locked | Wait, or unlock (below) |
| 429 `RATE_LIMITED` **with** `X-Rejected-By` | The gateway: more than 20 sign-ins a minute from one IP | Wait `Retry-After` seconds ([api-gateway.md](api-gateway.md#429-rate_limited)) |

**To unlock an account:**

1. **Wait**: the lock ends by itself `Retry-After` seconds later (at most 15 minutes). A correct sign-in after that
   resets the counter.
2. **Or an admin deactivates and then activates the user**: in the web app as an admin, **Users** (`/admin/users`)
   → **Deactivate**, then **Activate**; or `PATCH /api/v1/admin/users/{id}/status` with `{"status":"INACTIVE"}`, then
   `{"status":"ACTIVE"}`. Activating clears the lock. Setting `ACTIVE` on an account that is already active changes
   nothing, so both steps are needed. Side effects: the user is signed out (their refresh tokens are revoked and the
   gateway rejects their current token), and the audit log shows `USER_DEACTIVATED` and `USER_ACTIVATED`.
3. **Never edit `users` by hand in stage or prod-like.** In dev, don't lock seed users at all: test with a throwaway
   user ([FRONTEND.md](../FRONTEND.md#1-running-it)); `reset` brings the seed back.

### Refresh fails and the user is signed out

401 `INVALID_REFRESH_TOKEN`; the web app says "Your session expired".

| Cause | How to tell |
|---|---|
| **Reuse:** a refresh token that was already swapped was used again. identity-service revokes the **whole family** (every token from that sign-in): the real user and whoever replayed it must sign in again | A `REFRESH_TOKEN_REUSE` row in `audit_log` (query above). In the web app this is almost always a **duplicated browser tab**: both tabs held the same refresh token ([FRONTEND.md, Known limits](../FRONTEND.md#10-known-limits)) |
| Expired (7 days), logged out, or the user changed their password (other sessions are signed out) | `PASSWORD_CHANGED` in the audit log |
| An admin changed the user's roles or status (all refresh tokens revoked) | `ROLES_CHANGED`, `USER_DEACTIVATED` in the audit log |
| The user is inactive | `status` in the admin user list |

Nothing to repair: the user signs in again. Repeated reuse for one user from different places can mean a stolen
token: change that user's password.

### Events don't go out (outbox)

Role and status changes must reach the gateway (token revocation) through `lms.identity.events`.

1. Run the outbox query above. **Rows waiting** that don't go down: the relay can't publish.
   - Kafka down or unreachable: `.\scripts\lms.ps1 ps` (is `lms-kafka-1` healthy?), and the relay's error in
     `.\scripts\lms.ps1 logs identity-service`. Fix Kafka; the rows leave by themselves, oldest first, within a
     second or two (the relay runs every second, one copy at a time thanks to a Postgres lock).
   - Kafka is fine but rows still wait: read the log for the exception and tell M1.
2. **No rows waiting**, but the gateway didn't revoke: the event went out. Check the gateway's side
   ([api-gateway.md, revocation](api-gateway.md#401-unauthorized-invalid_token-token_revoked)): consumer group
   `api-gateway` lag, and Redis.

While events wait, sign-in, refresh and the admin API keep working; only the gateway's instant revocation is late
(old tokens still expire within 15 minutes).

### Tokens are refused everywhere (JWKS or key mismatch)

401 `INVALID_TOKEN` from the gateway for a freshly issued token, or 503 because keys can't be fetched.

1. Is identity-service up? (health above). If not: start it; within 5 minutes cached keys still work.
2. Compare the token's `kid` with the JWKS:
   ```powershell
   # $token = the access token (from the login answer, or the browser's dev tools)
   $h = $token.Split('.')[0].Replace('-', '+').Replace('_', '/'); $h += '=' * ((4 - $h.Length % 4) % 4)
   [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($h))     # {"kid":"...","alg":"RS256"}
   (Invoke-RestMethod http://localhost:8081/.well-known/jwks.json).keys.kid
   ```
   (HA, stage, prod-like: `docker exec lms-identity-service-1 curl -s localhost:8081/.well-known/jwks.json`.)
   - **Different kids:** the token was signed with a key identity no longer has (the key file was replaced, or a
     token from another environment). Sign in again.
   - **In HA, two copies with different kids** in their start-up logs: they read different key files. That can't
     happen through `lms.ps1` (one secret for both); restart both with `.\scripts\lms.ps1 restart identity-service`.
3. Expired tokens are the most common cause: access tokens last 15 minutes. The web app refreshes by itself; an API
   client signs in again.

Rotating the key on purpose: [platform runbook, JWT signing key](platform.md#jwt-signing-key).

## Seed users and the bootstrap admin

- **dev and stage** load 27 demo users (`admin1@lms.test`, `trainer1@lms.test`, `learner1@lms.test`, ...); the list
  and the password are in [`docs/SEED_USERS.md`](../SEED_USERS.md). Never change or lock them: register a
  throwaway user to test with. `.\scripts\lms.ps1 reset` then `up` brings them back.
- **prod-like** has no seed. On start-up identity-service creates **one admin** (`admin@lms.local`) only if no
  active admin exists, from `secrets\prod-like\bootstrap_admin_email` and `bootstrap_admin_password`. The password
  is printed once by `lms.ps1`; after that, read the file (on the CD runner: under `%USERPROFILE%\lms-deploy\`).
  Change it in the app after the first sign-in.
- **The last admin** can't be deactivated or lose the ADMIN role (409 `LAST_ADMIN`), and an admin can't change their
  own roles or status (400 `CANNOT_MODIFY_SELF`).

## Rollback

As for every service: run the previous image, never roll the database back by hand
([platform runbook, Rollback](platform.md#rollback)). identity-service has two migrations (`V1`, `V2`) and the dev
seed (`R__seed_users.sql`, dev and stage only). An image from before a future migration starts on the newer schema
only with `-Rollback` (compose.rollback.yml).

Back up before a risky change in stage or prod-like: `.\scripts\lms.ps1 backup` (all six databases;
[platform runbook](platform.md#backup-and-restore)).

## Replica kill

- **Normal mode (one copy):** if it dies, sign-in and refresh fail until Docker restarts it (`restart:
  unless-stopped`); other pages keep working for up to 5 minutes on cached keys. Try it like a crash:
  `docker exec lms-identity-service-1 kill 1`, then poll the health URL.
- **dev HA and prod-like (two copies):** the HA drill kills one copy under load with 0 failed requests
  ([HA.md, Drill results](../HA.md#drill-results)). Only one copy publishes the outbox at a time (Postgres advisory
  lock, `IdentityOutboxTwoRelaysTest`), and two copies starting together create the bootstrap admin once.
  By hand: `docker kill lms-identity-service-1`, then `docker start lms-identity-service-1` (`docker kill` is a manual
  stop: Docker doesn't restart it, [platform runbook](platform.md#ha-mode-and-replica-kill)).

## Checks

| Check | Command | Where |
|---|---|---|
| Sign-up, sign-in, refresh and reuse, lockout (423), admin API, JWKS, the token on another service | `.\tests\api\identity-flow.ps1` | dev, dev HA; stage with `-BaseUrl https://localhost:8443 -SkipCertificateCheck` |
| Sign-in through the gateway in any environment | `.\tests\api\smoke.ps1` (prod-like: registers a throwaway learner) | all |
| Unit and integration tests, 95% coverage | `cd services\identity-service; .\mvnw.cmd verify` | your machine (Docker running) |
