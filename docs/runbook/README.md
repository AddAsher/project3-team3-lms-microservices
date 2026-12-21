# Runbooks

How to operate and troubleshoot the LMS: start it, check it, find out why something is red, roll back, and recover,
on a developer machine (dev, dev HA) and in stage and prod-like. Part of P3-DOC-001 (NFR-019).

A runbook says **what to do**: short steps, the command, how to check it worked, what to try if it didn't. Background
(why it is built that way) stays in the docs each runbook links to.

## Conventions

- **Commands are PowerShell, run from the repo root** (Windows PowerShell 5.1 or PowerShell 7):
  `.\scripts\lms.ps1 ...`, `.\tests\api\...`. Mac and Linux use `make` with the same words where a target exists
  (`make up ENV=stage`, `make logs NAME=identity-service`); the runbooks give both where they differ. `docker exec`
  commands work in both shells.
- **Each step names its environment**: dev, dev HA (`up -Ha`), stage or prod-like. Only one runs at a time, and
  every `lms.ps1` command except `up` finds the running one by itself ([platform runbook](platform.md#start-stop-status-logs-reset)).
- **Never a secret value in a runbook.** Say where it lives (`secrets\prod-like\bootstrap_admin_password`), never
  what it is.
- **Never edit a database by hand in stage or prod-like.** Use the service's API or a backup restore.

## Services

Ports are dev's (normal mode). In dev HA mode the four replicated services (gateway, identity, course,
enrolment-assessment) are not published on the host; in stage and prod-like only the edge is (8080 redirects,
**8443** API, **5443** web). Then use `docker exec <container> curl -s localhost:<port>/actuator/health/readiness`.

| Service | Owner | Port(s) | Health (no token) | Runbook |
|---|---|---|---|---|
| Platform: config-server, Postgres, Kafka, Redis, HA/TLS edge, scripts, CD | M1 Albert | 8888, 5432 (`POSTGRES_HOST_PORT`), 9094, 6379 (all on 127.0.0.1); edge 8080, 8443, 5443 | http://localhost:8888/actuator/health/readiness | [platform.md](platform.md) |
| api-gateway | M1 Albert | 8080; actuator 8090 (internal only) | `docker exec lms-api-gateway-1 curl -s localhost:8090/actuator/health/readiness` | [api-gateway.md](api-gateway.md) |
| identity-service | M1 Albert | 8081 | http://localhost:8081/actuator/health/readiness | [identity-service.md](identity-service.md) |
| course-service | M2 Tushar | 8082 | http://localhost:8082/actuator/health/readiness | pending (M2 Tushar) |
| content-service | M3 Orestes | 8083 | http://localhost:8083/actuator/health/readiness | [content-service.md](content-service.md) |
| enrolment-assessment-service | M4 Dennis | 8084 | http://localhost:8084/actuator/health/readiness | pending (M4 Dennis) |
| review-service | M5 Vera | 8085 | http://localhost:8085/actuator/health/readiness | pending (M5 Vera) |
| notification-reporting-service | M6 Mike | 8086 | http://localhost:8086/actuator/health/readiness | [notification-reporting-service.md](notification-reporting-service.md) |
| web (the frontend) | M1 Albert (container, shared layer); module pages: each module's owner | 5173 (stage, prod-like: 5443) | `curl.exe -sI http://localhost:5173` (`Server: nginx` is the container) | [platform.md, The web app](platform.md#the-web-app) |

What each service does and its API: the README in its folder (`services/<name>/README.md`,
`platform/<name>/README.md`, `frontend/README.md`).

## Where to look first

Start from what you see. A gateway answer carries **`X-Rejected-By: api-gateway`**; an answer from a service doesn't.
In PowerShell: `curl.exe -si <url> -H "Authorization: Bearer $token"` shows the headers.

| Symptom | Likely cause | Go to |
|---|---|---|
| **401 `UNAUTHORIZED`** from the gateway | No `Authorization: Bearer` header | [api-gateway: 401](api-gateway.md#401-unauthorized-invalid_token-token_revoked) |
| **401 `INVALID_TOKEN`** from the gateway | Expired (15 min), not a JWT, wrong issuer/audience, or signed with a key identity no longer has (key changed, `reset`) | [api-gateway: 401](api-gateway.md#401-unauthorized-invalid_token-token_revoked), [platform: JWT key](platform.md#jwt-signing-key) |
| **401 `TOKEN_REVOKED`**, the web app says "Your access was changed" | An admin changed the user's roles or status after the token was issued. Expected: sign in again | [api-gateway: revocation](api-gateway.md#401-unauthorized-invalid_token-token_revoked) |
| **401 `INVALID_CREDENTIALS`** on sign-in (no `X-Rejected-By`) | Wrong password or unknown email (same answer for both) | [identity-service: sign-in](identity-service.md#sign-in-fails-401-403-423) |
| **401 `INVALID_REFRESH_TOKEN`**, "Your session expired" | Refresh token used twice (duplicated tab, replay: the whole family is revoked), expired, logged out, or the user was deactivated | [identity-service: refresh](identity-service.md#refresh-fails-and-the-user-is-signed-out) |
| **403 `FORBIDDEN`** with `X-Rejected-By` | The gateway's role rules: this role may not call this path | [api-gateway: 403](api-gateway.md#403-forbidden) |
| **403** without `X-Rejected-By` (e.g. `NOT_COURSE_OWNER`, `ACTIVE_ENROLLMENT_REQUIRED`, `ACCOUNT_INACTIVE`) | The service's own rule said no | That service's runbook ([content](content-service.md#common-problems); identity: [sign-in](identity-service.md#sign-in-fails-401-403-423)) |
| **423 `ACCOUNT_LOCKED`** | 5 wrong passwords in a row: locked 15 min (`Retry-After`) | [identity-service: unlock](identity-service.md#sign-in-fails-401-403-423) |
| **429 `RATE_LIMITED`** | Over 100 requests/min per user, or 20 sign-ins/min per IP. In dev, often the API or Cypress tests | [api-gateway: 429](api-gateway.md#429-rate_limited), [platform: rate limits in tests](platform.md#rate-limits-in-tests) |
| **503** with `X-Rejected-By`, "The service is not available" | The target service is down or restarting | [api-gateway: 503](api-gateway.md#503-and-504), then that service's runbook |
| **503** with `X-Rejected-By`, "Sign-in can't be checked right now" | The gateway can't fetch identity's keys (JWKS) | [api-gateway: 503](api-gateway.md#503-and-504), [identity-service](identity-service.md#health-and-logs) |
| **503** without `X-Rejected-By` | The service answered 503 itself, usually "Token not checked, the identity service's keys are unavailable" in its log | [identity-service](identity-service.md#health-and-logs), then the service's runbook |
| **Enrolment stuck in `PENDING`** | The saga: Kafka down, course-service's `course-validation` or enrolment-assessment's `enrolment-saga` consumer behind or down | [platform: Kafka checks](platform.md#kafka-postgres-and-redis-checks), enrolment-assessment runbook: pending (M4 Dennis), course-service runbook: pending (M2 Tushar) |
| **An event doesn't arrive** at another service | Sender's outbox not publishing (Kafka down), consumer lag, or the message went to `<topic>.DLT` | [platform: Kafka checks](platform.md#kafka-postgres-and-redis-checks), [content-service](content-service.md#checks-in-the-database-and-kafka) (the same checks work for every service), [identity-service: outbox](identity-service.md#events-dont-go-out-outbox) |
| **A service restart-loops** with a Flyway error in its log | A merged migration was edited or renumbered (checksum), or an older image on a newer database ("Detected applied migration not resolved locally") | [platform: Flyway](platform.md#a-service-restart-loops-on-a-flyway-error) |
| **The web app says "Your access was changed"** | 401 `TOKEN_REVOKED` (above) | sign in again |
| **The web app doesn't load, or every call fails** | CORS (wrong origin: only `http://localhost:5173` in dev, `https://localhost:5443` in stage and prod-like), `/config.js` points at the wrong API, port 5173 held by both the container and `npm run dev`, or the stage certificate not accepted for 8443 | [platform: the web app](platform.md#the-web-app), [the certificate](platform.md#the-self-signed-certificate) |
| **CI or Security red with no code change** | Maven Central 429, Trivy DB download failure (transient), or a new CVE (needs a real fix) | [platform: CI and Security](platform.md#ci-or-security-red-with-no-code-change) |
| **A CD deploy is red** | Smoke test failed (or a container never got healthy) → the rollback ran. Or the runner is off, or a pull failed | [platform: CD](platform.md#a-deploy-is-red), [CD.md](../CD.md#rollback) |
| **Containers exit with code 137** | Docker Desktop out of memory | [platform: common problems](platform.md#common-local-problems) |

## How to add a service runbook

For M2-M6, one PR from your module branch:

1. Copy the structure of [`content-service.md`](content-service.md) to `docs/runbook/<your-service>.md`.
2. Keep these sections (leave one out only if it really doesn't apply, and say why in one line):
   - **At a glance**: container name(s), port, health URL, database and user, Kafka topics in and out (with the
     `.DLT`s), what it needs to run;
   - **Start, stop, restart**: the `lms.ps1` and `make` commands for your service;
   - **Logs**: the command, and a table of the log lines you know with what they mean and what to do;
   - **Checks in the database and Kafka**: read-only queries (outbox waiting, your key tables), your consumer
     group's lag, how to read your dead letters;
   - **Common problems**: symptom → cause → fix, including your error codes;
   - **Rollback** (code: run the previous image; the database only goes forward) and **Replica kill** (what happens
     when your container dies; HA: whether it runs twice);
   - **Drill results**: what you actually ran, on which stack and date, and what came out.
3. **Run every command** on the dev stack before you write it down. Read-only commands only in stage and prod-like.
4. No passwords, tokens or keys in the page: name the file or variable instead.
5. Link to your service README for the API; don't copy it.
6. **In the same PR**, replace "pending (M#)" in the [Services](#services) table and in [Where to look first](#where-to-look-first)
   with the link to your page.
