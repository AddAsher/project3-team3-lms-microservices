# Milestone M4: Aggregated Swagger, High Availability and Gateway Metrics (P3 LMS, Team 3)

> **For Claude Code.** Read this whole file before changing anything. Also read:
> - `docs/ASSUMPTIONS.md` (especially D-04, D-15, D-17)
> - `platform/api-gateway/` and its README
> - `config-repo/api-gateway*.yml`, `infra/compose/compose.yml`, `scripts/lms.ps1`, the `Makefile`
> - `tests/api/*.ps1`
> - the template's `config/OpenApiConfig` and `api/ServiceInfoController` (in `services/identity-service`)
> - identity-service's outbox relay
> - course-service's outbox relay and Kafka listener (read only)
> - HLD sections 2.2 (NFR-001, 002, 013, 018), 3.4 (High availability), 3.6 and 4.15
>
> Do the tasks in order, run the checks after each one, and stop and report if a check fails and you can't fix it without breaking a rule below.
>
> Naming: milestone numbers are Albert's work sequence, not team member numbers. Albert is team member **M1 (identity / platform / integration lead)**.

## Goal

Three things, all demo-friendly:
1. **One Swagger UI at the gateway** (`http://localhost:8080/swagger-ui.html`) listing every service's API. "Try it out" sends requests through the gateway, using a token from Authorize.
2. **High availability:** an HA mode that runs **two replicas** of api-gateway, identity-service, course-service and enrolment-assessment-service behind an edge proxy. A drill script kills one replica of each while traffic flows, with **zero failed GET requests**.
3. **Gateway metrics:** Prometheus can scrape the gateway without a token, but the metrics aren't public.

Backlog stories:
- **P3-API-001** aggregated Swagger (NFR-018)
- **P3-HA-001** replicas and HA (NFR-001, NFR-013)

It also covers the M3 follow-up on the gateway's `/actuator/prometheus`.

## Context

- **Branch:** you're on `module/m1-identity`, up to date with `dev` (M0–M3 merged).
- **The dev stack** (`.\scripts\lms.ps1 up`): one container per app. Services are published on 8081–8086 for debugging. The gateway is on 8080, with JWT, RBAC, Redis rate limits and token revocation (M3). Each service's own Swagger is at `http://localhost:808X/swagger-ui.html`; `/v3/api-docs` is public in every service.
- **Already in place for replicas:**
  - JVM DNS cache time is 5 s in every image (D-04), so a new or removed replica shows up in Docker DNS quickly.
  - Rate limits and revocation markers live in Redis, shared by all gateway replicas.
  - Kafka consumers use consumer groups, so replicas share partitions.
  - The identity signing key is one file mounted as a compose secret, so both identity replicas sign with the same key and `kid`.
- **Teammates own** course-service and enrolment-assessment-service code, apart from the template files.

## Git rules

- **You make the commits. Albert pushes.** You may run `git status`, `diff`, `log`, `show`, `add` and `commit`.
- **Never** run `push`, `pull`, `fetch`, `merge`, `rebase`, `reset`, `checkout`/`switch` (to change branch), `stash`, `restore`, `revert`, `tag`, or anything that rewrites history.
- **Before starting:** run `git status`. You should be on `module/m1-identity`, and the only untracked file allowed is this milestone file in `docs/milestones/`. If there's anything else, stop and report. **Include the milestone file in commit 1.**
- Make **exactly the commits in "Commits"**. Each commit leaves every Maven project it touches passing `.\mvnw.cmd verify`. Use Conventional Commit messages.
- Never commit `target/`, IDE files, `.env*` (other than `.env.example`), keys or `secrets/`, or `.claude/`.

## Hard rules

