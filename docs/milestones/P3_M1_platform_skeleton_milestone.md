# Milestone M1: Template Update, Config Server, Gateway Routing and Compose Stack (P3 LMS, Team 3)

> **For Claude Code.** Read this whole file before changing anything. Also read `docs/ASSUMPTIONS.md`, `docs/SERVICE_TEMPLATE.md`, `services/identity-service/` (the template), `scripts/new-service.ps1`, and HLD sections 3.4, 3.6, 4.8, 4.9, 4.13, 4.14 and 4.15 (`docs/Project3_LMS_Microservices_HLD_LLD.md`). Do the tasks in order, run the checks after each one, and stop and report if a check fails and you can't fix it without breaking a rule below.
>
> Naming: milestone numbers are Albert's work sequence, not team member numbers. Albert is team member **M1 (identity / platform / integration lead)**.

## Goal

When this milestone is done, one command starts the whole system: Postgres with six databases, Kafka, Redis, the config server, all six services and the API gateway. A request to the gateway reaches the right service.

Backlog stories:
- **P3-PLT-004** config server
- **P3-PLT-005** compose skeleton
- **P3-GW-001** gateway routing

It also applies five improvements to the service template, found while merging content-service.

**Not in this milestone:**
- JWT validation at the gateway, RBAC and rate limiting (milestone M3)
- Kafka topics and the outbox (team member M4)
- Prometheus, Grafana, Loki and tracing export (team member M6)
- Swagger aggregation (Sprint 2)
- Any identity features (milestone M2)

## Context

- Repo `project3-team3-lms-microservices`. **You are on `module/m1-identity`**, which is up to date with `dev`.
- `dev` contains:
  - the M0 template in `services/identity-service`;
  - the five generated services;
  - team member M3's merged content-service work, which has real features, Flyway migrations V1–V4 and a `ContentIntegrationTest` base class.
- The other teammates are working on their own `module/*` branches. They will pull `dev` after this milestone merges.
- **Versions already in use; keep them for every new project:**

  | Component | Version |
  |---|---|
  | Spring Boot | 4.1.3 |
  | Spring Cloud | 2025.1.5 |
  | springdoc | 3.2.0 |
  | JaCoCo | 0.8.16 |
  | Testcontainers | 2.0.5 |
  | Postgres image | `postgres:18-alpine` |
  | Java | 21 (`release 21`; Albert builds on JDK 25) |

- **Package root:** `com.syskan.lms.<name>`. Use `com.syskan.lms.gateway` and `com.syskan.lms.config` for the two new platform apps.
- **Ports:**

  | Component | Port |
  |---|---|
  | api-gateway | 8080 |
  | identity-service | 8081 |
  | course-service | 8082 |
  | content-service | 8083 |
  | enrolment-assessment-service | 8084 |
  | review-service | 8085 |
  | notification-reporting-service | 8086 |
  | config-server | 8888 |
  | Postgres | 5432 |
  | Kafka | 9092 inside Docker, 9094 from the host |
  | Redis | 6379 |

- Every service exposes `GET /api/v1/<pkg>/info`, where `<pkg>` is `identity`, `course`, `content`, `enrolment`, `review` or `notification`. Without a token it returns 401 JSON. That's how the smoke test proves routing works.
- Albert works on Windows with PowerShell 5.1 and Docker Desktop. PowerShell 7 isn't installed.

## Git rules

- **You make the commits. Albert pushes.** You may run `git status`, `diff`, `log`, `show`, `add` and `commit`.
- **Never** run `push`, `pull`, `fetch`, `merge`, `rebase`, `reset`, `checkout`/`switch` (to change branch), `stash`, `restore`, `revert`, `tag`, or anything that rewrites history.
- **Before starting:** run `git status`. You should be on `module/m1-identity`, and the only untracked file allowed is this milestone file in `docs/milestone/`. If there's anything else, stop and report. **Include the milestone file in commit 1.**
- Make **exactly the commits in "Commits"**. Each commit must leave every Maven project it touches passing `.\mvnw.cmd verify`. Use Conventional Commit messages.
- Never commit `target/`, IDE files, `.env*` (other than `.env.example`), keys, or `.claude/`.

## Hard rules

