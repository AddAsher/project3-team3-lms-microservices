# Milestone M0: Service Template and Test Setup (P3 LMS, Team 3)

> **For Claude Code.** Read this whole file before changing anything. Also read `docs/ASSUMPTIONS.md` (the team's design decisions) and skim `docs/` for the HLD/LLD (`Project3_LMS_Microservices_HLD_LLD.md`, sections 3.3, 3.4, 4.1, 4.8, 4.9 and 7). Do the tasks in order, run the checks after each one, and stop and report if a check fails and you can't fix it without breaking a rule below.
>
> Naming: milestone numbers (M0, M1, M2…) are Albert's work sequence and are **not** team member numbers. Albert is team member **M1 (identity / platform / integration lead)**.

## Goal

Build one microservice template in `services/identity-service`. Then use a script to create the same skeleton for the other five services, so every teammate can start their service on Day 1 from the same base. This milestone covers backlog story **P3-TST-001**: JUnit 5, Mockito, Testcontainers and a JaCoCo gate, so that developers write failing tests first and the build enforces coverage.

No business logic in this milestone: no users, courses or tokens. Identity features come in a later milestone.

## Context

- Repo `project3-team3-lms-microservices`, a monorepo. The folders already exist: `services/`, `platform/`, `contracts/`, `config-repo/`, `infra/`, `frontend/`, `tests/`, `docs/`, `scripts/`, `.github/`. The empty folders contain `.gitkeep` files.
- Branches: `main` (stable), `dev` (integration, default branch), and one `module/*` branch per member. **You are on `module/m1-identity`.** Albert merges into `dev`.
- Decisions that apply here, from `docs/ASSUMPTIONS.md`:
  - **D-01:** Spring Boot **4.1.x** (latest patch) with the matching Spring Cloud release train. Compile for **Java 21** (`<java.version>21</java.version>`). That builds on JDK 21 or 25, so teammates who have JDK 25 from P2 don't need to reinstall. Docker runtime image: `eclipse-temurin:21-jre`.
  - **D-02:** PostgreSQL. Each service has its own database and user (`identity_db`/`identity_user`, `course_db`/`course_user`, `content_db`/`content_user`, `enrolment_db`/`enrolment_user`, `review_db`/`review_user`, `notification_db`/`notification_user`), with Flyway migrations per service.
  - **D-07:** service names `identity-service`, `course-service`, `content-service`, `enrolment-assessment-service`, `review-service`, `notification-reporting-service`. Spell it "enrolment" everywhere.
  - **D-08:** **no shared Java library.** Each service has its own copy of the error model, exception handler, correlation filter and security config. That's why this template exists.
  - **D-11:** at least 95% line **and** branch coverage per service, enforced by JaCoCo. Excluded: `*Application`, `@Configuration` classes, generated code, DTO records with no logic.
- **Package root:** `com.syskan.lms.<service>`, where `<service>` is `identity`, `course`, `content`, `enrolment`, `review` or `notification`. This is the HLD's naming. Record it in ASSUMPTIONS D-07 (Task 6).
- **Ports.** Each service uses its own port everywhere: locally, in Docker and in docs.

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

  Postgres is 5432, Kafka 9092, Redis 6379. Record these in ASSUMPTIONS (Task 6).
- Albert's machine runs Windows with PowerShell. Use `.\mvnw.cmd` from inside a service folder.

## Git rules

- **You make the commits. Albert pushes.** You may run `git status`, `diff`, `log`, `show`, `add` and `commit`.
- **Never** run `push`, `pull`, `fetch`, `merge`, `rebase`, `reset`, `checkout`/`switch` (to change branch), `stash`, `restore`, `revert`, `tag`, or anything that rewrites history.
- Before starting: run `git status` and confirm you're on `module/m1-identity` with a clean tree. If not, stop and report.
- Make **exactly the commits listed in "Commits"** below, at the points shown. Every commit must build and pass `.\mvnw.cmd verify` for every service it contains. Use Conventional Commit messages. Never commit `target/`, `.idea/`, `.vscode/`, `.env*` (other than `.env.example`), keys, or `.claude/`. Check `git status` before each commit.

## Hard rules

1. **Generate the starting project from start.spring.io** (its HTTP API, e.g. `https://start.spring.io/starter.zip?...`) with Spring Boot 4.1.x, Maven, Java 21, jar packaging. **Use the generated `pom.xml` as the source of truth** for starter names, BOM versions and the Maven wrapper. Boot 4 renamed and split several starters (for example the web MVC and test starters), so don't copy Boot 3 coordinates from memory. Initializr dependency IDs to include: `web`, `actuator`, `validation`, `data-jpa`, `postgresql`, `flyway`, `security`, `oauth2-resource-server`, `cloud-config-client`, `prometheus`, `distributed-tracing`, `testcontainers`. Add Lombok only if you use it.
2. **Other dependencies you may add:** `springdoc-openapi-starter-webmvc-ui` (the latest version that supports Boot 4; check Maven Central and its compatibility notes) and `jacoco-maven-plugin` (latest). Nothing else unless a check can't pass without it; if you add something, explain why in the report.
3. **No H2.** Integration tests run against real Postgres through Testcontainers (HLD §7.1).
4. **Secrets stay out of the repo.** No passwords in committed YAML except Testcontainers-managed ones. Use `${DB_PASSWORD}` with no default.
5. **Don't touch** `frontend/`, `platform/`, `infra/`, `config-repo/`, `contracts/`, `.github/`, or `scripts/github_bootstrap.py` / `scripts/backlog.json`. In `docs/`, you may only edit `ASSUMPTIONS.md` (Task 6) and add `docs/SERVICE_TEMPLATE.md`.
6. **Every class you write gets tests**, and each service must pass the coverage gate.
7. **Docker must be running** for Testcontainers. Check with `docker info` first. If it isn't running, stop and ask Albert to start Docker Desktop.

## Tasks

### Task 1: Create the identity-service skeleton

- Generate it into `services/identity-service`: group `com.syskan.lms`, artifact `identity-service`, package `com.syskan.lms.identity`, application class `IdentityServiceApplication`.
- Create these packages, each with a one-line `package-info.java` describing what goes in it (HLD §4.1):
  - `api` — controllers and request/response DTOs
  - `application` — use cases and transaction boundaries
  - `domain` — entities and business rules
  - `infrastructure` — repositories, Kafka, REST clients
  - `security`
  - `config`
  - `common` — error model, exception handler, filters
- **`src/main/resources/application.yml`** (local defaults; the per-environment config server files come in M1):
  - `spring.application.name: identity-service`
  - `server.port: ${SERVER_PORT:8081}`
  - **Config server:** `spring.config.import: optional:configserver:${CONFIG_SERVER_URL:http://localhost:8888}`. The service must start whether or not the config server is running.
  - **Datasource:** `${DB_URL:jdbc:postgresql://localhost:5432/identity_db}`, `${DB_USERNAME:identity_user}`, `${DB_PASSWORD}`.
  - **JPA:** `ddl-auto: validate`, `open-in-view: false`. Flyway enabled, location `classpath:db/migration`.
  - **Actuator:** expose only `health,info,prometheus`. Enable health probes so `/actuator/health/readiness` and `/actuator/health/liveness` exist.
  - **Graceful shutdown:** `server.shutdown: graceful` with a 20-second shutdown timeout.
  - **Swagger UI** at `/swagger-ui.html`, API docs at `/v3/api-docs`.
  - **Tracing:** Micrometer Tracing puts `traceId` and `spanId` into the logging MDC. OTLP export is **off by default** (M6 turns it on later), controlled by a property defaulting to disabled. Check the exact Boot 4 property names in the docs or jars.
  - **Log pattern:** includes `traceId` and `spanId`. Structured JSON logging is M6's story (P3-OBS-001); don't set it up here.
  - **Resource server JWKS:** `spring.security.oauth2.resourceserver.jwt.jwk-set-uri: ${JWKS_URI:http://localhost:8081/.well-known/jwks.json}`. The resource server fetches it lazily on the first request with a token, so startup doesn't need it.
- **`application-test.yml`:** config server client disabled; anything else the test profile needs.
- **`src/main/resources/db/migration/V1__baseline.sql`:** a comment plus `SELECT 1;` so Flyway has a first version. Business tables come in later milestones.
- **`.gitignore`** in the service folder only if the generated one adds something useful beyond the repo root's.

### Task 2: Shared building blocks (copied into every service)

These live in the service's own `common/` and `security/` packages, per D-08.

- **`common/ErrorResponse`** record: `timestamp, status, code, message, path, traceId, fieldErrors`, in that order (HLD §4.8). `fieldErrors` is a list of `{field, message}`.
- **`common/ApiException`** (abstract), carrying `HttpStatus status, String code, String message`, with subclasses:
  - `BadRequestException` (400)
  - `UnauthorizedException` (401)
  - `ForbiddenException` (403)
  - `NotFoundException` (404)
  - `ConflictException` (409)
- **`common/GlobalExceptionHandler`** (`@RestControllerAdvice`). Map each case to an `ErrorResponse` with the `traceId` taken from the MDC:

  | Exception | Status | Code |
  |---|---|---|
  | `ApiException` | its own status | its own code |
  | `MethodArgumentNotValidException` | 400 | `VALIDATION_FAILED`, with `fieldErrors` |
  | `HttpMessageNotReadableException`, `MethodArgumentTypeMismatchException` | 400 | |
  | `NoResourceFoundException` | 404 | |
  | `HttpRequestMethodNotSupportedException` | 405 | |
  | `DataIntegrityViolationException` | 409 | `CONFLICT`, generic message |
  | `AccessDeniedException` | 403 | `FORBIDDEN` |
  | `AuthenticationException` | 401 | `UNAUTHORIZED` |
  | anything else | 500 | `INTERNAL_ERROR` |

  Never include stack traces, SQL or exception class names in a response.
- **`common/RequestIdFilter`** (`OncePerRequestFilter`, highest precedence):
  - Read `X-Request-Id`. Accept it only if it's at most 64 characters of `[A-Za-z0-9-]`; otherwise generate a UUID.
  - Put it in the MDC as `requestId`, echo it in the response header, and clear the MDC in a `finally` block.
  - Don't touch `traceId`; Micrometer Tracing owns it.
- **`security/SecurityConfig`:**
  - Stateless; CSRF disabled (bearer tokens, no cookies); `@EnableMethodSecurity`.
  - OAuth2 resource server with JWT.
  - A `JwtAuthenticationConverter` that maps the token's `roles` claim (an array such as `["ADMIN"]`) to `ROLE_ADMIN` authorities (HLD §4.9).
  - **Public:** `/actuator/health/**`, `/actuator/info`, `/actuator/prometheus`, `/swagger-ui.html`, `/swagger-ui/**`, `/v3/api-docs/**`, `/error`.
  - **Everything else requires authentication (default-deny).**
  - JSON 401 and 403 responses in the `ErrorResponse` shape, through an `AuthenticationEntryPoint` and an `AccessDeniedHandler`.
  - No form login, no HTTP basic, no generated default password.
- **`config/OpenApiConfig`:** API title and version from the application name, plus a `bearerAuth` JWT security scheme so Swagger shows an **Authorize** button.
- **`api/ServiceInfoController`:** `GET /api/v1/<service>/info` (here `/api/v1/identity/info`). Requires authentication and returns `{ service, version, profiles }`. It's a small real endpoint for the security tests, and teammates can keep or delete it.

### Task 3: Test setup and coverage gate

- **JaCoCo** (`pom.xml`):
  - Generate the report during `test`.
  - Run `check` during `verify`, failing below **0.95 LINE and 0.95 BRANCH** coverage for the bundle.
  - Exclude `**/*Application.class`, `**/config/**`, and records in `api` with no logic, if any.
  - The report goes to `target/site/jacoco/index.html`.
- **Testcontainers:**
  - `src/test/java/.../support/PostgresTestcontainer`: one shared Postgres container started once per test run (singleton pattern, or `@ServiceConnection` on a static container in a `@TestConfiguration`). Use a Postgres image tag matching what M1's compose will use (`postgres:17-alpine`, unless the latest stable major is newer).
  - `AbstractIntegrationTest`: a base class with `@SpringBootTest`, `@ActiveProfiles("test")` and the container wired in.
- **Tests to include.** They also serve as copy-paste examples for teammates; keep each one short and readable.
  1. **Context loads** against Testcontainers Postgres, and Flyway applied `V1` (check `flyway_schema_history`).
  2. **Actuator:** `/actuator/health/readiness` returns 200 `UP` without a token; `/actuator/prometheus` returns 200.
  3. **Security**, using MockMvc and `spring-security-test`'s `jwt()` post-processor so no real JWKS is needed:
     - `/api/v1/identity/info` with no token returns 401 JSON with code `UNAUTHORIZED`.
     - With `jwt()` and the `roles` claim `["LEARNER"]`, it returns 200.
     - A `@PreAuthorize("hasRole('ADMIN')")` check returns 403 JSON for a LEARNER. Put that endpoint in a **test-only** controller under `src/test`.
  4. **`GlobalExceptionHandler`:** one test per mapping, using a test-only controller that throws each exception. Assert the JSON shape, and that `traceId` is present in the field list even when it's null.
  5. **`RequestIdFilter`:** a valid header is echoed; an invalid or missing header gets a UUID; the MDC is cleared afterwards.
  6. **`JwtAuthenticationConverter`:** roles are mapped; a missing `roles` claim gives no authorities.
- **TDD evidence for one class.** For `RequestIdFilter`:
  - Write the test first and run it against a class that doesn't exist yet (red 1: compile failure).
  - Add a stub that throws (red 2: assertion failures).
  - Implement it (green).
  - Save the three outputs (shortened) for the report. Albert will use them in the presentation. These don't need separate commits.
- **Run `.\mvnw.cmd verify`** in `services/identity-service`. It must pass with at least 95% line and branch coverage.

### Task 4: Dockerfile

- Multi-stage `services/identity-service/Dockerfile`:
  - **Build stage:** `maven:3.9-eclipse-temurin-21`. Copy the pom first and run `dependency:go-offline` so the dependency layer is cached, then copy `src` and run `package -DskipTests`. Tests run in CI and `verify`, not in the image build.
  - **Runtime stage:** `eclipse-temurin:21-jre`, a non-root user, `EXPOSE 8081`, and an `ENTRYPOINT` with container-aware JVM flags (e.g. `-XX:MaxRAMPercentage=75`).
  - **Healthcheck:** add a `HEALTHCHECK` on `/actuator/health/readiness` only if the runtime image already has `curl` or `wget`. Otherwise leave a comment saying the healthcheck lives in compose (M1). Don't install packages just for this.
- Add a `.dockerignore` (`target/`, `.mvn/wrapper/maven-wrapper.jar` only if it isn't needed by the build, IDE files).
- Build the image: `docker build -t lms/identity-service:dev services/identity-service`.
- Smoke test it:
  1. Start a throwaway Postgres container (`identity_db`, `identity_user`, a throwaway password) on a temporary Docker network.
  2. Run the service container on the same network with `DB_URL`, `DB_USERNAME` and `DB_PASSWORD`.
  3. Check that `/actuator/health/readiness` returns UP.
  4. Remove both containers and the network.
  5. Report the commands you used.

**Commit 1** here (see Commits).

### Task 5: Script to create the other five services

- Write **`scripts/new-service.ps1`**. Parameters: `-Name` (e.g. `course-service`), `-Package` (e.g. `course`), `-Port` (e.g. `8082`), `-Db` (e.g. `course`, giving `course_db` and `course_user`). It copies `services/identity-service` to `services/<Name>` and then:
  - **Skips** `target/` and other build output.
  - **Replaces** `identity-service`, `com.syskan.lms.identity`, the `identity` path segments in packages and folders, `IdentityServiceApplication` (becomes e.g. `CourseServiceApplication`), port `8081`, `identity_db`, `identity_user`, and the `/api/v1/identity/info` path. This covers the pom, YAML, Java sources and tests, the Dockerfile and the README.
  - **Removes** anything identity-specific. There shouldn't be any yet; check.
  - **Fails clearly** if the target folder already exists.
  - Works with Windows PowerShell 5.1 and PowerShell 7.
- Run it to create all five:

  | -Name | -Package | -Port | -Db |
  |---|---|---|---|
  | `course-service` | `course` | 8082 | `course` |
  | `content-service` | `content` | 8083 | `content` |
  | `enrolment-assessment-service` | `enrolment` | 8084 | `enrolment` |
  | `review-service` | `review` | 8085 | `review` |
  | `notification-reporting-service` | `notification` | 8086 | `notification` |

- Run `.\mvnw.cmd verify` in **each** new service. All five must pass the 95% gate. Search each new service for any leftover `identity` (case-insensitive) and fix what you find; report what remains and why, if anything.
- Delete `services/.gitkeep` now that the folder has content.

### Task 6: Docs

- **`services/identity-service/README.md`** (each generated service gets an adapted copy from the script):
  - what the service owns (from HLD §3.3; one line, leave the rest for the owner)
  - port and database
  - how to run it locally (PowerShell commands with `$env:DB_PASSWORD=...`)
  - how to run the tests, and where the JaCoCo report is
  - Swagger URL
  - the endpoint list (just `/info` for now)
- **`docs/SERVICE_TEMPLATE.md`**, written for teammates in plain language:
  - The package layout and what goes in each package (layering: controllers call application services only; no domain logic in controllers).
  - **Rules:**
    - never import another service's classes
    - never use another service's database
    - add tables with a new Flyway file (`V2__...sql`), never by editing `V1`
    - throw the `ApiException` subclasses and don't add another `@RestControllerAdvice`
  - **Copy-paste test templates:**
    - a unit test with Mockito
    - an integration test extending `AbstractIntegrationTest`
    - a MockMvc security test with `jwt()` and roles
    - a 401/403 test
  - How the coverage gate works and how to read the report.
  - How to use `new-service.ps1`. The five services already exist, so this is for reference.
  - Common errors: Docker not running → Testcontainers fails; port already in use; `JAVA_HOME` not set; `ddl-auto: validate` failing because a migration is missing.
- **`docs/ASSUMPTIONS.md`** edits (change only these lines and sections):
  - **D-01:** add "Compiled for Java 21 (`release 21`); builds on JDK 21 or 25."
  - **D-03:** if it still describes trunk-based development with only `main`, replace it with the version below. If it already describes `main` + `dev` + module branches, leave it alone.
  - **D-07:** add the package root `com.syskan.lms.<service>` and the port table.

  D-03 text to use:

  ```markdown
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
  ```

- **Root `README.md`:** fill in the empty "Run locally" section with a short note that each service runs on its own (see its README), and that the full stack (`make up ENV=dev`) comes in M1. Don't change the rest.

## Commits

You make these three commits. Albert pushes.

1. `feat(identity): service template with security, error model, Testcontainers and 95% JaCoCo gate` — after Task 4. Contains everything under `services/identity-service/`.
2. `feat(services): scaffold course, content, enrolment-assessment, review and notification services from template` — after Task 5. Contains `scripts/new-service.ps1`, the five new service folders, and the removal of `services/.gitkeep`.
3. `docs: service template guide, assumptions updates and run instructions` — after Task 6. Contains `docs/SERVICE_TEMPLATE.md`, `docs/ASSUMPTIONS.md`, the root `README.md`, and any service README changes not already committed.

If a fix after a commit is needed, add it to the next commit instead of making a new one. If the fix comes after commit 3, make one final `fix: ...` commit and say so.

## Acceptance checks

| Check | Expected |
|---|---|
| `.\mvnw.cmd verify` in each of the 6 services | passes; report test counts and line/branch coverage for each |
| `docker build` of identity-service | succeeds; the image runs as a non-root user |
| Container smoke test | `/actuator/health/readiness` → UP against a real Postgres |
| `/api/v1/identity/info` without a token (in the smoke test) | 401 JSON in the `ErrorResponse` shape |
| Swagger (in the smoke test) | `/swagger-ui.html` loads and shows the Authorize button (check via `/v3/api-docs` containing `bearerAuth` if you can't open a browser) |
| No-leftover search | no `identity` left in the five generated services |
| `git log --oneline -3` | exactly the 3 commits above, on `module/m1-identity` |
| `git status` | clean; no `target/`, IDE files, `.env` or `.claude/` committed |

## Known gotchas

- **Spring Boot 4:**
  - Starters and test annotations moved into per-technology modules. Take the imports from the generated pom and the jars, not from Boot 3 tutorials.
  - `@MockBean` is replaced by `@MockitoBean`.
  - Jackson 3 is the default (`tools.jackson` packages).
- **Spring Security 7:** lambda DSL only; `authorizeHttpRequests`; `AntPathRequestMatcher` was removed.
- **Testcontainers 2.x:** module artifacts were renamed (e.g. `testcontainers-postgresql`). Use what Initializr generates.
- **`ddl-auto: validate`** passes with no entities. Once someone adds an entity without a migration, startup fails. That's intended; mention it in SERVICE_TEMPLATE.md.
- **Exception mapping:** method-security exceptions thrown inside controllers reach the `@RestControllerAdvice`, not the security handlers. That's why the advice maps `AccessDeniedException` and `AuthenticationException`.
- **Config client:** without `optional:` in `spring.config.import`, the service fails at startup when no config server is running.
- **Windows:** use `.\mvnw.cmd`. If the wrapper complains about `JAVA_HOME`, set it for the session and say so in the report. Line endings are handled by the repo's `.gitattributes`; don't change that file.

## Final report

Keep it short; Albert reads this before pushing. Include, in this order:

1. **Check results:** every acceptance check, with real results. If you didn't run a check, say "not run" and why.
2. **Versions used:** Spring Boot, Spring Cloud, springdoc, JaCoCo, Testcontainers, Postgres image.
3. **What you built** in a few bullets, plus any **decisions not covered by this file** and why.
4. **TDD evidence:** the red 1 / red 2 / green excerpts for `RequestIdFilter`.
5. **Commits made:** `git log --oneline` for the three commits. No per-file lists needed.
6. **Merge commit message** for when Albert merges `module/m1-identity` into `dev`: a summary line and a short description.
7. **Team message** for the group chat, explaining:
   - pull `dev` into your module branch
   - your service skeleton is in `services/<name>`
   - read `docs/SERVICE_TEMPLATE.md`
   - run `.\mvnw.cmd verify` and make sure Docker Desktop is running
   - add tables with `V2__...sql`
   - keep coverage at 95% or above
8. **Explain it simply:** a few sentences Albert can repeat in the presentation about the template's layers, why each service has its own copy (no shared library), how the JWT roles become Spring authorities, and how the coverage gate works.
