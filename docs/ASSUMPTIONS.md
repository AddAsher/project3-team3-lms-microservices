# Project 3 — Assumptions and Design Decisions

The instructor provided three documents that disagree in places:

- **HLD/LLD** — `Project3_LMS_Microservices_HLD_LLD.md` (also given as a PDF)
- **Workbook** — `Project3_LMS_Product_and_Sprint_Backlog.xlsx`
- **Guidelines** — `Repository_and_Implementation_Guidelines.docx`

The instructor asked the team to choose what is best and to record each choice. This file lists those choices. Each one gives the decision and why. If the team changes a decision, edit it here and note the date.

Status: agreed at the Day 1 architecture workshop (Sprint 1, D1).

---

## A-00 Which document takes precedence

1. **This file** comes first.
2. **HLD/LLD and the workbook** come next. They are the detailed design, and every backlog story and acceptance criterion points to them.
3. **The guidelines doc** comes last. It is advice. We adopted it where it improves the design (trunk-based branching, the `contracts/` folder, no shared entity library, spreading infra work across members).

## D-01 Framework versions: Spring Boot 4.1.x, not 3.5.x

- **Decision:** Java 21, Spring Boot 4.1.x, the Spring Cloud release train that matches it (check on start.spring.io), and Spring AI 2.0.x. All services use the same versions through the Spring Boot parent POM and the Spring Cloud BOM.
- Compiled for Java 21 (`release 21`); builds on JDK 21 or 25.
- **Why:**
  - The HLD names Spring Boot 3.5.x, but open-source support for 3.5 ended on June 30, 2026, and 3.5 no longer gets security patches.
  - Spring AI 2.0 requires Boot 4.
  - Our CI security gate fails on critical or high vulnerabilities, so an unpatched framework would block every build.
- **Cost:** Boot 4 changed some artifact names, for example the Spring Cloud Gateway starter. Some tutorials still show 3.x code. Generate every service from start.spring.io with the same settings.

## D-02 Database: PostgreSQL with one database per service

- **Decision:**
  - PostgreSQL, not MySQL.
  - In **dev and test**, one Postgres container holds six databases (`identity_db`, `course_db`, `content_db`, `enrolment_db`, `review_db`, `notification_db`). Each database has its own user and password.
  - In **stage and prod-like**, the same images can point at separate containers. Only configuration changes.
- **Why Postgres:** The design depends on PostgreSQL features:
  - `jsonb` columns (questions, attempts, outbox).
  - A **partial unique index**, `UNIQUE (learner_id, course_id) WHERE status IN (...)`, which prevents duplicate enrolments. MySQL has no partial indexes.
- **Why one container in dev:** Six Postgres containers plus Kafka, Redis and the monitoring stack is too much for a 16 GB laptop.
- **What still counts as database-per-service:**
  - Each service connects only with its own user, and that user has no grants on other databases.
  - Each service runs its own Flyway migrations.
  - No query joins across databases.

## D-03 Branching: main + dev + one module branch per member

- **Decision:**
  - `main` is the stable, demo-ready build. It is updated from `dev` at the end of each sprint and tagged (`v0.1.0` after Sprint 1, `v1.0.0` after Sprint 2).
  - `dev` is the integration branch and the repo's default branch. Everyone pulls from it.
  - Each member has one long-lived branch: `module/m1-identity`, `module/m2-course`, `module/m3-content`, `module/m4-enrolment-assessment`, `module/m5-review`, `module/m6-notification`.
  - Members pull `dev` into their branch every morning. Their work is merged into `dev` by the integration lead (M1) using merge commits.
  - Nobody pushes directly to `dev` or `main`.
- **Why:**
  - This is the workflow the team already used in P2.
  - Pulling and merging daily keeps conflicts small, especially in shared files: `compose.yml`, gateway routes, `config-repo/` and `contracts/`.
  - Keeping `main` separate means a stable build is always available for the demo.

## D-04 Service discovery: no Eureka

- **Decision:** Services find each other by Docker Compose DNS names, for example `http://course-service:8082`. We do not build a `discovery-server`.
- **Why:**
  - Compose already provides DNS.
  - Eureka would be one more service to run and keep healthy.
  - The planned production target, Kubernetes, has its own service discovery.
- **Note:** When a service runs as several replicas, Docker DNS returns all of their addresses. Set the JVM DNS cache time (`networkaddress.cache.ttl`) low so requests spread across replicas. Every Dockerfile sets it to **5 seconds** through `/app/dns.java.security`, loaded with `-Djava.security.properties`. The gateway uses that JVM lookup for the services too, rotating over the replicas' addresses (Reactor Netty's own resolver would cache Docker's 600 s TTL; D-18).

## D-05 Observability: one Grafana stack; ELK optional

- **Decision:**
  - **Metrics:** Prometheus.
  - **Logs:** Loki, with logs shipped by **Grafana Alloy**.
  - **Traces:** **Grafana Tempo**.
  - **Dashboards:** Grafana.
  - Services send traces over OTLP.
  - **ELK** sits behind a Compose profile (`--profile elk`), is used in stage only, and is the first item cut if Sprint 2 runs short.
- **Why:**
  - Promtail, the log shipper in the HLD, reached end of life on March 2, 2026. Alloy replaces it.
  - Tempo shows traces inside Grafana, so we can jump between a log line and its trace in one tool.
  - Because traces use OTLP, switching to Jaeger only means changing an exporter endpoint.
  - This replaces "Jaeger" in NFR-012. The requirement is unchanged: every log line and span carries the same `traceId`.

## D-06 Spring AI quiz drafting

- **Decision:**
  - The code lives in **enrolment-assessment-service**, which owns assessments and questions.
  - **M2** implements it and **M4** reviews it.
  - Test and CI use a stub chat model, so no build calls a paid API.
- **Why:**
  - Data ownership decides where the code lives: drafted questions are written to the assessment database.
  - M4 already owns the saga and the outbox. Giving the AI work to M2 balances the load, which was the guidelines doc's reason for assigning Spring AI to M2.

## D-07 Repository layout and naming