1. **Template files must stay identical across all six services**, apart from the names the script replaces. These are `common/`, `security/SecurityConfig` and its converter, `config/`, the test `support/` package, `Dockerfile`, `.dockerignore`, and the template parts of `application*.yml` and `pom.xml`.
   - Make each change in `services/identity-service` first.
   - Then apply the same change to the other five. **Don't regenerate them with the script**, because content-service has real work.
   - **Content-service exception:** `ContentIntegrationTest`, `security/Caller` and everything in its `domain/`, `application/`, `api/` and `infrastructure/` belong to the teammate.
2. **Don't change teammates' code.** That means anything in content-service outside the template files, and anything in `contracts/`. The only exception is when a template change breaks one of their tests. Then change the test as little as possible and list it in the report.
3. **No secrets in the repo.** Passwords come from `.env.dev`, which is git-ignored and created from `.env.example`. Committed files may only contain clearly fake example values in `.env.example`.
4. **Allowed new dependencies:**
   - From start.spring.io (at Boot 4.1.3): Spring Cloud Gateway (**the WebFlux server flavour**, because the Redis rate limiter in milestone M3 needs it), `spring-cloud-config-server`, reactive Redis for the gateway, actuator, prometheus, distributed-tracing.
   - For gateway tests: `org.wiremock:wiremock-standalone` (test scope).
   - Nothing else unless a check can't pass without it. If you add something, explain why.
5. **The JaCoCo gate stays at 95% line and branch in every Maven project, including the two new platform apps.** Never lower it. Excluding `*Application` and `config/` is fine, as in the template.
6. **Docker must be running.** Check with `docker info` first.
7. **Files you may not touch:** `frontend/`, `scripts/github_bootstrap.py`, `scripts/backlog.json`, `.github/`, `.gitattributes`.

## Tasks

### Task 1: Template update, applied to all six services

Make these five changes in identity-service with tests, then apply the same changes to the other five services:

1. **409 for concurrent edits.** In `GlobalExceptionHandler`, map `ObjectOptimisticLockingFailureException` (and `jakarta.persistence.OptimisticLockException`) to **409 `CONCURRENT_MODIFICATION`** with a generic message. Add a test for each.
2. **Token issuer and audience checks** (HLD §4.9).
   - The resource server rejects tokens unless **`iss` equals `${JWT_ISSUER:lms-identity}`** and **`aud` contains `${JWT_AUDIENCE:lms-api}`**. Expiry and signature are checked as now.
   - Build the `JwtDecoder` yourself: a `NimbusJwtDecoder` from the JWKS URI, plus the default validators, an issuer validator and an audience validator. **Don't use `issuer-uri`**, which needs a discovery endpoint identity-service won't have. If Boot 4 has a property for audiences, you may use it instead of a custom validator.
   - **Tests:**
     1. Generate an RSA key pair inside the test.
     2. Sign tokens with it: a valid one, one with the wrong issuer, one with the wrong audience, and an expired one.
     3. Decode them with a decoder that has the same validators but is built from the public key, sharing the validator-building method with the real decoder.
     4. Assert that only the valid token passes.
   - The existing MockMvc tests that use `jwt()` skip the decoder; keep them as they are.
3. **Reject unknown JSON fields.** Turn on Jackson's fail-on-unknown-properties (the Boot property under `spring.jackson`; check the Jackson 3 name). A request body with an unknown field returns 400 through the existing `HttpMessageNotReadableException` mapping (`MALFORMED_REQUEST`). Add a test using a test-only controller.
4. **Startup test fix.** The context/Flyway test must check only that **V1 ran first and succeeded**, not how many migrations there are. It must not fail when a service adds V2 or later. Content-service already has this; copy it to the others.
5. **Dockerfile.**
   - **DNS cache:** set the JVM DNS cache time to **5 seconds**, using a mechanism that really works in the container (for example a `java.security` properties override passed with `-Djava.security.properties`, or `-Dsun.net.inetaddr.ttl=5`). Check it inside a running container and say how in the report. This is D-04: requests must spread across replicas.
   - **Layered build:** if it's straightforward with Boot 4.1, extract the jar into layers in the build stage (`-Djarmode=tools ... extract --layers`) and copy the layers separately. Then a code-only change doesn't rebuild the dependency layer. Skip this if it's complicated, and say so.

