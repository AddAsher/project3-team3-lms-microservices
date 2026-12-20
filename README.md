# P3 — LMS Microservices

[![CI](https://github.com/AddAsher/project3-team3-lms-microservices/actions/workflows/ci.yml/badge.svg?branch=dev)](https://github.com/AddAsher/project3-team3-lms-microservices/actions/workflows/ci.yml?query=branch%3Adev)
[![Security](https://github.com/AddAsher/project3-team3-lms-microservices/actions/workflows/security.yml/badge.svg?branch=dev)](https://github.com/AddAsher/project3-team3-lms-microservices/actions/workflows/security.yml?query=branch%3Adev)
[![Images](https://github.com/AddAsher/project3-team3-lms-microservices/actions/workflows/images.yml/badge.svg?branch=dev)](https://github.com/AddAsher/project3-team3-lms-microservices/actions/workflows/images.yml?query=branch%3Adev)
[![CD](https://github.com/AddAsher/project3-team3-lms-microservices/actions/workflows/cd.yml/badge.svg)](https://github.com/AddAsher/project3-team3-lms-microservices/actions/workflows/cd.yml)

Revature Project 3: converting the P2 LMS modular monolith into independently deployable Spring Boot microservices.

- Design: [`docs/`](docs/) (HLD/LLD, backlog workbook)
- **Assumptions and design decisions: [`docs/ASSUMPTIONS.md`](docs/ASSUMPTIONS.md)** — read this first; it resolves conflicts between the provided documents.
- Architecture decision records: [`docs/adr/`](docs/adr/) 
- **Runbooks** (operate and troubleshoot the stack, triage by symptom): [`docs/runbook/`](docs/runbook/README.md)

## Services

| Service | Folder | Owner |
|---|---|---|
| identity-service | `services/identity-service` | M1 |
| course-service | `services/course-service` | M2 |
| content-service | `services/content-service` | M3 |
| enrolment-assessment-service | `services/enrolment-assessment-service` | M4 |
| review-service | `services/review-service` | M5 |
| notification-reporting-service | `services/notification-reporting-service` | M6 |
| api-gateway | `platform/api-gateway` | M1 |
| config-server | `platform/config-server` | M1 |

## Repository layout

```
services/      six business services (each its own Spring Boot app, pom.xml, Dockerfile)
platform/      api-gateway, config-server
contracts/     openapi/ specs and events/ JSON Schemas — the only thing services share
config-repo/   files served by config-server ({service}-{profile}.yml)
infra/         compose/, observability/, kafka/, db/
frontend/      React + TypeScript + Vite (the web app; served by the web container on :5173)
tests/         api/ (PowerShell API scripts), e2e/ (Playwright), perf/ (k6)
docs/          design docs, ADRs, assumptions, runbooks (docs/runbook/)
```

## Prerequisites

- **Docker Desktop**, running, with **at least 8 GB of memory** (Settings → Resources). The stack is eight JVMs plus Kafka, Postgres and Redis. HA mode (`up -Ha`) runs twelve JVMs and uses about 5 GB.
- **Git** and **Windows PowerShell 5.1** (built in) or PowerShell 7.
- To build or test a service outside Docker: **JDK 21 or 25** (Maven comes with each project's `mvnw`).
- For frontend development: Node.js 22 LTS (not needed just to use the app: `up` serves it). Mac/Linux: `make`.

## Run locally

From the repo root:

```powershell
.\scripts\lms.ps1 up
.\tests\api\smoke.ps1
.\tests\api\identity-flow.ps1
.\tests\api\gateway-security.ps1
.\tests\api\swagger-check.ps1
```

- The first `up` creates `.env.dev` from `.env.example` if it doesn't exist. **Change every `change-me` password in `.env.dev`**, then run `.\scripts\lms.ps1 reset` and `up` again (the database keeps the passwords it was first created with). `.env.dev` is git-ignored: never commit it.
- The first `up` builds nine images (eight JVMs and the web app) and takes several minutes. Later runs rebuild only what changed.
- **The web app** is at **http://localhost:5173** (the `web` container: the production build of `frontend/`, served by nginx). Identity pages use the real API, the other modules still run on mocks until their owners wire them. After a frontend change: `.\scripts\lms.ps1 rebuild web`. To develop with hot reload instead, stop the container (`docker compose -p lms -f infra/compose/compose.yml stop web`) and run `npm ci` and `npm run dev` in `frontend/`: only one of them can have port 5173, the only origin the gateway's CORS allows. How to wire a module to the real API: [`docs/FRONTEND.md`](docs/FRONTEND.md).
- `up` waits until every container is healthy. `smoke.ps1` checks readiness, signs in as `learner1@lms.test` and checks that the gateway routes each `/api/v1/<service>/info` to the right service; it ends with "All smoke checks passed."
- `identity-flow.ps1` checks sign-up, sign-in, refresh, lockout and the admin API; `gateway-security.ps1` checks the gateway's token and role checks, token revocation and rate limits. Each script prints one PASS/FAIL line per check and exits 1 if any fails. They can run back to back in any order: each first empties the gateway's rate-limit counters in the dev Redis (`tests\api\reset-rate-limits.ps1`, dev only; revocation markers are kept).
- `swagger-check.ps1` checks the aggregated Swagger UI: all six services in the dropdown, and each document read through the gateway has the same endpoints as the service's own.
- `.\scripts\security-scan.ps1` runs the same security scans as CI in Docker: committed secrets, vulnerable dependencies and images, actuator/CORS/Swagger settings ([`docs/security/hardening.md`](docs/security/hardening.md)).
- `.\tests\perf\run.ps1 -Test smoke|load|stress [-Ha]` runs the k6 performance tests in Docker against the running stack (load and smoke need the raised rate limits, stress the normal ones): [`tests/perf/README.md`](tests/perf/README.md); latest results: [`docs/perf/REPORT.md`](docs/perf/REPORT.md).
- `.\scripts\check-template.ps1` checks that the template files are identical in the six services ([`docs/SERVICE_TEMPLATE.md`](docs/SERVICE_TEMPLATE.md)).
- Every PR into `dev` or `main` runs CI and the security scans on GitHub; what runs, how to read a red check and how to rerun: [`docs/CI.md`](docs/CI.md). After the merge, images and deployment: [`docs/CD.md`](docs/CD.md).

| Command | What it does |
|---|---|
| `.\scripts\lms.ps1 up` | Build what changed, start everything, wait until healthy |
| `.\scripts\lms.ps1 up -Ha` | The same in HA mode: two replicas of the gateway, identity, course and enrolment-assessment behind an nginx edge (see below) |
| `.\scripts\lms.ps1 up -Env stage` | Stage or prod-like (`-Env prod-like`) instead of dev: HTTPS edge, docker secrets, JSON logs (see below). The other commands find the running environment by themselves |
| `.\scripts\lms.ps1 up -Env stage -Tag <sha>` | Pull that commit's images from GHCR instead of building ([CD](docs/CD.md)) |
| `.\scripts\lms.ps1 ps` | Status and health of every container |
| `.\scripts\lms.ps1 logs course-service` | Follow one container's logs (no name: all of them) |
| `.\scripts\lms.ps1 rebuild course-service` | Rebuild and restart one service after a code change (`rebuild web` after a frontend change) |
| `.\scripts\lms.ps1 restart config-server` | Restart without rebuilding (e.g. after editing `config-repo/`) |
| `.\scripts\lms.ps1 down` | Stop the stack; data is kept |
| `.\scripts\lms.ps1 reset` | Stop and **delete** the database and Kafka volumes (asks you to type RESET) |
| `.\scripts\lms.ps1 backup` / `restore <timestamp>` | Stage and prod-like: back up the six databases (last 7 kept) / restore one backup |

Mac/Linux: `make up ENV=dev` (or `ENV=stage`, `ENV=prod-like`), `make up-ha`, `make down`, `make logs NAME=course-service`, `make rebuild NAME=course-service`, `make reset`, `make backup`, `make restore TS=<timestamp>`.

### URLs

| What | URL |
|---|---|
| The web app | http://localhost:5173 (sign in with a seed user, [`docs/SEED_USERS.md`](docs/SEED_USERS.md)) |
| API gateway (use this for API calls) | http://localhost:8080/api/v1/... |
| Swagger UI, all services (dropdown) | http://localhost:8080/swagger-ui.html: click **Authorize** and paste an access token; "Try it out" goes through the gateway |
| Swagger UI of one service | http://localhost:8081/swagger-ui.html (identity), `:8082` course, `:8083` content, `:8084` enrolment-assessment, `:8085` review, `:8086` notification-reporting (normal mode only for identity, course and enrolment-assessment) |
| Config server (what a service gets) | http://localhost:8888/identity-service/dev |
| Health of a service | `http://localhost:<port>/actuator/health/readiness` (the gateway's actuator is internal: `docker exec lms-api-gateway-1 curl -s localhost:8090/actuator/health/readiness`) |
| Postgres / Kafka / Redis (from the host) | `localhost:5432` (or `POSTGRES_HOST_PORT`) / `localhost:9094` / `localhost:6379` |

Every API call except sign-up and sign-in needs a token: sign in with a seed user ([`docs/SEED_USERS.md`](docs/SEED_USERS.md), password `Password123!`) and send `Authorization: Bearer <accessToken>`. Without one the gateway answers 401 JSON. The gateway's routes, security checks and rate limits, and how to add a route or a role rule, are in [`platform/api-gateway`](platform/api-gateway/README.md) and [`docs/security/gateway.md`](docs/security/gateway.md). The service template is explained in [`docs/SERVICE_TEMPLATE.md`](docs/SERVICE_TEMPLATE.md).

### HA mode

```powershell
.\scripts\lms.ps1 up -Ha
.\tests\api\smoke.ps1                  # the four scripts above work the same through the edge
$env:LMS_RATE_LIMIT_USER_PER_MINUTE = '1000'; .\scripts\lms.ps1 up -Ha   # the drill sends 600 requests/min with one user
.\tests\api\ha-drill.ps1               # kills replicas under load; passes only with 0 failed requests
.\tests\api\ha-scale.ps1               # a third course-service replica gets traffic, then back to two
Remove-Item Env:LMS_RATE_LIMIT_USER_PER_MINUTE
.\scripts\lms.ps1 down
```

Two replicas each of the gateway, identity, course and enrolment-assessment, behind an nginx **edge** on
http://localhost:8080 (same URL as always). Those four are then not published on the host. `down`, `ps`, `logs` and
`rebuild` notice HA mode by themselves. What runs twice and why, how a dead replica is skipped, and the drill results:
[`docs/HA.md`](docs/HA.md).

### Stage and prod-like

```powershell
.\scripts\lms.ps1 down                     # one environment at a time (same host ports)
.\scripts\lms.ps1 up -Env stage            # https://localhost:5443 (web), https://localhost:8443 (API)
.\tests\api\smoke.ps1 -BaseUrl https://localhost:8443 -SkipCertificateCheck
.\scripts\lms.ps1 down
.\scripts\lms.ps1 up -Env prod-like        # prints the bootstrap admin's password once
.\scripts\recovery-drill.ps1 -Yes          # kills Postgres, measures recovery, backup/delete/restore
```

**Stage** runs the dev stack the way a deployment would: profile `stage`, one HTTPS edge (self-signed certificate,
TLS 1.2+, HSTS; port 8080 redirects to 8443), passwords and the JWT key as docker secrets (none in any container's
environment), JSON logs, CPU and memory limits, and the same synthetic demo data as dev. **prod-like** adds profile
`prod`, two replicas of the gateway, identity, course and enrolment-assessment, strict CORS, Swagger off, no demo
data (one bootstrap admin from a secret) and backups. Each has its own volumes, env file and `secrets/<env>/`, all
git-ignored and created on first use. The browser warns about the self-signed certificate: that is expected. The
full comparison, how to trust the certificate, backups and the drill results: [`docs/ENVIRONMENTS.md`](docs/ENVIRONMENTS.md).

### Images and deployment (CD)

Every merge into `dev` builds the nine images **once** and pushes them to GHCR as
`ghcr.io/addasher/lms-<name>:<git sha>`; the CD workflow then deploys exactly those images to dev on a self-hosted
runner (pull by SHA, `up --wait`, smoke test, rollback to the previous SHA if it fails). A `v*` release promotes the
same digests to stage and, after approval, to prod-like. To run a commit's images instead of building:

```powershell
.\scripts\lms.ps1 up -Env stage -Tag <full git sha>      # pulls ghcr.io/addasher/lms-<name>:<sha>, builds nothing
.\scripts\deploy.ps1 -Env stage -Sha <full git sha>      # the same, plus smoke test, deploy-state.json and rollback
```

The pipeline, the runner setup (Albert), GHCR visibility, rollback and releases: [`docs/CD.md`](docs/CD.md).

### Common problems

| Problem | Fix |
|---|---|
| Containers restart or exit with code **137** | Out of memory. Give Docker Desktop at least 8 GB (Settings → Resources), then `up` again. |
| `Bind for 0.0.0.0:8082 failed: port is already allocated` | Something else uses the port, often a service you started from the IDE. Stop it, or find it with `Get-NetTCPConnection -LocalPort 8082`. |
| `ports are not available: ... 127.0.0.1:5432` | A Postgres installed on your machine already uses 5432. Set `POSTGRES_HOST_PORT=5433` in `.env.dev` and `up` again (containers still use 5432 inside Docker). |
| `Set POSTGRES_ADMIN_PASSWORD in .env.dev` / `required variable ... is missing` | `.env.dev` is missing a value. Compare it with `.env.example`. |
| `password authentication failed for user "course_user"` | You changed a password in `.env.dev` after the database was created. Run `reset` (deletes data), then `up`. |
| Flyway `Validate failed` / checksum mismatch after pulling | Someone renumbered or edited a migration. Run `reset`, then `up`. Never edit a merged migration yourself. |
| You changed `infra/db/init/01-create-databases.sh` | It only runs on an empty volume. Run `reset`, then `up`. |
| `up` times out waiting for a container | `.\scripts\lms.ps1 logs <name>` shows why. The first build can be slow; run `up` again. |
| Docker is not running | Start Docker Desktop and wait until it says "running". |

Each service can also run on its own from its folder: see the README there (for example [`services/identity-service`](services/identity-service/README.md)).

## How we work

See [ASSUMPTIONS D-03](docs/ASSUMPTIONS.md#d-03-branching-main--dev--one-module-branch-per-member).

- **Branches:**
  - `main`: the stable, demo-ready build. Updated from `dev` at the end of each sprint and tagged.
  - `dev`: the integration branch and the default branch. Everyone pulls from it.
  - One long-lived branch per member: `module/m1-identity`, `module/m2-course`, `module/m3-content`, `module/m4-enrolment-assessment`, `module/m5-review`, `module/m6-notification`.
- **Every morning:** pull `dev` into your module branch (`git pull origin dev`) and fix any conflicts there.
- **Merging:** push your module branch and open a PR into `dev`. Albert (M1, integration lead) merges it with a merge commit.
- **Never push to `dev` or `main` directly.**
- Conventional commits: `feat(course): publish endpoint`, `test(content): progress rules`, `chore(infra): ...`.
- Every PR includes tests and passes `.\mvnw.cmd verify` (95% line and branch coverage).
- Never commit secrets. Copy `.env.example` to `.env.dev` (git-ignored).
- Don't edit another member's service or the template files (`common/`, `security/`, `config/OpenApiConfig`, test `support/`, `Dockerfile`). Ask M1.
- Don't import another service's classes or read another service's database. Cross-service calls go through REST or Kafka, defined in `contracts/`.