- **Service names:** `identity-service`, `course-service`, `content-service`, `enrolment-assessment-service`, `review-service`, `notification-reporting-service`, plus `api-gateway` and `config-server`.
- **Spelling:** "enrolment" everywhere: code, URLs, topics, tables. This matches the API paths, events and schema in the HLD. Do not mix it with "enrollment".
- **Package root:** `com.syskan.lms.<service>`, where `<service>` is `identity`, `course`, `content`, `enrolment`, `review` or `notification` (the HLD's naming).
- **Ports:** each service uses the same port everywhere: locally, in Docker and in docs.

| Service | Port |
|---|---|
| api-gateway | 8080 |
| identity-service | 8081 |
| course-service | 8082 |
| content-service | 8083 |
| enrolment-assessment-service | 8084 |
| review-service | 8085 |
| notification-reporting-service | 8086 |
| config-server | 8888 |
| PostgreSQL | 5432 |
| Kafka | 9092 |
| Redis | 6379 |

- **Layout:** the HLD's layout plus the guidelines' `platform/` and `contracts/` folders:

```
project3-lms-microservices/
├── services/            # six business services, each its own Spring Boot app + pom.xml + Dockerfile
├── platform/            # api-gateway, config-server
├── contracts/
│   ├── openapi/         # one spec per service
│   └── events/          # JSON Schemas for Kafka event envelopes and payloads
├── config-repo/         # files served by config-server ({service}-{profile}.yml)
├── infra/
│   ├── compose/         # compose.yml + per-environment overrides
│   ├── observability/   # prometheus, grafana, loki, alloy, tempo, (elk)
│   ├── kafka/           # topic creation script
│   └── db/              # init script creating the six databases and users
├── frontend/            # React + TypeScript + Vite
├── tests/               # api (curl), e2e (Playwright), perf (k6)
├── docs/                # HLD/LLD, ADRs, runbook, this file
├── .github/             # workflows, CODEOWNERS, PR template
└── Makefile
```

## D-08 No shared Java library

- **Decision:**
  - No `common` module that services depend on, and no shared entities.
  - Services share only `contracts/`: OpenAPI specs and event JSON Schemas.
  - Each service has its own copy of the small pieces it needs (error model, correlation filter, security config), taken from the service template.
- **Why:** A shared JAR creates a dependency between services at build time and works against independent deployment.

## D-09 Config server reads from a folder

- **Decision:** In dev, config-server uses the `native` backend and reads `config-repo/` from a mounted volume. The `git` backend stays available through a profile.
- **Why:** In a monorepo the config is already under version control. The `native` backend avoids giving config-server git credentials, and a config change is picked up on restart without a separate commit.
- **What goes where:**
  - **Connection settings** (database URL, user and password; Kafka, Redis and JWKS addresses) come from **environment variables set by compose**. Each service's own `application.yml` has `localhost` defaults, so it also runs from the IDE.
  - **Behaviour settings** (log levels, actuator exposure, CORS, rate limits, feature flags, gateway routes) go in **`config-repo/`, per profile**.
  - Secrets never go in `config-repo/`; use `${ENV_VAR}` placeholders, which the service resolves from its own environment.
  - No `-test` files: tests never use config-server.
- **Precedence** (first wins): `<service>-<profile>.yml`, `application-<profile>.yml`, `<service>.yml`, `application.yml`. Spring Boot ranks every profile-specific file above every plain file, so to override a dev value for one service use `<service>-dev.yml`.
- **Security:** config-server has **no authentication in dev**. It is reachable only inside `lms-net` and on `127.0.0.1:8888`, and serves no secrets. **Follow-up for stage and prod:** add basic auth or mTLS, stop publishing the port, and consider the `git` backend with read-only credentials. Stage and prod-like no longer publish the port (D-22); authentication is still open.

## D-10 Infrastructure work split across members

The workbook assigns most platform work to M1. Following the guidelines, it is split as follows:

| Work | Owners |
|---|---|
| API gateway, JWT, RBAC, rate limiting | M1 (lead), M4 |
| Config server | M1 |
| Kafka, outbox, saga | M4 (lead), M6 |
| Prometheus, Grafana, Loki, Tempo | M6 (lead), M3 |
| GitHub Actions CI/CD | M1, M5 |
| Docker Compose | everyone; M1 coordinates |
| E2E and integration tests | everyone; M6 owns the Playwright suite |

## D-11 Test coverage

- **Decision:**
  - JaCoCo requires at least 95% line and branch coverage per service on new and migrated code, and the build fails below that.
  - Excluded from coverage: `*Application` main classes, `@Configuration` classes, generated code, and DTO records with no logic.
  - On Day 1 we measure coverage of the P2 monolith code. If that legacy code cannot reach 95% by D10, we report the gap and a dated plan to close it.
- **Why:** Code with no logic only adds to the coverage number. Tests on real behavior are what make the coverage requirement useful.

## D-12 Starting point: our own P2 code

- **Decision:** We extract services from our team's P2 monolith. P2 modules M1–M6 map to the six services in HLD §1.2. Characterization tests of the P2 code are written before each module is moved.

## D-13 Other HLD decisions kept as written

- Asynchronous enrolment: `202 Accepted` with status `PENDING`, and the client polls for the result. The saga is orchestrated and has a 30-second timeout.
- Kafka runs in KRaft mode with a single broker in dev and stage.
- RS256 JWTs with JWKS published by identity-service. Access tokens last 15 minutes, refresh tokens 7 days.
- If Sprint 2 slips, cut in the workbook's order, with ELK cut first (see D-05).

## D-14 Token issuer and audience

- **Decision:**
  - identity-service issues tokens with **`iss = lms-identity`** and **`aud = ["lms-api"]`**.
  - **Every service checks both**, as well as the signature (JWKS from identity-service) and expiry. A token from another issuer, or meant for another audience, gets 401. The gateway does the same check from milestone M3.
  - The values come from `JWT_ISSUER` and `JWT_AUDIENCE` (defaults `lms-identity` and `lms-api`), set in `.env.dev` and in `config-repo/application.yml`.
  - **Lifetimes:** access tokens 15 minutes (`exp - iat = 900`), refresh tokens 7 days, single use (rotated on every refresh). Services cache the JWKS for 5 minutes.
  - **`kid`:** every token header names its signing key with a `kid`, the RFC 7638 thumbprint of the public key. The JWKS lists the current key and, during a key change, the previous one (identity-service README, "Changing the key").
  - **Key storage per environment:**
    - dev (compose): `secrets/jwt_private.pem`, created by `lms.ps1 up` / `make up`, git-ignored, mounted as the compose secret `/run/secrets/jwt_private.pem` (`LMS_JWT_PRIVATE_KEY_PATH`). Never in an image.
    - dev outside compose, and tests: a temporary key generated in memory at startup (dev logs a warning).
    - stage and prod: mounted from the environment's secret store; identity-service refuses to start without it.
- **Why:**
  - HLD §4.9 lists `iss` and `aud` as token claims. Checking them stops a token signed for some other purpose (a future second issuer, a test tool) from being accepted just because the signature is valid.
  - The services build their own `JwtDecoder` (JWKS + default validators + issuer + audience) instead of using `issuer-uri`, which needs an OpenID discovery endpoint that identity-service won't have.

## D-15 Local stack

- **Decision:**
  - **One compose file for dev**, `infra/compose/compose.yml`: Postgres (six databases), Kafka, Redis, config-server, the six services and the gateway, on the `lms-net` network. Secrets and connection settings come from `.env.dev` (git-ignored, copied from `.env.example`).
  - **`scripts/lms.ps1` is the main command** (`up`, `down`, `ps`, `logs`, `rebuild`, `restart`, `reset`). The root `Makefile` has the same targets for Mac and Linux (`make up ENV=dev`). Stage and prod-like are overrides on top of this file, started with `up -Env stage|prod-like` (D-22).
  - **Observability** (team member M6) goes in its own file, `infra/compose/compose.observability.yml`, and **ELK** in another file later. Both are added with an extra `-f`; `compose.yml` stays the base.
  - **Kafka auto topic creation is off.** A one-shot `kafka-init` container runs `infra/kafka/create-topics.sh`, which creates every HLD §4.7 topic and its `.DLT` (3 partitions, replication factor 1). Services that use Kafka start only after it exits successfully. A new topic is added to that script, never created by a producer on first use.
  - **Topic consumers beyond HLD §4.7:** content-service also consumes `lms.enrolment.events` (group `content-service`; it keeps a local copy of who is enrolled, to check access to lessons, M3), and api-gateway consumes `lms.identity.events` (token revocation, D-17). Listed in the comments of `create-topics.sh`.
  - Ports: services and the gateway are published on the host for debugging; Postgres, Kafka (9094), Redis and config-server only on `127.0.0.1`.
- **Why:**
  - One command that works the same for everyone removes "works on my machine" problems before the demo.
  - Separate files keep the base stack small enough for a 16 GB laptop; the heavy stacks are added only when needed.
  - With auto-create off, a typo in a topic name fails loudly instead of silently creating a topic nobody consumes, and partition counts are the ones in the HLD, not the broker default.

## D-16 Identity design

- **Decision:**
  - **Seed users have fixed UUIDs** `00000000-0000-4000-8000-0000000000NN`, where `NN` is the P2 id (`...01` admin1, `...03` trainer1, `...08` learner1). Every service uses these ids in its own seed data ([`SEED_USERS.md`](SEED_USERS.md)). The 27 demo users are a Flyway repeatable seed loaded only in dev, test and stage, never in prod. The three roles are reference data with fixed UUIDs in migration `V2`.
  - **Roles are a set** (`user_roles`), not P2's single role. The token's `roles` claim is an array; the admin API replaces the whole set (`PATCH /admin/users/{id}/roles`, never empty).
  - **Role-change trade-off:** a role or status change revokes the user's refresh tokens at once, but an access token already issued keeps its old roles until it expires (at most 15 minutes). Services trust the token instead of asking identity-service on every request (P2 read the user from the database on every request). The gateway closes the window in M3 using the events below (D-17).
  - **`UserRolesChanged` event** (`userId`, `oldRoles`, `newRoles`, `changedBy`) is added to the HLD §4.7 list on `lms.identity.events`, next to `UserRegistered` and `UserStatusChanged`, for the gateway (M3) and notifications.
  - **`LMS_DB_URL` / `LMS_DB_USERNAME` / `LMS_DB_PASSWORD`** replace `DB_*` in every service. A developer machine with a global `DB_URL` (common from other projects) could otherwise point a service at the wrong database.
  - **First and last name** (`first_name`, `last_name`, 2-50 characters each) instead of the HLD's `full_name`: P2 and its frontend already use two fields, so the demo data and screens carry over unchanged.
  - **Passwords:** BCrypt, cost 10, as in P2 (HLD §4.9 says cost 12 or Argon2id). The seed hash is cost 10 and login stays fast on a laptop; raising the cost later only needs a new encoder setting, because BCrypt hashes carry their own cost.
- **Why:** Fixed ids let every team member write seed data that matches a real demo login. A role set matches the HLD's `user_roles` table. The token trade-off keeps services independent of identity-service at request time, which is the point of signed tokens.

## D-17 Gateway security

- **Decision:**
  - **The gateway checks every request first** (P3-GW-002, -003, -004), and **the services still check the token themselves** (defence in depth). Plain-language overview: [`security/gateway.md`](security/gateway.md); developer details: [`platform/api-gateway/README.md`](../platform/api-gateway/README.md).
  - **Token check:** RS256 signature with identity's JWKS, expiry, issuer and audience (D-14). The JWKS is cached **5 minutes**; an unknown `kid` refetches it at once, at most every 10 s. If the keys can't be fetched (2 s timeout) the answer is **503**, never an unchecked pass: there is no fallback to keys older than 5 minutes.
  - **Public without a token:** `POST /api/v1/auth/register`, `/login`, `/refresh`, `/logout` and CORS preflight. No token is read on these, so an expired token sent along with a refresh can't turn it into a 401. Everything else needs a token, unknown paths included (401 without a token, 404 with one).
  - **Gateway actuator on its own port (M4):** `management.server.port: 8090` serves `health` and `prometheus` without a token (nothing else since M5, P3-SEC-001, D-20). 8090 is **not published** to the host: the Docker healthcheck runs inside the container and Prometheus scrapes `api-gateway:8090` inside `lms-net`, so the metrics aren't public. Port 8080 serves no `/actuator/**` at all (401 without a token, 404 with one, like any unknown path). On 8090 only `/actuator/**` is open, and Spring Cloud Gateway routes nothing there.
  - **Identity headers:** client `X-User-Id` / `X-User-Roles` are removed and set from the token. `Authorization` is passed on unchanged.
  - **RBAC at the gateway** is an ordered list in config (`lms.gateway.rbac.rules`): method (or `*`) + path → `public`, `authenticated` or roles; first match wins; no match = any valid token. It is coarse (role only); owner and enrolment checks stay in the services. It follows the HLD §4.9 matrix and is **never stricter than the HLD**. Where the code has paths the matrix doesn't, rules were added from the services' `@PreAuthorize`:

    | Path | HLD §4.9 | Service code | Gateway rule | Effect |
    |---|---|---|---|---|
    | `POST /assessments/{id}/questions/ai-draft` | TRAINER, ADMIN | `hasRole('TRAINER')` | TRAINER,ADMIN (HLD) | an admin passes the gateway and gets 403 from the service |
    | `PATCH /modules/{id}/order` | TRAINER, ADMIN | not implemented; the code has `PUT /courses/{id}/modules/order` and `PUT /modules/{id}/lessons/order` | both code paths, TRAINER,ADMIN; the HLD rule was removed in M5 (no service serves it) | none |
    | `GET /courses/{id}/content` | authenticated | not implemented; the code has `GET /courses/{id}/modules` (`isAuthenticated()`) | code path, authenticated; the HLD rule and its route path were removed in M5 (no service serves it) | none |
    | `GET /courses/manage`, `PUT/DELETE /modules/{id}`, `PUT/DELETE /lessons/{id}` | not listed | `hasAnyRole('TRAINER','ADMIN')` | TRAINER,ADMIN | none |
    | `GET /lessons/{id}` | not listed | `isAuthenticated()` | authenticated | none |
    | `GET /courses/{id}/progress` | not listed | `hasRole('LEARNER')` | LEARNER | none |
    | `GET /courses`, `GET /courses/{id}` | authenticated | `hasAnyRole('LEARNER','TRAINER','ADMIN')` | authenticated | none (every user has one of the three) |
    | enrolments, assessments, attempts, reviews, notifications | as in the matrix | not implemented yet (only `/info`) | matrix rules kept | to re-check when those services add the endpoints |

  - **Errors** from the gateway use the services' JSON error shape, with codes `UNAUTHORIZED`, `INVALID_TOKEN`, `TOKEN_REVOKED`, `FORBIDDEN`, `RATE_LIMITED`, `SERVICE_UNAVAILABLE`, and **`X-Rejected-By: api-gateway`** on every 401, 403, 429 and 503 the gateway itself produced (never on a service's answer).
  - **Rate limits** (NFR-009), Spring Cloud Gateway's `RedisRateLimiter`: **100 requests/min per user** (`sub`, all routes together, every authenticated request) and **20/min per client IP on `/api/v1/auth/**`**. `RedisRateLimiter` counts per second in whole numbers, so a limit of N/min is replenish N tokens/s, burst 60N, 60 tokens per request: N requests at once, then one every 60/N s. Over the limit: 429 with `Retry-After` (whole seconds, at least 1). Client IP is the connection's address; `X-Forwarded-For` is believed only from `LMS_TRUSTED_PROXIES` (none by default; addresses or IPv4 ranges; the edge's fixed address in HA mode, D-18). Limits: `LMS_RATE_LIMIT_USER_PER_MINUTE`, `LMS_RATE_LIMIT_AUTH_IP_PER_MINUTE`.
  - **Token revocation:** the gateway consumes `UserRolesChanged` and `UserStatusChanged` from `lms.identity.events` (group `api-gateway`) and stores `lms:tokens-valid-after:{userId}` = the change's time in epoch seconds (the later value is kept; TTL 20 minutes, longer than the 15-minute access token). A token whose `iat` is earlier gets **401 `TOKEN_REVOKED`**. Measured on the dev stack: under 1 s from the admin's change. Broken messages are logged and skipped; the listener never retries and there is no DLT (a lost event costs at most the old 15-minute window).
  - **Same-second edge:** `iat` has whole seconds, so a token issued in the same second as the change, before it, still passes. Accepted: at most 1 second, and only for a token issued that second.
  - **Redis down → fail open:** no rate limiting and no revocation check, the request goes on, and a WARN is logged (at most once per 30 s per check). Redis commands time out after 500 ms and are refused at once while disconnected, so requests don't hang. A revocation event that arrives while Redis is down is logged and lost; that user's older tokens work until they expire (at most 15 minutes).
  - **Kafka down:** the gateway keeps serving; revocations wait until Kafka is back, then the consumer catches up from its committed offsets (a new consumer group starts from the earliest offset; events older than 20 minutes are skipped).
- **Why:**
  - One checkpoint at the edge turns bad requests away before they cost a service anything, and gives the frontend one consistent error shape. The services keep their own checks so a mistake in the gateway's rules can't open a hole.
  - Config-driven rules keep the role table in one readable place, next to the routes, with a test row for every rule and every kind of caller.
  - Fail open on Redis: Redis only holds the extras (counters, revocation markers); the token itself is still fully checked. Locking every user out because a cache is down would hurt more than a short time without rate limits. The WARN tells the team to fix it.
  - Fail closed on the JWKS: without keys the gateway can't tell a real token from a forged one, so it must not guess.
  - Revocation at the gateway closes D-16's 15-minute window without services calling identity-service on every request: one Redis read per request instead.

## D-18 High availability

- **Decision:**
  - **HA mode is a separate mode**, an override on top of the dev stack: `infra/compose/compose.ha.yml`, started with `.\scripts\lms.ps1 up -Ha` (or `make up-ha`). The normal `up` is unchanged. `down`, `ps`, `logs`, `rebuild`, `restart` and `reset` detect HA mode by the edge container, so they handle both modes; a plain `up` refuses to start while the HA stack runs. Plain-language overview and drill results: [`HA.md`](HA.md).
  - **Two replicas** of `api-gateway`, `identity-service`, `course-service` and `enrolment-assessment-service` (P3-HA-001): the entry point, sign-in and token keys, the catalogue, and enrolment, which is the path the HLD's availability goal (NFR-001) is about. content, review and notification-reporting stay single: losing one for a moment does not stop a learner from signing in, finding a course and enrolling.
  - **Host ports of those four are removed** in HA mode (`ports: !reset []`): two replicas can't share a host port. Everything goes through the edge on 8080; scripts that need a service directly use `docker exec` (smoke, identity-flow, swagger-check fall back to it).
  - **Edge: nginx** (`nginx:1.30-alpine`, `infra/edge/nginx.conf`), **in HA mode only**, published on host 8080 in front of the two gateways. It finds them through Docker's DNS with a **variable upstream** (`resolver 127.0.0.11 valid=5s`, `set $gateway api-gateway; proxy_pass http://$gateway:8080`): the name is resolved per request, answers cached 5 s, and requests spread over every address. It connects with a 2 s timeout and sends a request that failed to connect, timed out or got a 502/503 to the other gateway: **idempotent methods only** (nginx's default; `non_idempotent` is not set). An `upstream` block with `server api-gateway:8080 resolve` was tried first and dropped: when the DNS refresh removed a killed gateway while a request to it was still connecting, nginx answered 504 instead of trying the other one (4 failures in the first drill). With the variable, each request keeps its own address list, so the retry always has the other gateway; the cost is up to 2 s extra for a request that tries the dead address in the first 5 s. It passes `Host`, `X-Forwarded-For`, `X-Forwarded-Proto`, `X-Request-Id`, `Authorization` and `traceparent`. Its own healthcheck is `/edge-health`.
  - **Trusted proxies:** the edge and the gateways share their own network, `edge-net` (`lms-edge-net`, subnet `LMS_EDGE_SUBNET`, default `10.89.0.0/24`), where the edge has a **fixed address** (`LMS_EDGE_IP`, default `10.89.0.200`). In HA mode `LMS_TRUSTED_PROXIES` is that one address, so the gateway believes `X-Forwarded-For` only from nginx and the per-IP sign-in limit keys on the real client (the right-most address that is not the edge). **Not the whole subnet:** traffic from the host reaches nginx from the network's gateway address (`10.89.0.1`), which is inside the subnet; trusting the subnet would make the gateway skip that address and believe whatever the client wrote in `X-Forwarded-For`. `gateway-security.ps1` check 11 found exactly that in the first HA run and now guards it. `LMS_TRUSTED_PROXIES` also accepts IPv4 ranges (CIDR), for a real proxy network. In normal mode it stays empty.
  - **Gateway → service retries** (NFR-010): Spring Cloud Gateway's `Retry` as a default filter, **GET and HEAD only**, on a connection error (`IOException`) or a 502/503 from the service, 2 retries, 100 ms then 200 ms backoff. Never POST, PUT, PATCH or DELETE. 500 and 504 are not retried.
  - **A service that can't check a token answers 503, not 500** (template `RestAuthenticationFailureHandler`): when identity-service's keys can't be fetched, typically a service that has just started asking an identity replica that is restarting, the request gets 503 `SERVICE_UNAVAILABLE` with `Retry-After: 1` and `Connection: close`. The gateway retries a GET on a new connection, which goes to another replica. Found by the HA drill: before this, Spring Security's unhandled `AuthenticationServiceException` became a 500, which (correctly) is not retried.
  - **Replica choice in the gateway:** a custom address resolver (`ReplicaRotatingResolverGroup`) uses the JVM lookup (5 s cache, D-04) and rotates over all addresses, one per new connection. Reactor Netty asks for all addresses and connects to the first, trying the others only if that fails, so the list starts with the replica whose turn it is and the rest follow as fallback (the first version returned the plain sorted list, so every connection went to the same replica; a manual check after the drill caught it, and a test with a real Reactor Netty client now guards it). Reactor Netty's default resolver would cache the name for Docker's DNS TTL (600 s) and always use the first address. Connections live at most 5 s (`max-life-time`, `max-idle-time`, eviction every 5 s), so new connections keep spreading load and a removed replica's connections are not kept.
  - **Things that run in every replica must be safe twice.** Outbox relays claim rows with an atomic claim: identity's relay runs under a transaction-scoped Postgres advisory lock (`pg_try_advisory_xact_lock`), so only one replica publishes at a time and rows go out once and in order (`SELECT ... FOR UPDATE SKIP LOCKED` would also be correct, but lets two replicas publish one user's events out of order). `IdentityOutboxTwoRelaysTest` runs two relays at once. course-service's relay uses the same lock; its saga listener stores one reply per command (`ON CONFLICT DO NOTHING`), so a redelivered command gets the identical reply. Kafka consumer groups share partitions across replicas, so a listener runs once per message, not once per replica. Every consumer must still be idempotent (deduplicate on `eventId`): delivery is at least once.
  - **Circuit breakers are not part of this:** they are P3-RES-001 (team member M4).