Also:
- Update `docs/SERVICE_TEMPLATE.md` (new error code `CONCURRENT_MODIFICATION`, the issuer/audience check, unknown fields → 400).
- Check that `scripts/new-service.ps1` still works by running it to a temporary folder outside the repo and removing that folder afterwards.
- Run `.\mvnw.cmd verify` in **all six** services. All must pass the 95% gate.

**Commit 1** here. Then print a **Phase A handoff** and **keep going without waiting**:
- the commit hash and summary;
- one line saying "Albert can push and merge this into `dev` now, so teammates get the template changes early";
- a short team message: pull `dev`; template files changed; don't edit `common/`, `security/`, `config/`, `support/` or the `Dockerfile` yourselves; the new 409 code; tokens now need `iss`/`aud`, and `jwt()` tests are unaffected.

Albert may push while you work. Don't change commit 1's files again; if you must, put the fix in a later commit and say so.

### Task 2: Config server and config repo

- **Create `platform/config-server`** with the same project setup as the services: Maven wrapper, JaCoCo gate, Dockerfile style, and a README. Main class `ConfigServerApplication` with `@EnableConfigServer`. Port 8888.
  - **Backend:** `native`, with `search-locations: ${CONFIG_REPO_PATH:file:../../config-repo}` so it works when run from its own folder. In Docker, mount `config-repo/` read-only at `/config-repo` and set `CONFIG_REPO_PATH=file:/config-repo`.
  - **Actuator:** health (with readiness) and prometheus.
  - **No security** on the config server for now. It isn't reachable from outside the Docker network except through the dev port mapping. Note this as a stage/prod follow-up in the README and in ASSUMPTIONS D-09.
  - **Test:** a `@SpringBootTest` pointed at a test copy of a small config repo in `src/test/resources` checks that `GET /identity-service/dev` returns the expected property sources in the right order: service-profile, then service, then application-profile, then application.
- **Fill `config-repo/`.** The rule for what goes where (write it into ASSUMPTIONS D-09):
  - **Connection settings** (database URL, user and password, Kafka, Redis and JWKS addresses) **come from environment variables set by compose**, so a service can also run from the IDE against `localhost`.
  - **Behaviour settings** (log levels, actuator exposure, CORS, rate limits, feature flags) **go in `config-repo/`, per profile.**
- **Files:**
  - `application.yml` (shared by every service): actuator exposure `health,info,prometheus`; `JWT_ISSUER`/`JWT_AUDIENCE` defaults matching Task 1; the OTLP flag default off; root log level INFO.
  - `application-dev.yml`: `com.syskan.lms` logging at DEBUG.
  - `application-stage.yml`, `application-prod.yml`: INFO. In prod, Swagger is off (`springdoc.api-docs.enabled: false` and the UI off).
  - `api-gateway.yml`: the gateway routes (Task 3) and CORS allowing `http://localhost:5173` (the Vite dev server).
  - `api-gateway-prod.yml`: CORS origins from `${CORS_ALLOWED_ORIGINS}`, with no default.
  - One `<service>.yml` per service, only if it has something to say. Don't create empty files.
- **No test profile in `config-repo/`.** Tests never use the config server.

### Task 3: API gateway routing

- **Create `platform/api-gateway`** with the same project setup. Spring Cloud Gateway (WebFlux server). Port 8080. Main class `ApiGatewayApplication`.
- **Routes.** Defined in config (`config-repo/api-gateway.yml`) with local defaults in the gateway's own `application.yml`, so it also runs without the config server. Each service's address comes from an environment variable that defaults to its compose hostname, for example `IDENTITY_URI` defaulting to `http://identity-service:8081`.
  - Map every path in the HLD §4.8 table, plus each `/api/v1/<pkg>/info`.
  - **Order matters**, because some paths under `/api/v1/courses/{id}/...` belong to other services. The specific routes must come **before** the general `/api/v1/courses/**` → course-service route.

  | Path pattern | Service |
  |---|---|
  | `/api/v1/auth/**`, `/api/v1/users/**`, `/api/v1/admin/users/**`, `/api/v1/identity/**` | identity |
  | `/api/v1/courses/*/modules/**`, `/api/v1/courses/*/content`, `/api/v1/modules/**`, `/api/v1/lessons/**`, `/api/v1/content/**` | content |
  | `/api/v1/courses/*/enrolments/**`, `/api/v1/courses/*/assessments/**`, `/api/v1/assessments/**`, `/api/v1/enrolment/**` | enrolment |
  | `/api/v1/enrolments/*/reviews/**` (**before** the enrolments route below), `/api/v1/admin/reviews/**`, `/api/v1/courses/*/rating`, `/api/v1/review/**` | review |
  | `/api/v1/enrolments/**` | enrolment |
  | `/api/v1/notifications/**`, `/api/v1/admin/reports/**`, `/api/v1/notification/**` | notification |
  | `/api/v1/courses`, `/api/v1/courses/**`, `/api/v1/course/**` | course (**last** of the course paths) |

  Check this list against content-service's actual controllers and `contracts/openapi/` (read only). If the teammate uses paths not covered here, add routes for them and list them in the report.
