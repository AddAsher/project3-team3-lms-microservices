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
- **Note:** When a service runs as several replicas, Docker DNS returns all of their addresses. Set the JVM DNS cache time (`networkaddress.cache.ttl`) low so requests spread across replicas. Every Dockerfile sets it to **5 seconds** through `/app/dns.java.security`, loaded with `-Djava.security.properties`.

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
- **Security:** config-server has **no authentication in dev**. It is reachable only inside `lms-net` and on `127.0.0.1:8888`, and serves no secrets. **Follow-up for stage and prod:** add basic auth or mTLS, stop publishing the port, and consider the `git` backend with read-only credentials.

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
  - **`scripts/lms.ps1` is the main command** (`up`, `down`, `ps`, `logs`, `rebuild`, `restart`, `reset`). The root `Makefile` has the same targets for Mac and Linux (`make up ENV=dev`).
  - **Observability** (team member M6) goes in its own file, `infra/compose/compose.observability.yml`, and **ELK** in another file later. Both are added with an extra `-f`; `compose.yml` stays the base.
  - **Kafka auto topic creation is off.** A one-shot `kafka-init` container runs `infra/kafka/create-topics.sh`, which creates every HLD §4.7 topic and its `.DLT` (3 partitions, replication factor 1). Services that use Kafka start only after it exits successfully. A new topic is added to that script, never created by a producer on first use.
  - Ports: services and the gateway are published on the host for debugging; Postgres, Kafka (9094), Redis and config-server only on `127.0.0.1`.
- **Why:**
  - One command that works the same for everyone removes "works on my machine" problems before the demo.
  - Separate files keep the base stack small enough for a 16 GB laptop; the heavy stacks are added only when needed.
  - With auto-create off, a typo in a topic name fails loudly instead of silently creating a topic nobody consumes, and partition counts are the ones in the HLD, not the broker default.

## D-16 Identity design

- **Decision:**
  - **Seed users have fixed UUIDs** `00000000-0000-4000-8000-0000000000NN`, where `NN` is the P2 id (`...01` admin1, `...03` trainer1, `...08` learner1). Every service uses these ids in its own seed data ([`SEED_USERS.md`](SEED_USERS.md)). The 27 demo users are a Flyway repeatable seed loaded only in dev, test and stage, never in prod. The three roles are reference data with fixed UUIDs in migration `V2`.
  - **Roles are a set** (`user_roles`), not P2's single role. The token's `roles` claim is an array; the admin API replaces the whole set (`PATCH /admin/users/{id}/roles`, never empty).
  - **Role-change trade-off:** a role or status change revokes the user's refresh tokens at once, but an access token already issued keeps its old roles until it expires (at most 15 minutes). Services trust the token instead of asking identity-service on every request (P2 read the user from the database on every request). The gateway can close the window in M3 using the events below.
  - **`UserRolesChanged` event** (`userId`, `oldRoles`, `newRoles`, `changedBy`) is added to the HLD §4.7 list on `lms.identity.events`, next to `UserRegistered` and `UserStatusChanged`, for the gateway (M3) and notifications.
  - **`LMS_DB_URL` / `LMS_DB_USERNAME` / `LMS_DB_PASSWORD`** replace `DB_*` in every service. A developer machine with a global `DB_URL` (common from other projects) could otherwise point a service at the wrong database.
  - **First and last name** (`first_name`, `last_name`, 2-50 characters each) instead of the HLD's `full_name`: P2 and its frontend already use two fields, so the demo data and screens carry over unchanged.
  - **Passwords:** BCrypt, cost 10, as in P2 (HLD §4.9 says cost 12 or Argon2id). The seed hash is cost 10 and login stays fast on a laptop; raising the cost later only needs a new encoder setting, because BCrypt hashes carry their own cost.
- **Why:** Fixed ids let every team member write seed data that matches a real demo login. A role set matches the HLD's `user_roles` table. The token trade-off keeps services independent of identity-service at request time, which is the point of signed tokens.