- **Why:**
  - A second replica is only useful if traffic moves off a dead one by itself: the edge does that for the gateways, and the gateway's resolver and retry do it for the services. Only reads are retried, because retrying a write that may already have happened could do it twice.
  - The edge exists only in HA mode, so the everyday dev stack keeps one less container and the gateway is still on 8080 in both modes (same URL for the frontend and the scripts).
- **Limitation:** Postgres, Kafka, Redis and config-server are still **one container each on one host**: single points of failure (HLD R-07). Production would use managed or clustered versions (and Kubernetes instead of Compose). HA mode shows that the application tier survives losing a replica, not that the whole system does.
- **Note for team member M6 (Prometheus):** in HA mode one static target per service only reaches one replica. Discover replicas with `dns_sd_configs` on the compose service names (type `A`, Docker DNS returns every replica's address): port `8090` for `api-gateway`, the service port for the services (8081-8086), `metrics_path: /actuator/prometheus`. The gateway's metrics are only on 8090 inside the network (D-17).

## D-19 API documentation

- **Decision:**
  - **One Swagger UI for all services at the gateway:** `http://localhost:8080/swagger-ui.html` (springdoc `springdoc-openapi-starter-webflux-ui`, the gateway's only new dependency). Its dropdown lists the six services; each loads `/v3/api-docs/<service>`, which a gateway route (`api-docs-<service>`, before the API routes) forwards to that service's `/v3/api-docs`. The full service name is used in the path, the same as `spring.application.name`.
  - **Relative server URL:** every service's OpenAPI document has the server `/` (`lms.openapi.server-url`, in the template's `OpenApiConfig`), so "Try it out" calls the host the page was loaded from: the gateway, with the usual token and role checks. A service's own Swagger page (normal mode) calls that service directly.
  - The UI, its static files and the API documents are **public** (RBAC `public` rules): they describe the API, they don't call it. The gateway publishes no API document of its own.
  - **Off in prod:** `config-repo/api-gateway-prod.yml` turns off the UI, springdoc's endpoints and the six routes (`lms.gateway.api-docs.enabled: false` sets the routes' `enabled`).
  - `tests/api/swagger-check.ps1` checks the running stack: the dropdown has six entries, and each document read through the gateway has the same endpoints as the service's own (NFR-018).