- **Request ID:** if `X-Request-Id` is missing or invalid (the same rule as the services' `RequestIdFilter`), generate one. Pass it downstream and echo it in the response. Keep W3C `traceparent` propagation from Micrometer Tracing.
- **CORS:** from config. Allowed: methods GET/POST/PUT/PATCH/DELETE/OPTIONS; headers `Authorization`, `Content-Type`, `X-Request-Id`; exposed headers `X-Request-Id`, `Location`. No wildcard origins.
- **Errors:** if a service is down, the gateway returns **503 JSON** in the same `ErrorResponse` shape (`code: SERVICE_UNAVAILABLE`), not an HTML page or a hanging request. Use a 2-second connect timeout and a 10-second response timeout. Circuit breakers come in Sprint 2.
- **No authentication at the gateway yet.** Requests pass through, and each service enforces its own security (it already rejects missing tokens with 401). Say this in the gateway README: JWT, RBAC and rate limiting come in milestone M3.
- **Tests** use WireMock stubs as the six services, with the route URIs pointed at WireMock:
  1. A parameterized test of **every route in the table** → the expected service. Include the ordering cases: `/api/v1/courses/123` → course, `/api/v1/courses/123/modules` → content, `/api/v1/courses/123/enrolments` → enrolment, `/api/v1/courses/123/rating` → review, `/api/v1/enrolments/9/reviews` → review, `/api/v1/enrolments/9` → enrolment.
  2. Request ID generated, kept and echoed.
  3. CORS preflight from `http://localhost:5173` allowed; from another origin, rejected.
  4. Stopped backend → 503 JSON.
  5. Unknown path → 404 JSON.

### Task 4: Compose stack

- **`infra/compose/compose.yml`**: one file for the dev stack, network `lms-net`, using `.env.dev` from the repo root through `--env-file`.
  - **`postgres`**: `postgres:18-alpine`, named volume `pgdata`, healthcheck `pg_isready`, and an init script `infra/db/init/01-create-databases.sh` (LF line endings; `.gitattributes` handles that). The script creates the six databases and users with passwords from environment variables. Each user owns its database. It also runs `REVOKE CONNECT ... FROM PUBLIC` on each database, so a service user can't connect to another service's database (D-02).
  - **`kafka`**: `apache/kafka` (latest stable 4.x tag) in KRaft mode, single broker. Two listeners:
    - internal `kafka:9092` for containers;
    - external `localhost:9094` for tools and IDE runs on the host.

    Healthcheck using the Kafka CLI scripts inside the image. Auto topic creation **off**; topics are team member M4's story.
  - **`redis`**: `redis:<latest stable>-alpine` with a healthcheck.
  - **`config-server`**: built from `platform/config-server`, mounts `config-repo/` read-only, healthcheck on readiness.
  - **The six services**: built from their folders. Image names `lms/<name>:dev`. Environment: `SPRING_PROFILES_ACTIVE=dev`, `CONFIG_SERVER_URL=http://config-server:8888`, `DB_URL`, `DB_USERNAME`, `DB_PASSWORD` (from that service's variable in `.env.dev`), `JWKS_URI=http://identity-service:8081/.well-known/jwks.json`, `KAFKA_BOOTSTRAP_SERVERS=kafka:9092`. Each `depends_on` postgres, kafka and config-server with `condition: service_healthy`.
  - **`api-gateway`**: built from `platform/api-gateway`, port 8080, depends on config-server and redis (healthy). **Don't** make it depend on all six services: it must start and return 503 for a service that's down.
  - **For all of them:** `restart: unless-stopped`, a healthcheck on `/actuator/health/readiness`, `stop_grace_period: 25s`, and a memory limit of about **768 MB per Java service** (more for Kafka). Map every service port to the host in dev for debugging. **Don't** expose the config server or Redis outside localhost: bind them to `127.0.0.1`.
- **`.env.example`**: add every variable the stack needs, with fake values. Database passwords per service, `POSTGRES_PASSWORD`, `JWT_ISSUER`, `JWT_AUDIENCE`. Keep the existing entries. Remove `JWT_PRIVATE_KEY_PATH`: it belongs to milestone M2, and its "outside the repo" path is a decision for that milestone.
- **`scripts/lms.ps1`**, the one command for the team. PowerShell 5.1 compatible, using a plain `param` block (like `new-service.ps1`).

  | Command | What it does |
  |---|---|
  | `.\scripts\lms.ps1 up` | Builds if needed, then `docker compose ... up -d --wait`. If `.env.dev` is missing, it copies `.env.example` to `.env.dev` and tells the user to change the passwords. |
  | `.\scripts\lms.ps1 down` | Stops the stack |
  | `.\scripts\lms.ps1 ps` | Shows status |
  | `.\scripts\lms.ps1 logs <name>` | Follows logs (all services if no name) |
  | `.\scripts\lms.ps1 rebuild <name>` | Rebuilds and restarts one service |
  | `.\scripts\lms.ps1 reset` | `down -v`, which deletes the database volume. It asks "Type RESET to confirm". |

  Also add a small `Makefile` with the same targets (`make up ENV=dev` and so on) for teammates on Mac or Linux, as HLD §4.15 asks. It calls `docker compose` directly.
- **Leave room for later stacks, but don't add them:** observability (team member M6) goes in `infra/compose/compose.observability.yml`, and ELK in its own file later. Leave a comment in `compose.yml` saying so.

### Task 5: Smoke test

- **`tests/api/smoke.ps1`** (PowerShell 5.1). It runs against the gateway at `http://localhost:8080` and checks:
  1. config server readiness on 8888 is UP;
  2. each service's readiness on its own port is UP;
  3. `GET /api/v1/<pkg>/info` **through the gateway** returns **401 JSON** with `path` set to that service's info path, for all six. This proves the gateway routed to the right service.
  4. `X-Request-Id` comes back on gateway responses.
- Print a pass/fail line per check and exit non-zero on any failure. The CI/CD milestone can reuse it later.
- **Run it for real:**
  1. Start the stack with `.\scripts\lms.ps1 up`, timing the first build and a second `up` with nothing to build.
  2. Run `smoke.ps1`.
  3. **Stop one service** (`docker compose stop review-service`) and show that the gateway returns 503 JSON for `/api/v1/review/info`. Start it again.
  4. Run `.\scripts\lms.ps1 down`, then `up` again, and check that the databases are still there (the volume persisted).
  5. Leave the stack **stopped** at the end.

### Task 6: Docs

- **Root `README.md`:**
  - Rewrite "How we work" to match D-03: main, dev and module branches; pull `dev` every morning; Albert merges; never push to `dev` or `main`.
  - Rewrite "Run locally": prerequisites, then `.\scripts\lms.ps1 up`, then `tests\api\smoke.ps1`, plus the URLs (gateway, each service's Swagger, config server) and common problems (Docker memory, port in use, forgetting `.env.dev`, needing `reset` after migration renumbering).
- **`docs/ASSUMPTIONS.md`:**
  - **D-04:** fix the example to `http://course-service:8082`.
  - **D-09:** connection settings come from environment variables, behaviour settings from `config-repo/`; the config server has no security in dev, and that's a follow-up for stage/prod.
  - **Add D-14 "Token issuer and audience":** `iss = lms-identity`, `aud = lms-api`, checked by every service (and by the gateway from milestone M3).
  - **Add D-15 "Local stack":**
    - one compose file for dev;
    - `scripts/lms.ps1` as the main command, with the Makefile for Mac and Linux;
    - observability and ELK go in separate compose files later;
    - Kafka auto topic creation is off.
- **READMEs** for `platform/config-server` and `platform/api-gateway`: what it does, port, how to run it, how to add a route or config file.

## Commits

You make these three commits. Albert pushes.

1. `feat(services): template update - 409 on concurrent edits, issuer/audience checks, strict JSON, DNS TTL` — after Task 1. Includes this milestone file and the `SERVICE_TEMPLATE.md` update.
2. `feat(platform): config server, config repo and gateway routing` — after Task 3.
3. `feat(infra): compose stack, database init, lms.ps1, smoke test and docs` — after Task 6.

If a fix is needed for something already committed, put it in the next commit. If the fix comes after commit 3, make one final `fix: ...` commit and say so.

## Acceptance checks

| Check | Expected |
|---|---|
| `.\mvnw.cmd verify` in all 6 services, config-server and api-gateway | passes; report tests and line/branch % for each |
| `.\scripts\lms.ps1 up` (first run, then second run) | every container healthy; report both times (target: second run ≤ 5 min) |
| `tests\api\smoke.ps1` | all checks pass |
| Route-ordering cases (gateway tests) | all correct |
| One service stopped | gateway returns 503 JSON within ~2 s for that service only; the others still work |
| `down` then `up` | data still there |
| Database isolation | `psql` as `course_user` cannot connect to `identity_db` (show the error) |
| Config server | `curl.exe http://localhost:8888/identity-service/dev` returns property sources in the right order |
| DNS TTL | checked inside a running container (say how) |
| `git log --oneline -3` | the 3 commits above |
| `git status` | clean; no `.env.dev`, `target/`, IDE files or `.claude/` committed |

## Known gotchas

- **Spring Cloud Gateway 2025.x:**
  - Artifacts and property prefixes changed. The WebFlux server starter is `spring-cloud-starter-gateway-server-webflux`, and route properties sit under `spring.cloud.gateway.server.webflux.*`. Check the generated pom and the docs for this version rather than older tutorials.
  - Don't put `spring-boot-starter-web` (servlet) in the gateway, or it won't start.
- **Path patterns:** `/api/v1/courses/**` also matches `/api/v1/courses` itself in Spring path patterns. Check this with a test rather than assuming it.
- **Postgres init scripts run only on an empty volume.** If you change the script, you need `lms.ps1 reset`. Write that in the README.
- **Line endings:** shell scripts mounted into Linux containers must use LF. `.gitattributes` already forces this for `*.sh`. Check the file on disk is LF before testing.
- **Kafka healthcheck:** `apache/kafka` keeps its scripts in `/opt/kafka/bin/`. Use something like `kafka-broker-api-versions.sh --bootstrap-server localhost:9092`.
- **`--wait` with `restart: unless-stopped`:** `docker compose up --wait` fails if any container is unhealthy when the timeout runs out. Give the first build a long enough timeout, or build first and then `up --wait`.
- **Windows PowerShell 5.1:** `Invoke-WebRequest` throws on 4xx/5xx. In `smoke.ps1`, catch the error and read the response status and body from the exception, or use `curl.exe`.
- **Memory:** eight JVMs plus Kafka and Postgres need about 7–8 GB. If containers get killed (exit code 137), report it and suggest how much memory Docker Desktop needs instead of silently lowering limits.

## Final report

Keep it short, in this order:

1. **Check results:** every acceptance check, with real results. If you didn't run a check, say "not run" and why.
2. **Versions added:** gateway, config server, Kafka and Redis image tags.
3. **What you built** in a few bullets, plus **decisions not covered by this file** and why.
4. **Teammate code touched:** every content-service test you had to change, and why. "None" if none.
5. **Commits made:** `git log --oneline`.
6. **Merge commit message** for merging `module/m1-identity` into `dev`.
7. **Team message:**
   - pull `dev`;
   - start the stack with `.\scripts\lms.ps1 up`, after copying `.env.example` to `.env.dev`;
   - run `tests\api\smoke.ps1`;
   - how to call your service through the gateway (`http://localhost:8080/api/v1/...`);
   - how to rebuild your service after changes (`lms.ps1 rebuild <name>`);
   - don't edit template files.
8. **Explain it simply,** a few sentences Albert can repeat in the presentation:
   - what the config server does and why connection settings stay in environment variables;
   - how the gateway decides which service gets a request, and why order matters;
   - how compose starts things in the right order with healthchecks;
   - why each service has its own database user that can't reach the others;
   - what happens when a service is down.