1. **Template files stay identical across all six services**, apart from the names the script replaces (same rule as M1 and M2). Task 1 changes the template: make each change in identity-service first, then apply it to the other five.
2. **Don't change teammates' code** (anything outside the template files in the five other services). If something in their code would break under replicas (for example, an outbox relay without row locking, or a scheduled job that would run twice), **report it with the file and line; don't fix it.**
3. **The normal dev mode stays as it is:** one replica each, services published on their ports, `lms.ps1 up` unchanged. HA is a separate mode on top of it.
4. **Allowed new dependency:** `springdoc-openapi-starter-webflux-ui` in the gateway (version matching the services' springdoc 3.2.0 line). For the edge proxy, use an official image (`nginx:<latest stable>-alpine`) with a config file in `infra/edge/`. Nothing else unless a check can't pass without it; explain any addition.
5. **The 95% line and branch gate stays** in every Maven project you touch.
6. **Docker must be running.** Docker Desktop has about 23 GB, so the extra replicas fit.

## Tasks

### Task 1: Template and gateway changes (published first)

1. **Relative OpenAPI server URL (template).** `OpenApiConfig` sets the OpenAPI `servers` entry to **`/`** (configurable with `lms.openapi.server-url`, default `/`) instead of letting springdoc fill in the request host. Then "Try it out" calls whatever host the page was loaded from: the gateway on 8080 when using the aggregated UI, or the service itself on 808X when using its own UI. Test that `/v3/api-docs` returns `servers[0].url == "/"`.
2. **Instance id in `/info` (template).** `ServiceInfoController` adds **`instance`** (the container hostname, from `HOSTNAME` or `InetAddress.getLocalHost().getHostName()`) to its response. The HA drill and the demo use it to show which replica answered. Update the tests.
3. **Gateway management port.** Move the gateway's actuator to **`management.server.port: 8090`**. On that port, `health`, `info` and `prometheus` are open without a token. The **8080 port no longer serves `/actuator/**`** (it returns 404 after authentication, like any unknown path).
   - In compose, **don't publish 8090** to the host. Prometheus reaches it inside `lms-net` as `api-gateway:8090`.
   - Update the gateway's compose healthcheck to use 8090, and update `smoke.ps1`'s gateway readiness check: use `docker exec`, or check the gateway through a public route instead; pick the simpler option and say which you chose.
   - Update the gateway tests, and the M3 note in D-17.
4. Run `.\mvnw.cmd verify` in all six services and the gateway, and **check the stack still works**: `lms.ps1 up`, then all three scripts (`smoke.ps1`, `identity-flow.ps1`, `gateway-security.ps1`), then `down`.

**Commit 1** here. Then print a **Phase A handoff** and keep going without waiting:
- the commit hash;
- "Albert can push and merge this into `dev` now";
- a short team message: pull `dev`; `/info` now shows `instance`; Swagger "Try it out" now calls a relative URL; template files changed again, so don't edit them; the gateway's metrics are on internal port 8090 (for M6's Prometheus).

### Task 2: Aggregated Swagger at the gateway (P3-API-001)

- Add springdoc's WebFlux UI to the gateway. **`http://localhost:8080/swagger-ui.html`** shows a **service dropdown** with all six services, each loaded from **`/v3/api-docs/<service>`** on the gateway.
  - Add gateway routes that rewrite `/v3/api-docs/<service>` → the service's `/v3/api-docs`. Use the same `<SERVICE>_URI` env vars as the other routes.
  - The dropdown list comes from config (`springdoc.swagger-ui.urls` in `config-repo/api-gateway.yml` and the gateway's own `application.yml`); extend the drift test.
  - The gateway itself doesn't publish its own API docs. It has no business endpoints, so leave that out of the dropdown.
- **Public at the gateway:** `/swagger-ui.html`, `/swagger-ui/**`, `/webjars/**` (if springdoc needs it) and `/v3/api-docs/**`. Add them to the public security chain and the RBAC rules as `public`, and add rows to the matrix test. They aren't counted by the user rate limiter, because they're anonymous.
- **The login endpoint must be usable from the aggregated UI:** open identity, run `POST /api/v1/auth/login`, copy `accessToken`, click **Authorize**, then call any service's endpoint through the gateway. Check this by fetching the same URLs the UI loads; a real browser click isn't needed.
- **Prod:** Swagger stays off in `prod` (`config-repo/application-prod.yml` already turns it off in the services). Turn off the gateway's aggregated UI and the `/v3/api-docs/<service>` routes in `api-gateway-prod.yml` too.
- **NFR-018 check:** new script **`tests/api/swagger-check.ps1`**. For each of the six services, it:
  1. fetches `/v3/api-docs/<service>` through the gateway → 200, valid JSON, `servers[0].url == "/"`, `components.securitySchemes.bearerAuth` present;
  2. fetches the service's own `/v3/api-docs` on its port and checks that **the set of paths and methods is identical** (100% of endpoints visible through the gateway);
  3. prints the endpoint count per service.

  It also checks that `/swagger-ui.html` on 8080 returns 200 and that the config lists all six. Pass/fail per check; exit non-zero on failure.

**Commit 2** here.

### Task 3: HA mode (P3-HA-001)

- **`infra/compose/compose.ha.yml`**, an override used together with `compose.yml`:
  - **`deploy.replicas: 2`** for `api-gateway`, `identity-service`, `course-service` and `enrolment-assessment-service`.
  - **Remove the host port mappings** of those four services in HA mode (`ports: !reset []`), because two replicas can't share a host port. The others keep theirs.
  - **New `edge` service:** `nginx:<latest stable>-alpine`, config in `infra/edge/nginx.conf`, published on **host 8080**, proxying to `api-gateway:8080`. Requirements:
    - Use Docker's DNS resolver (`resolver 127.0.0.11 valid=5s`) with a variable upstream (or an equivalent), so nginx picks up both gateway replicas and notices when one goes or returns.
    - `proxy_next_upstream error timeout http_502 http_503` for **idempotent methods only**, with short connect and read timeouts (connect 2 s).
    - Pass `Host`, `X-Forwarded-For`, `X-Forwarded-Proto`, `X-Request-Id`, `Authorization`, and the `traceparent` header.
    - A `/edge-health` location for its own healthcheck.
  - **Client IP for rate limiting:** behind the edge, the gateway sees nginx's IP as the remote address. Set the gateway's **trusted proxies** property (M3 / D-17) to the edge's network in HA mode only, so the per-IP sign-in limit still keys on the real client. Check this works (the IP sign-in limit still triggers in HA mode).
- **Gateway → service failover:** add Spring Cloud Gateway's **`Retry`** filter as a **default filter**:
  - **GET and HEAD only**, retrying on connection errors and on `502`/`503` from the service, 2 retries with a short backoff;
  - never `POST`, `PUT`, `PATCH` or `DELETE` (NFR-010: retries only for idempotent calls).

  The JVM's 5-second DNS cache plus the retry means a killed replica is skipped. If Reactor Netty's connection pool keeps reusing a dead connection, configure the pool (`maxIdleTime`, eviction) so the retry gets a fresh connection, and explain what you set.
  - **Circuit breakers are not in scope:** they're P3-RES-001, team member M4's story. Mention that in D-18.
- **Replica safety review.** With two replicas of identity, course and enrolment-assessment, check for things that run in every replica:
  - **identity-service's outbox relay (yours):** it must claim rows with **`SELECT ... FOR UPDATE SKIP LOCKED`** (or an equivalent atomic claim), so two replicas never publish the same row. If it doesn't already, fix it and add a test with two relays running at once.
  - **course-service's outbox relay and listeners (teammate):** check whether they're safe with two replicas. Duplicates are acceptable only if every consumer is idempotent. **Report** what you find, with file and line; don't change it.
  - **Scheduled jobs in any of the four services:** report which ones would run twice.
- **`scripts/lms.ps1`:** add `up -Ha` (or `up-ha`; pick one and document it), which uses both compose files. `down`, `ps`, `logs` and `rebuild` must work in HA mode too. The script remembers or detects the mode so `down` stops everything. Add **`make up-ha`** to the Makefile.
- **`tests/api/ha-drill.ps1`** (PowerShell 5.1), run against the HA stack:
  1. Log in once as learner1 (one sign-in, well under the rate limit).
  2. Send a steady stream of **GET** requests for about 40 seconds through `http://localhost:8080`. Use `HttpClient`, about 10 requests per second, which stays under the 100/min user limit; raise the limit for the drill with the M3 env overrides if needed, and say how. Rotate between:
     - `GET /api/v1/course/info`
     - `GET /api/v1/identity/info`
     - `GET /api/v1/enrolment/info`
     - `GET /api/v1/users/me`
     - `GET /api/v1/courses`
  3. Record each response's `instance` (where it's an `/info` call) and status code.
  4. At about 10 s, **`docker kill` one replica each** of course-service and identity-service. At about 20 s, kill **one api-gateway replica**. At about 30 s, run `docker compose ... up -d` to restore them.
  5. **Report:** total requests, failures (anything not 2xx), failures per phase, and **which instances answered**. Both replicas should appear before the kill and only one after it.
  6. **Pass when there are 0 failures** (NFR-001: zero failed requests beyond the retry window).

  If you can't get to zero, report the exact failures and their cause. Don't loosen the check without saying so.
- **Scale test (NFR-013):** with the HA stack up, run `docker compose ... up -d --scale course-service=3`. Show 3 different `instance` values from `GET /api/v1/course/info` (through the gateway, with a token). Then scale back to 2.
- **Run it all for real:**
  1. normal mode: `lms.ps1 up`, then all four scripts, then `down`;
  2. HA mode: `lms.ps1 up -Ha`, then all four scripts **through the edge**, `ha-drill.ps1`, and the scale test, then `down`.

  Report the HA start time and memory use (`docker stats --no-stream`, summarised).

### Task 4: Docs

- **`docs/HA.md`**, plain language for the presentation:
  - what runs twice and why those four;
  - the edge → gateway → service path;
  - how a dead replica is avoided (edge retries, Docker DNS with the 5 s cache, gateway retries for GETs);
  - why only GETs are retried;
  - what's shared (Postgres, Kafka, Redis), and that they're **single points of failure on one host** (HLD R-07; production would use managed or clustered versions);
  - how to run the drill;
  - drill results (fill in the real numbers from your run).
- **`platform/api-gateway/README.md`:** management port 8090, aggregated Swagger and how to add a service to the dropdown, the Retry filter.
- **Root `README.md`:** add `lms.ps1 up -Ha`, the aggregated Swagger URL, and the drill and swagger-check scripts to "Run locally".
- **`docs/ASSUMPTIONS.md`:**
  - **add D-18 "High availability":** the four replicated services and why; the edge nginx in HA mode only; host ports removed in HA mode; the retry rules; the gateway's trusted proxies; the outbox claim rule; circuit breakers left to P3-RES-001; and that shared infrastructure is a single-host limitation;
  - **add D-19 "API documentation":** aggregated Swagger at the gateway, the relative server URL, off in prod;
  - update the D-17 note about `/actuator/prometheus` (now on 8090, internal);
  - add a note for team member M6: in HA mode Prometheus should discover replicas with `dns_sd_configs` on the service names, scraping `:8090` for the gateway and the service port for services.

**Commit 3** here.

## Commits

You make these three commits. Albert pushes.

1. `feat(services): relative OpenAPI server URL and instance id in /info; gateway metrics on internal port 8090` — after Task 1. Includes this milestone file.
2. `feat(gateway): aggregated Swagger UI for all services with swagger-check script` — after Task 2.
3. `feat(infra): HA mode with replicas, edge proxy and GET retries; ha-drill and docs` — after Task 4 (Task 3 code and Task 4 docs together).

If a fix is needed for something already committed, put it in the next commit. If the fix comes after commit 3, make one final `fix: ...` commit and say so.

## Acceptance checks

| Check | Expected |
|---|---|
| `.\mvnw.cmd verify`, all 6 services + gateway | passes; report gateway and identity tests and line/branch %; others pass/fail |
| Normal mode: smoke, identity-flow, gateway-security, swagger-check | all pass |
| Aggregated Swagger | `/swagger-ui.html` on 8080 → 200; dropdown has 6 services; path sets match each service's own (report counts) |
| Gateway metrics | `docker exec` (or a throwaway curl container on `lms-net`) → `api-gateway:8090/actuator/prometheus` → 200 without a token; `localhost:8080/actuator/prometheus` → not served |
| HA mode `lms.ps1 up -Ha` | every replica healthy; report start time and total memory |
| HA mode: the four scripts through the edge | all pass, including the IP sign-in limit (real client IP) |
| `ha-drill.ps1` | **0 failed requests**; report totals, per phase, and the instances seen |
| Scale to 3 | 3 distinct `instance` values for course-service |
| Outbox claim (identity) | two-relay test passes; no duplicate publish |
| Replica safety report (teammate code) | findings listed, with file and line (or "none") |
| `git log --oneline -3` | the 3 commits above |
| `git status` | clean |

## Known gotchas

- **`deploy.replicas` with fixed `container_name`** isn't allowed. The services don't set `container_name` now; keep it that way. Container names become `lms-course-service-1`, `lms-course-service-2`.
- **`ports: !reset []`** needs Docker Compose v2.24 or later. Check `docker compose version`. If it's older, restructure so the base file doesn't publish those ports and a dev-only override does, and explain.
- **Docker DNS** returns every replica's IP for a service name. nginx without `resolver` plus a variable upstream resolves **once at startup** and never notices changes.
- **Reactor Netty** may keep pooled connections to a dead IP. The retry must actually reconnect. Test with the drill rather than assuming.
- **springdoc WebFlux UI in a gateway:** the UI's `/v3/api-docs/<service>` URLs must not clash with springdoc's own `/v3/api-docs` (turn the gateway's own API docs off or move them), and the Swagger UI's config URL must be public.
- **Testcontainers and the management port:** tests calling actuator now need the management port (`@LocalManagementPort` or `local.management.port`).
- **Windows PowerShell 5.1:** for the drill, use `System.Net.Http.HttpClient` with timeouts (5 s) so one hanging request doesn't stall the loop; parse JSON with `ConvertFrom-Json`.
- **Killing a gateway replica** drops its in-flight requests. Only nginx's `proxy_next_upstream` for idempotent methods saves those. That's why the drill uses only GETs.

## Final report

Keep it short, in this order:

1. **Check results:** every acceptance check, with real results. If you didn't run a check, say "not run" and why.
2. **What you built** in a few bullets, plus **decisions not covered by this file** and why.
3. **HA drill results:** totals, failures per phase, instances seen before, during and after, and the scale-to-3 output.
4. **Replica safety findings** in teammate code: file, line, risk, suggested fix (for Albert to pass on).
5. **Commits made:** `git log --oneline`.
6. **PR description** for `module/m1-identity` → `dev`, filled in using `.github/pull_request_template.md`. Close P3-API-001 and P3-HA-001 with their issue numbers (`gh issue list` if it works; otherwise leave them for Albert).
7. **Merge commit message:** title and description.
8. **Discord message** (written as if already merged):
   - pull `dev`;
   - one Swagger for everything at `http://localhost:8080/swagger-ui.html` (log in via identity, then Authorize);
   - `.\scripts\lms.ps1 up -Ha` for HA mode;
   - `/info` shows `instance`;
   - replica safety findings for the owners concerned;
   - the M6 Prometheus note.
9. **Explain it simply,** for the presentation:
   - aggregated Swagger and why the relative server URL matters;
   - what happens when a replica dies mid-traffic;
   - why only GETs are retried;
   - why the outbox needs `SKIP LOCKED` with two replicas;
   - the single-host limitation;

   plus **likely instructor questions** with short answers:
   - is this real HA;
   - what about Postgres or Kafka going down;
   - how would Kubernetes change this;
   - why not retry POSTs;
   - how do you know requests are spread across replicas.