- **Why:** one place to read and try the whole API, with real tokens, through the real entry point. Relative URLs keep the documents right behind any host name (localhost, the edge, a stage domain) without per-environment config.

## D-20 CI and security scanning

How to read a run and the branch-protection steps: [`CI.md`](CI.md). The scans, ignore files and headers in plain
words: [`security/hardening.md`](security/hardening.md).

- **Decision (M5):**
  - **Two GitHub Actions workflows** (P3-CI-001, P3-SEC-001): `ci.yml` (build and test, template parity, the whole stack with the API scripts) and `security.yml` (secrets, dependencies, images, hardening). Both run on pull requests into `dev` and `main`, on pushes to them and by hand; `security.yml` also runs every Monday, so a new CVE in an image nobody changed is still found. Only `actions/*`, `dorny/paths-filter`, the Trivy Docker image and the gitleaks Docker image are used, pinned to a major version (the scanner images to an exact version). No repository secrets: the stack job writes its own throwaway `.env.dev` (random passwords) and JWT key on the runner.
  - **Path-filtered builds on PRs, full builds on dev/main.** On a PR, `build` runs only for the projects whose folder changed, all six services when a template file changed, all eight when `ci.yml` changed; the stack job runs only when something it starts or tests changed. Image scans follow the same rule, and the dependency scan runs when a pom or package file changed. A push to `dev` or `main`, a manual run and the weekly run build and scan everything. Why: a one-service PR costs about 29 minutes instead of about 98 (estimates in `CI.md`), and the full run after every merge still catches what the filter skipped.
  - **No HA in CI.** The stack job starts the normal dev stack (`lms.ps1 up`), not HA mode: HA needs more memory than a standard runner has and the drill takes minutes. `ha-drill.ps1` and `ha-scale.ps1` stay manual (D-18).
  - **PowerShell 7 support.** The stack job runs `lms.ps1` and the API scripts in `pwsh` on Linux. The scripts now share `tests/api/lib/http.ps1` (one `HttpClient` code path, because `Invoke-WebRequest` reports errors differently in 5.1 and 7) and build paths with `Path.Combine`. Both versions are checked: 5.1 on Windows, 7 with `tests/api/run-in-pwsh7.ps1` (Docker, no install). Why both: the team works on Windows with 5.1 built in; CI and Mac/Linux use 7.
  - **Template parity in CI:** `scripts/check-template.ps1` compares every template file of the six services with identity-service's after the `new-service.ps1` renames (D-13).
  - **Trivy for dependencies and images, instead of OWASP dependency-check.** One tool scans the Maven dependencies (every `pom.xml` and `frontend/package-lock.json`) and the built images (Ubuntu packages and the jars inside). dependency-check needs an NVD API key (a repository secret) and a 10+ minute database download per run. Trivy reads the dependencies' poms from `~/.m2` (`--offline-scan`), because Maven Central answers a scan of eight projects with HTTP 429; the script and CI resolve each project with its Maven wrapper first.
  - **gitleaks** (Docker image, not the licensed action) with `.gitleaks.toml`: the default rules plus narrow allowlists for false positives. On a PR it scans only the PR's commits; otherwise the whole history.
  - **What fails:** a **CRITICAL or HIGH** finding **with a fixed version available** (`--severity CRITICAL,HIGH --ignore-unfixed --exit-code 1`), any gitleaks finding, and any hardening problem. The severities are never lowered to make a run pass.
  - **Ignore policy:** a finding is accepted only if no fix exists or it is a genuine false positive, in `.trivyignore` (CVE id, reason, date) or `.gitleaks.toml` (rule, path and value, reason), and listed in `hardening.md`. Findings that have a fix are fixed: dependencies through the Spring Boot / Spring Cloud BOM properties, or, when the BOM has no newer version yet, a `<dependencyManagement>` pin with a comment saying when to remove it; base images by rebuilding with the newest tag and the runtime stage's `apt-get upgrade`. A finding in a teammate's pom is reported to its owner, not changed by M1.
  - **Same scans locally:** `scripts/security-scan.ps1` runs every scan in Docker with the same images and settings as CI (5.1 and 7); the workflow calls the same script.
  - **Security headers at the gateway** (P3-SEC-001), one global `WebFilter` (`SecurityHeadersWebFilter`), on every answer: the services', the gateway's own errors and the Swagger UI. `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'` for the API (JSON is never a page); the Swagger UI paths (`/swagger-ui.html`, `/swagger-ui/**`, `/webjars/**`) get a policy allowing only the gateway itself (`script-src 'self'`, `style-src 'self'` plus the hash of the logo's one inline stylesheet, `img-src 'self' data:`, `connect-src 'self'`). **No `'unsafe-inline'`**: the UI has no inline script, and the hash is checked against the bundled Swagger UI by a test. `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, `Permissions-Policy` with camera, microphone, location, motion sensors, payment and USB off; Spring Security's `X-Frame-Options: DENY` stays. Each header is set once, replacing a copy a service may send.
  - **No HSTS yet.** `Strict-Transport-Security` only means something over HTTPS, and the stack speaks plain HTTP; Spring Security already sends it only on HTTPS requests. **Closed in ME7:** the stage and prod-like edge terminates TLS and sends it on HTTPS answers (D-22).
  - **Actuator: only `health` and `prometheus`** in every service, the gateway's management port (8090) and config-server; `config-repo/application.yml` says the same. `/actuator/info` and every other endpoint are 404 (on a service port without a token they are 401 first, like any unknown path). Health probes (`/actuator/health/readiness`, `/liveness`) are unchanged. config-server has `UnexposedActuatorPathFilter`, because a path such as `/actuator/info` would otherwise reach its own `GET /{application}/{profile}` and return the shared config of an application called "actuator". The `info.app.*` properties stay: `GET /api/v1/<pkg>/info` and the OpenAPI document read them.
  - **NFR-008 checked automatically:** `scripts/check-hardening.ps1` (the `hardening` job and `security-scan.ps1`) fails if any config exposes another actuator endpoint, a CORS origin list has a wildcard or Java code allows every origin, or the prod profile leaves Swagger on. The running stack is checked by the tests (`ActuatorIntegrationTest`, `ManagementPortTest`, `ConfigServerIntegrationTest`, `SecurityHeadersTest`) and `gateway-security.ps1` check 12 and `swagger-check.ps1` check 1b in the stack job.
  - **`ci-ok` and `security-ok`** are summary jobs that pass when every job passed or was skipped by the path filter. Branch protection requires only these two: a required job that is skipped would stay "waiting" forever.
  - **The frontend job** was commented out in `ci.yml` until `frontend/` existed; ME8 turned it on (D-24).
  - **Not in M5 (future work):** **P3-CI-002**, pushing images to GHCR, deploying to a self-hosted runner and rolling back; **P3-ENV-002**, the stage environment; TLS and HSTS in stage; image signing; an SBOM per image; automated dependency update PRs.
- **Why:** every PR gets the same checks the team runs by hand, in one place, and a red check names the job and the file. A scan that fails only on fixable CRITICAL/HIGH findings is something the team can always act on; one that fails on everything gets ignored. An endpoint nobody uses is only something to leak or attack: health is needed by Docker and the HA edge, prometheus by M6's monitoring, nothing reads `info`.

## D-21 Performance testing

How to run the tests and read their output: [`tests/perf/README.md`](../tests/perf/README.md). The latest results in plain words: [`perf/REPORT.md`](perf/REPORT.md).

- **Decision (ME6, P3-TST-005):**
  - **k6, in Docker** (`grafana/k6`, pinned to an exact version in `tests/perf/run.ps1`), never installed on a machine. `run.ps1` attaches the k6 container to the stack's network (`lms-net`, or `lms-edge-net` through the edge in HA mode), so it reaches the gateway by its compose name, and writes the summary JSON, k6's HTML dashboard report and a `docker stats` snapshot.
  - **Three tests, one workload** (`tests/perf/lib/workload.js`): **load** (ramp to 100 virtual users, hold 5 minutes: NFR-003, NFR-004, NFR-011), **stress** (the same mix up to 200, then 300 virtual users: NFR-005) and **perf-smoke** (50 virtual users for 60 s, reads only: HLD §6). The mix is 60% catalogue reads, 20% content reads, 10% `/users/me` and 10% writes (an enrolment followed by polling its saga, or a progress update), with a 0.25-0.5 s pause per iteration: NFR-004's 200 requests/s from 100 users leaves 0.5 s per request on average. Requests carry a `name` tag (grouped path) for the per-endpoint table and a `kind` tag (`read`, `write`, `poll`, `auth`); NFR-003 is checked on `read` and `write`.
  - **Rate limits:** **load and perf-smoke raise them** through `LMS_RATE_LIMIT_USER_PER_MINUTE` and `LMS_RATE_LIMIT_AUTH_IP_PER_MINUTE` (D-17), for that run only: every k6 request comes from one container and 25 seed accounts, so with the normal limits (100/min per user, 20/min per IP on sign-in) these tests would mostly measure the rate limiter. **Stress keeps the normal limits**: its 429s are what NFR-005 expects. `run.ps1` reads the gateway's environment with `docker inspect` and refuses to start a test with the wrong limits, printing the exact commands. The limits themselves never change.
  - **Demo data stays intact:** `setup()` signs in each seed account once and the virtual users reuse the tokens (again only near the 15-minute expiry); seed users only read. The progress update sends the status a lesson already has (content-service writes nothing then). Enrolments use **throwaway learners** registered by the test (`k6-<run>-<vu>-<n>@lms.test`, a new one after the 11 published courses). After the runs, `.\scripts\lms.ps1 reset` removes them with everything else.
  - **What counts as a failure:** any status other than 2xx/3xx, except 409 and 429 on an enrolment and 429 anywhere (the rate limiter: expected under stress and absent with the raised limits, but still counted and reported), and any request without an answer within 10 s (a "hang" for NFR-005). The saga time is measured as the user sees it, from the enrol request to the poll that sees CONFIRMED or REJECTED; a saga still PENDING after 15 s is recorded with that time, so it raises the p95 instead of disappearing.
  - **CI: perf-smoke only, nightly on `dev` and by hand** (`.github/workflows/perf.yml`), **not on pull requests**, so PR feedback stays fast. It starts the stack like the CI `stack` job, with the raised limits for that job only, fails when a threshold fails, and keeps the results for 14 days. The full load and stress tests stay manual (7-10 minutes each).
  - **Thresholds are the HLD's targets** and are never lowered to make a run pass. A CI-only change (for the 2-CPU runner) would need the integration lead's OK and a line here.
- **Limitation: one laptop.** The load generator, the eight Java services, Postgres, Kafka and Redis share one machine (and in CI a 2-CPU runner), so the numbers say how this stack behaves on that machine, not what a deployment with separate hosts, managed Postgres and Kafka, and more replicas would do. HA mode adds replicas on the same CPUs, so it shows failover, not more capacity. The report says which numbers this affects.
- **Why:** k6 scripts are plain JavaScript in the repo, thresholds turn the NFRs into pass/fail checks, and the Docker image keeps everyone (and CI) on the same version with nothing to install. Raising the limits only through the existing overrides, only for the run and only where they would hide what is being measured, keeps the security settings as they are everywhere else.

## D-22 Environments

How to start each one, the certificate warning, backups and the drill results in plain words:
[`ENVIRONMENTS.md`](ENVIRONMENTS.md).

- **Decision (M1, ME7, P3-ENV-002):**
  - **Three compose setups on one host, one at a time,** each an override on top of the last, never a copy: **dev** (`compose.yml`, unchanged; `-Ha` adds `compose.ha.yml`), **stage** (`compose.yml` + `compose.stage.yml`) and **prod-like** (`compose.yml` + `compose.ha.yml` + `compose.stage.yml` + `compose.prod-like.yml`). `.\scripts\lms.ps1 up -Env dev|stage|prod-like` (default dev) and `make up ENV=...`. The other commands find the running environment from the file list compose writes on every container (label `com.docker.compose.project.config_files`) and refuse an `-Env` / `ENV=` that is not the running one; `up` refuses while another environment runs (same host ports). Each environment has its own volumes (`pgdata-stage`, `pgdata-prod-like`, ...), env file (`.env.stage`, `.env.prod-like`) and `secrets/<env>/`, so switching never touches dev's data. Merged files checked with `docker compose config`.
  - **test** has no compose override: it is the services' Testcontainers tests (`test` profile) and CI's `stack` job (the dev stack with a throwaway `.env.dev`, D-20). There is nothing for a fourth file to change.
  - **Profiles:** stage runs `stage`, prod-like runs `prod` everywhere (services, gateway, config-server), set in the env file. New config files: `application-stage.yml` (JSON logs), `api-gateway-stage.yml` (CORS), `course-service-stage.yml` (the demo catalogue: course-service loads it in dev from its own `application-dev.yml`, so stage needed a config-repo file to get it); `application-prod.yml` got JSON logs.
  - **One way in, with TLS:** an nginx edge (`infra/edge/nginx.tls.conf`, the HA edge's image) is the only container with host ports: **8443** the API (to the gateway, or both gateways in prod-like, with D-18's variable upstream and retries), **5443** the web app (to the `web` container), **8080** a `301` to `https://localhost:8443` (plus `/edge-health`). Plain HTTP sent to a TLS port also gets a `301`. **TLS 1.2 and 1.3 only.** The certificate is **self-signed** for `localhost` and `127.0.0.1` (825 days), made by `lms.ps1` / `scripts/env-init.sh` in a throwaway `alpine/openssl` container into `secrets/tls/`, shared by stage and prod-like, and mounted as compose secrets. **HSTS** (`max-age=31536000`) is added by the edge to HTTPS answers only (closes D-20's HSTS item). The gateway trusts `X-Forwarded-For` only from the edge's fixed address, as in D-18.
  - **Separate ports for the web app and the API** (5443 and 8443) instead of one host with path routing: an SPA route such as `/courses` can never collide with an API path, and each keeps its own security headers. **5173 is not published** in stage and prod-like (not redirected either): the web app has exactly one origin there, `https://localhost:5443`, and CORS allows only that one (stage: `api-gateway-stage.yml`; prod-like: `CORS_ALLOWED_ORIGINS` in `.env.prod-like`, which compose requires, so there is no default to fall back on). `http://localhost:5173` gets 403.
  - **Secrets are docker secrets, never environment variables:** files under `/run/secrets/`, from `secrets/<env>/` (git-ignored, random passwords made on first use). Postgres reads them through `*_FILE` variables; `infra/db/init/01-create-databases.sh` now reads `<VAR>_FILE` before `<VAR>` (dev still uses the variables). The services read them through **Spring's config tree**, turned on by the environment variable `SPRING_CONFIG_IMPORT=optional:configtree:/run/secrets/` that `compose.stage.yml` sets, not in `application.yml`: a file named `LMS_DB_PASSWORD` becomes the property of that name, so the existing `${LMS_DB_PASSWORD}` placeholder resolves. **No template file changed**, and dev doesn't see it. Each service gets **only its own** database password (its secret mounted under the name `LMS_DB_PASSWORD`). The `*_PASSWORD` keys stay in `.env.stage` with the marker value `docker-secret`, because `compose.yml` requires them (`${...:?}`); `compose.stage.yml` removes them from every container (`!reset`). Checked: no password from `secrets/<env>/` appears in `docker inspect` of any container.
  - **JSON logs** in stage and prod-like: Spring Boot structured logging, Elastic Common Schema (`logging.structured.format.console: ecs`), one object per line; the MDC's `traceId`, `spanId` and `requestId` become fields, `service.environment` says which environment. Dev keeps plain text.
  - **Sample data:** stage loads the **same synthetic seed as dev** (27 demo users with fake names and `@lms.test` addresses, a demo password, the demo catalogue and content). It is sanitized by construction: nothing in it is real. prod-like loads none.
  - **Bootstrap admin (prod-like):** identity-service (`BootstrapAdminRunner`, `BootstrapAdminService`) creates **one ADMIN** at startup **only if no active admin exists**, from the secrets `LMS_BOOTSTRAP_ADMIN_EMAIL` and `LMS_BOOTSTRAP_ADMIN_PASSWORD` (config tree again), under a transaction-scoped Postgres advisory lock so that two replicas starting together create it once. It is audited as `USER_REGISTERED` with no actor id and `actor: system`, and publishes `UserRegistered` through the outbox like a sign-up. When no admin exists it **fails fast**, stopping the startup, if a secret is missing under the `prod` profile (elsewhere that just means "not configured"), or if the password breaks the sign-up rules or the email belongs to another user; the message names the secret, never the value. `lms.ps1` makes the email (`admin@lms.local`) and a random password and prints the password once. Tested (unit and integration tests): created with no admin, skipped with one, prod fails fast, weak password refused, the audit row and the outbox event. The lock was seen working in prod-like: one replica logged "created", the other "an active admin exists".
  - **The web image is the same in every environment** (build once, P3-CI-002): the gateway URL is **runtime config**. At container start `frontend/nginx/40-lms-config.sh` (run by the nginx image's entrypoint) reads `LMS_API_BASE_URL`, refuses anything that is not a plain http(s) URL, and writes `/config.js` (`window.__LMS_CONFIG__ = {"apiBaseUrl": ...}`, served with `Cache-Control: no-store`) and the CSP's `connect-src`. `index.html` loads `/config.js` before the app; `src/services/runtimeConfig.ts` prefers it, then the build-time `VITE_API_BASE_URL`, then `http://localhost:8080`. The build arg stays the image's default, so dev is unchanged; stage and prod-like set `https://localhost:8443`.
  - **Resource limits** (`deploy.resources.limits`) on every container in stage and prod-like: each JVM 1.5 CPU / 768 MB, Postgres 2 CPU / 1 GB, Kafka 1 CPU / 1 GB, Redis 0.5 / 256 MB, web and edge 0.5 / 64 MB, backup 1 / 256 MB. About 8.5 GB for stage and 11.5 GB for prod-like (four more JVMs) at most, inside the 23 GB Docker Desktop has.
  - **Backups (NFR-002):** a `backup` service (compose profile `tools`, so `up` never starts it) runs `pg_dump -Fc` of the six databases into the named volume `pgbackups` (`<env>/<UTC timestamp>/`), keeping the last 7 runs; `lms.ps1 backup`, `scripts/backup.ps1` (for a scheduler) and `lms.ps1 restore <timestamp>` (stops the six services, recreates and restores each database, `up --wait`). **No nightly loop container:** a scheduled task calling `scripts/backup.ps1` does the same and also runs when nobody looks at the stack. **Backups stay on the same host**; production would ship each run elsewhere, encrypted.
  - **Recovery (NFR-002), measured with `scripts/recovery-drill.ps1` in prod-like:** after Postgres is killed, every container is healthy and a user registered just before can sign in again after **10.0 s** (crash) / **9.2 s** (`docker kill` + `docker start`), **RPO 0** (the user is there), no service restarted (their connection pools reconnect). Backup 1.6 s, restore 32-33 s until healthy. Target: RTO ≤ 2 min.
  - **`docker kill` is a manual stop.** Docker 29 records it like `docker stop`, so `restart: unless-stopped` does not restart the container (the first drill waited 5 minutes for nothing). A crash is not a manual stop: `SIGKILL` to Postgres's process from outside the Docker API (the drill's default) is restarted by the policy within a second. The drill's `-Kill docker-kill` does what an operator would after a `docker kill`: `docker start`.
  - **API scripts over HTTPS:** every script takes `-BaseUrl https://localhost:8443` and `-SkipCertificateCheck` (5.1 and 7). On 5.1 the shared `HttpClient` handler gets a small compiled C# callback (`Add-Type`): a PowerShell script block can't be the callback, because `HttpClient` calls it on a thread-pool thread with no PowerShell runspace. On 7 it is `HttpClientHandler.DangerousAcceptAnyServerCertificateValidator`. Used only when asked.
- **Why:**
  - Override files keep one description of the system: a service added to `compose.yml` is in every environment, and each override lists only what differs, so the differences are easy to review.
  - Stage is the place to see the deployment-only parts working (TLS, secrets as files, JSON logs, limits) with data everybody knows; prod-like adds what only production has (no demo data, a real first admin, strict CORS, no Swagger, replicas, backups) and shows it can recover.
  - Secrets as files can't leak through `docker inspect`, process listings or an error page that prints the environment; the config tree needs no code.
- **Limitations:** stage and prod-like run on the same laptop as dev, with a self-signed certificate (a real stage would have its own host, a CA certificate and a domain); Postgres, Kafka, Redis and config-server are still single (D-18), and config-server still has no authentication inside the network (D-09); backups don't leave the host. Images: built locally by `lms.ps1 up`, or since P3-CI-002 pulled by SHA from GHCR, the same digests in every environment (D-23).

## D-23 Delivery

The pipeline, the runner setup, GHCR visibility, rollback and the NFR-015 evidence in plain words: [`CD.md`](CD.md).

- **Decision (M1, ME7, P3-CI-002):**
  - **Build once, in GitHub Actions, after the merge.** `images.yml` builds the nine images (the eight Java apps and `web`) on every push to `dev` and pushes them to **GHCR** as `ghcr.io/addasher/lms-<name>:<full git SHA>` (plus the moving tag `dev`), with Docker Buildx and the GitHub Actions cache. No provenance or SBOM attachments, so each tag is one plain image manifest whose digest is what `docker pull` reports. Only code that passed `ci-ok` and `security-ok` and was merged is built; pull requests never publish. The `docker/*` actions (setup-buildx, login, build-push) join the actions D-20 lists; they are Docker's own, pinned to a major version.
  - **SHA tags, promoted by digest (NFR-015).** Deploys always pull by the full SHA: it names exactly one commit and never moves (`latest` or `dev` would). A version tag `v*` builds nothing: `images.yml` adds `:<version>` to the manifest the commit's SHA tag points to (`docker buildx imagetools create --prefer-index=false`, a carbon copy) and fails if the digest differs. The flag matters: by default imagetools wraps a single plain manifest in a new index, which has a new digest (tried: `sha256:0b42…` came out as `sha256:1db8…`; with the flag it stayed `0b42…`). If the tagged commit was never built, e.g. the `dev` → `main` merge commit, `scripts/image-source.sh` uses a parent with **the same git tree** (same files, so the same images); otherwise it refuses. `deploy-prod-like` refuses images whose digests differ from what `deploy-stage` just ran.
  - **Compose names:** `image: ${LMS_REGISTRY:-lms/}<name>:${LMS_IMAGE_TAG:-dev}`, `build:` kept. Unset (dev), the name is `lms/<name>:dev` as before and `lms.ps1 up` builds it. `lms.ps1 up -Tag <sha>` (or `make up TAG=<sha>`) sets `LMS_REGISTRY=ghcr.io/addasher/lms-` and the tag, pulls, and starts with `--no-build`; the other commands read the running image from the containers and keep it, `rebuild` refuses. The milestone's form `${LMS_REGISTRY:-lms}/<name>` would turn the prefix `ghcr.io/addasher/lms-` into the invalid `ghcr.io/addasher/lms-/<name>`, so the slash moved into the default.
  - **Packages public.** GHCR makes packages private even in a public repository; Albert makes the nine public once, so the runner pulls with no login and no token is stored on the PC. The images hold no secret (keys and passwords are mounted at run time, D-22; the web build runs the bundle check).
  - **CD on a self-hosted runner** (`cd.yml`, label `lms-local`) on Albert's PC, the one Docker host. Each deploy runs `scripts/deploy.ps1`: pull the nine images by SHA and record their digests; stop another environment if one runs (shared ports); `lms.ps1 up -Env <env> -Tag <sha>` (`up --wait`; Flyway migrates at service start, the seed applies per profile); `tests/api/smoke.ps1`; record the deployment. `deploy-dev` follows a successful Images run on `dev` (`workflow_run`, with its `head_sha`); `deploy-stage` follows a successful Release run for a `v*` tag; `deploy-prod-like` follows stage. **Why `workflow_run` and not `release: published`:** a release created with `GITHUB_TOKEN` raises no event for other workflows, so cd.yml would never see it; following the Release workflow's run works however the tag was made. Also by hand (`workflow_dispatch`: environment, SHA, `simulate_failure`). The job summary shows the SHA and digests deployed.
  - **Runner safety (public repository):** cd.yml never runs on `pull_request` or `pull_request_target`; `workflow_run` always uses the file from `dev`; a `plan` job on GitHub's runner decides what to deploy; every self-hosted job checks the repository and the ref (`dev`, `main`, `v*`) again; the SHA must be 40 hex characters and is the only thing checked out; values reach scripts through environment variables, never pasted into the script. Because a pull request runs its own workflow files, the settings are the real guard: approval required for all external contributors' fork PRs, the runner registered on this repository only, running as a normal user (not admin), stopped when not needed (interactive `run.cmd` for the demo). Nothing prints a secret (the logs are public): `lms.ps1` doesn't print the bootstrap admin's password when `GITHUB_ACTIONS` is set.
  - **The runner's own config folder.** The runner wipes its checkout on every job, so env files, secrets and `deploy-state.json` live in `%USERPROFILE%\lms-deploy` (`LMS_CONFIG_DIR`; compose finds the secret files through `LMS_SECRETS_DIR`, whose default is the repo's `secrets/`). The deploys share the Docker volumes of the `lms` project with Albert's own `lms.ps1 up`, so the folder gets a copy of his env files and secrets once (or the volumes are reset). Unset, nothing changes for developers.
  - **Approval through GitHub Environments** `dev`, `stage` and `prod-like` (free on public repositories). `prod-like` has **required reviewers = Albert** (HLD §6.1); the backlog item asks for "stage on release with approval", so `stage` gets Albert as required reviewer too. Deployment branches: `dev`, `main`, `v*` (`workflow_run` jobs run on the default branch).
  - **Rollback via `deploy-state.json`** (git-ignored, on the runner machine): per environment, `current` (the last deployment that passed: SHA, the nine digests, time, the run's URL), `previous` and `lastFailure`. When the start or the smoke test fails, `deploy.ps1` redeploys `current` (or `previous`, if the failed SHA was `current`), checks it and smoke-tests it again, and **the job fails either way**; both results are in the summary. `simulate_failure` makes the smoke step fail on purpose to prove it.
  - **Flyway on rollback:** an older image refuses to start on a database migrated by a newer one when the database has a migration the image doesn't know (content-service's runbook drill: an image from before `R__seed_content.sql`, "Detected applied migration not resolved locally"). The rollback, and only the rollback, adds `infra/compose/compose.rollback.yml`: `SPRING_FLYWAY_IGNOREMIGRATIONPATTERNS: "*:missing,*:future"` for the six services. Flyway needs a type before the colon (`*`); the milestone's `":missing,:future"` is invalid. Checked with a real pre-seed content-service image (`CD.md`). A rollback still can't undo a destructive migration: schema changes stay backwards-compatible for one release (expand, then contract).
  - **Release** (`release.yml`, HLD §6): on a `v*` tag, a GitHub Release with notes grouped from the conventional commits since the previous tag (feat, fix, perf, ...; breaking changes first), the image list, and the compose files and `.env.example` attached; `v0.*` and `-rc` tags are pre-releases. Albert creates tags; nothing in the pipeline does.
- **Why:**
  - Building once and promoting the digest means stage and prod-like run the bytes that were tested in dev, not a rebuild that could pick up a newer base image or dependency. A SHA tag ties every running container to one commit.
  - A local machine and not the cloud: the project runs on Docker Compose on one PC (D-15, D-22); the budget is zero; and a cloud deploy would need cloud credentials as repository secrets, which this public repository avoids entirely. A self-hosted runner lets GitHub drive the deploy while the stack stays where the team demos it.
  - `deploy-state.json` on the machine, not in git: it describes what runs on that machine, and committing it would need a write token on the runner and add a commit per deploy.
- **Limitations:** one host, so the three environments replace each other and a deploy needs the PC and the runner on; rollback goes back one version and uses the deploying commit's compose files; GHCR keeps every image (no clean-up policy yet); a teammate's PR (same repository) runs its workflows without approval, so workflow changes need review.

## D-24 Frontend

How to run it, the shared layer, and how each owner wires a module to the real API: [`FRONTEND.md`](FRONTEND.md).

- **Decision (ME8, M1):**
  - **The P2 frontend is reused** (D-12): React 19, TypeScript, Vite, Tailwind, axios, React Router, Jest and Cypress, copied from our P2 repository into `frontend/` (P2 `36fc2e0`) and adapted. No new UI framework or state library. One new dev dependency: `openapi-typescript` (generated types). It declares TypeScript 5 as its peer and has no release for TypeScript 6 yet, so `package.json` has an npm `overrides` entry that lets it use the project's TypeScript 6; it only reads the contracts and prints types, and the generated files type-check.
  - **One base URL: the API gateway** (`VITE_API_BASE_URL`, default `http://localhost:8080`); every call goes to `/api/v1/...` through it. The browser never calls a service directly, so the gateway's token checks, role rules, rate limits and CORS (origin `http://localhost:5173` only) apply to the app as to any client.
  - **Tokens:** the access token (RS256 JWT, 15 minutes) is kept **in memory only**; the refresh token (7 days, single use) in **`sessionStorage`** (`lms.refresh`), never `localStorage`, so it ends with the tab and a reload signs in again by refreshing. No token or password is logged or built into the bundle. A legacy P2 token key is deleted on start.
  - **Refresh:** a timer refreshes one minute before the access token expires; a request that gets **401 INVALID_TOKEN** refreshes once and is retried. Concurrent 401s share **one** refresh (single flight), because a refresh token can be used only once and a second use counts as reuse. A refused refresh ends the session ("Your session expired"). **401 TOKEN_REVOKED** (D-17: roles or status changed) never refreshes: the session ends with "Your access was changed. Please sign in again." 429 and 503 show friendly messages (with the wait from `Retry-After`); 423 shows the lockout time.
  - **IDs are UUID strings and a user has a `roles` array** (P3 identity), instead of P2's numeric IDs and single role. Role checks use "has any of"; the admin user page edits a set of roles.
  - **A mock switch per module** (`VITE_MOCK_IDENTITY`, `_COURSE`, `_CONTENT`, `_ENROLMENT`, `_REVIEW`, `_NOTIFICATION`; `VITE_USE_MOCK_API=true` mocks everything, Jest always does). Identity is real by default; the other five stay on their P2 mocks until their owners wire them (adapted only as far as the shared layer required). The identity mock behaves like P3 (rotating single-use refresh tokens, revocation) so mock and real mode test the same flows.
  - **Generated API types:** `npm run gen:api` runs openapi-typescript on each `contracts/openapi/<service>.yaml` into `frontend/src/api/types/<service>.ts` (committed, excluded from lint and coverage). `npm run check:api` fails when they differ from the contracts (in CI); `npm run compare:api` compares each contract with the running service's `/v3/api-docs` and reports differences per owner without changing anything. Review and notification-reporting have no contract yet, so their frontend types are hand-written; identity got its contract in ME7 (`contracts/openapi/identity-service.yaml`).
  - **Coverage gate unchanged at 95/90/95/95** (D-11); the mock data (`src/mocks/`) and the generated types are excluded.
  - **The web container** (`frontend/Dockerfile`, the `web` service in `compose.yml`): Node 22 builds the app (with the bundle check), `nginx:1.30-alpine` (the HA edge's version) serves it on **http://localhost:5173** as a non-root user on a read-only file system, with the SPA fallback, gzip, a year of caching for hashed assets, `no-cache` for `index.html`, and browser security headers (a Content-Security-Policy that allows scripts only from itself and calls only to itself and the gateway it was built for). The gateway URL is **runtime config** since ME7 (`/config.js`, written at container start from `LMS_API_BASE_URL`, D-22), so one image serves every environment; the build arg `VITE_API_BASE_URL` (`LMS_WEB_API_BASE_URL` overrides it) is only the image's default. It depends on no other container: the browser calls the gateway, and in HA mode the edge answers on the same address. `lms.ps1 up` starts it, `rebuild web` updates it; for hot reload, stop it and run `npm run dev` (one of them at a time: CORS allows only port 5173). HTTPS in stage and prod-like: https://localhost:5443 through the TLS edge (D-22).
  - **Bundle check:** `npm run check:bundle` fails if the built files contain the demo password, a seed email, a mock refresh token, the mock session code or a private key. It runs in CI and in the image build. A build with the identity mock on contains them, so the check is not empty.
  - **CI:** the `frontend` job in `ci.yml` (path filter: `frontend/**`, `contracts/openapi/**`, the workflow; everything on dev/main): Node 22, `npm ci`, ESLint, `check:api`, Jest with the coverage gate (numbers in the job summary), build, bundle check, and Cypress on the mocks (under a minute). `ci-ok` includes it. The `stack` job builds and starts the web container and checks the page, a client-side route and its headers. `security.yml` scans the web image with Trivy (`image (web)`), and the dependency scan reads `frontend/package-lock.json` (Trivy skips dev dependencies).
- **Known limits:** a duplicated browser tab copies `sessionStorage`, so both tabs hold the same refresh token; whichever refreshes second is refused (reuse) and signs out. The API-mode Cypress specs (`npm run test:e2e:api`) need the stack and run on a developer machine, not in CI.
- **Why:** the P2 app already had the pages, tests and accessibility work; changing only the API layer and the identity pages kept the 95% gate and let each owner wire their own module behind a switch, without blocking anyone. Memory plus `sessionStorage` limits what a script injected into the page could take to a short-lived token and a refresh token that dies with the tab, and the single-flight refresh is needed because P3 refresh tokens are single use.

## D-25 Knowledge Assistant (P4)

The P4 RAG API answers questions about course documents. It has its own repo; the chat page and the gateway routes are here.

- **Decision:**
  - **The browser only talks to the gateway**, as for every other module (D-24). The gateway checks the token and role, applies the rate limits and forwards four endpoints: `POST /api/v1/ask` (any signed-in role), and `POST /api/v1/documents`, `GET /api/v1/documents/{id}` and `POST /api/v1/reindex` (ADMIN). Nothing else of P4 can be reached, for example its `/docs`.
  - **P4 is optional.** No container waits for it. Without it these paths answer 503 and the page says so. Its address is `RAG_ASSISTANT_URI`.
  - **`/ask` may take 60 s**, because a language model can be slow; every other route keeps 10 s. The edge waits 62 s and the page 65 s, so the gateway's own 504 arrives first. A question is **never repeated automatically**: a second try would cost a second model call and could add the question to the conversation twice. The user presses Retry.
  - **Size limits:** 64 KB for a question and 21 MB for an upload at the gateway, 21 MB at the edge for uploads. P4's own limit is 20 MB per file; the extra 1 MB is for the rest of the form.
  - **The page sends only the question and the session id.** Who the user is comes from the token.
  - **The conversation stays in React state**: not in browser storage, not in a log. A reload clears it.
  - **Answers and source names are shown as plain text**, because they can contain text from uploaded documents, including HTML or a harmful link.
- **Known limits:**
  - Valid uploads are held in the gateway's memory while they are forwarded, because the default `Retry` filter keeps the body of every request. Only admins can upload.
  - A request without `Content-Length` skips the gateway's size check; P4 has to enforce its own.
  - An upload over 21 MB that arrives through the edge gets nginx's HTML 413 instead of our JSON one.
  - Stage and prod-like don't run P4, so the page shows "not available" there.
- **Why:** using the existing gateway, token and frontend parts means no second sign-in, no second CORS setup and one place for the rules.
