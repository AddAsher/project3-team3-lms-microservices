# Milestone M3: Gateway Security: JWT, RBAC, Rate Limiting, Token Revocation (P3 LMS, Team 3)

> **For Claude Code.** Read this whole file before changing anything. Also read:
> - `docs/ASSUMPTIONS.md` (especially D-14 and D-16) and `docs/security/identity.md`
> - `platform/api-gateway/` and its README
> - `config-repo/api-gateway*.yml` and `infra/compose/compose.yml`
> - `tests/api/smoke.ps1` and `tests/api/identity-flow.ps1`
> - `contracts/events/identity/`
> - the `@PreAuthorize` rules in the controllers of course-service, content-service and enrolment-assessment-service (read only)
> - HLD sections 2.2 (NFR-005, 006, 009), 3.4 (API gateway), 3.5 Flow A, 4.8 and 4.9
>
> Do the tasks in order, run the checks after each one, and stop and report if a check fails and you can't fix it without breaking a rule below.
>
> Naming: milestone numbers are Albert's work sequence, not team member numbers. Albert is team member **M1 (identity / platform / integration lead)**.

## Goal

The gateway becomes the security checkpoint:
- **it validates every token** (RS256 via identity's JWKS, with issuer, audience and expiry checks);
- **it enforces route-level roles** from the RBAC matrix;
- **it rate-limits** per user and per IP with Redis;
- **it rejects tokens issued before a role or status change**, using identity's `UserRolesChanged` and `UserStatusChanged` events. That closes the 15-minute gap documented in D-16, and brings back P2's "a role change takes effect on the next request" behaviour across microservices.

The services keep validating tokens themselves (defence in depth, HLD §3.4), so nothing changes inside them.

Backlog stories:
- **P3-GW-002** JWT validation (gateway half)
- **P3-GW-003** route-level RBAC
- **P3-GW-004** rate limiting

## Context

- **Branch:** you're on `module/m1-identity`, up to date with `dev` (M0–M2 merged).
- **What's already in place:**
  - **Gateway:** Spring Cloud Gateway (WebFlux server, Spring Cloud 2025.1.5, Boot 4.1.3), port 8080. Routes, CORS, request ID, JSON 404/503/504 errors, and a test that checks the routes in `config-repo` match the gateway's own file.
  - **Identity:** issues tokens with claims `sub` (UUID), `roles` (array), `status`, `iat`, `exp` (15 min), `jti`, `sid`, and `kid` in the header. JWKS at `http://identity-service:8081/.well-known/jwks.json` (cache 5 min); D-14 says `iss=lms-identity`, `aud=lms-api`.
  - **Identity events:** `UserRolesChanged` and `UserStatusChanged` go to `lms.identity.events` (key `userId`), in the envelope from HLD §4.7. Their `occurredAt` is the change time.
  - **Redis** (`redis:8.12.2-alpine`) and **Kafka** with `kafka-init` already run in compose.
- **Rate limits** (NFR-009): 100 requests per minute per authenticated user; 20 per minute per IP on `/api/v1/auth/**`. The answer is **429 with `Retry-After`**. Above capacity, the system must fail fast with 429 or 503 rather than hang (NFR-005).

## Git rules

- **You make the commits. Albert pushes.** You may run `git status`, `diff`, `log`, `show`, `add` and `commit`.
- **Never** run `push`, `pull`, `fetch`, `merge`, `rebase`, `reset`, `checkout`/`switch` (to change branch), `stash`, `restore`, `revert`, `tag`, or anything that rewrites history.
- **Before starting:** run `git status`. You should be on `module/m1-identity`, and the only untracked file allowed is this milestone file in `docs/milestones/`. If there's anything else, stop and report. **Include the milestone file in commit 1.**
- Make **exactly the commits in "Commits"**. Each commit leaves `platform/api-gateway` passing `.\mvnw.cmd verify`. Use Conventional Commit messages.
- Never commit `target/`, IDE files, `.env*` (other than `.env.example`), keys or `secrets/`, or `.claude/`.

## Hard rules

1. **Files you may change:**
   - `platform/api-gateway/`
   - `config-repo/api-gateway*.yml`
   - the `api-gateway` service section of `infra/compose/compose.yml` (and new env vars in `.env.example`)
   - `tests/api/`
   - `docs/`
   - the root `README.md` "Run locally" section, if the scripts change
2. **Don't touch any service in `services/`**, the template, `platform/config-server`, or `contracts/`. If a service's rules disagree with the RBAC matrix, **report it; don't change the service.**
3. **The services keep validating tokens.** The gateway adds a layer in front; it doesn't replace theirs.
4. **Allowed new dependencies** (versions from the Boot and Cloud BOMs):
   - `spring-boot-starter-oauth2-resource-server` (reactive use);
   - reactive Redis (already there for the gateway, or add `spring-boot-starter-data-redis-reactive`);
   - `spring-boot-starter-kafka` and `spring-kafka-test` (the same pair course and identity use);
   - Testcontainers Redis if you need it for tests (from the Testcontainers BOM).

   Nothing else unless a check can't pass without it; explain any addition.
5. **The 95% line and branch gate stays** in `platform/api-gateway`.
6. **Docker must be running.**

## Tasks

### Task 1: JWT validation at the gateway (TDD)

- **Reactive resource server** (`SecurityWebFilterChain`) with a `NimbusReactiveJwtDecoder` built from `${JWKS_URI}`, using **the same validators as the services**:
  - expiry, with the default clock skew;
  - issuer `${JWT_ISSUER:lms-identity}`;
  - audience `${JWT_AUDIENCE:lms-api}`, using Spring's `JwtAudienceValidator` as the services do.
- **JWKS caching:** cache the key set for **5 minutes** (HLD §3.4), and refetch when a token arrives with an unknown `kid` (key rotation).
- **Public at the gateway:**
  - `POST /api/v1/auth/register`, `/login`, `/refresh` and `/logout`;
  - `OPTIONS` requests (CORS preflight);
  - the gateway's own `/actuator/health/**` and `/actuator/info`.

  **Everything else needs a valid token.** Unknown paths keep their 404, but only after authentication, so anonymous callers can't probe which routes exist; make sure that's what happens and say which way it turned out.
- **Errors** use the gateway's existing JSON error body (`timestamp, status, code, message, path, traceId, fieldErrors`):
  - **401 `UNAUTHORIZED`** for a missing token, with `WWW-Authenticate: Bearer`;
  - **401 `INVALID_TOKEN`** for a bad, expired or wrong-issuer/audience token;
  - **JWKS can't be fetched** (identity down) → **503 `SERVICE_UNAVAILABLE`**, not 500 or 401.

  Add a response header **`X-Rejected-By: api-gateway`** on every 401, 403, 429 and 503 the gateway itself produces. The scripts and the demo can then show *where* a request was stopped.
- **Identity headers:**
  1. **Strip** any incoming `X-User-Id` and `X-User-Roles` from the client request, so they can't be spoofed.
  2. Then **add** them from the validated token (`sub`; `roles` joined with commas) before forwarding (HLD §3.5).
  3. Pass the `Authorization` header through unchanged, because the services validate it again.
- **TDD evidence** for the token validation part:
  1. red 1: compile failure;
  2. red 2: a stub that throws;
  3. green.

  Keep shortened output for the report; no separate commits.
- **Tests:** generate an RSA key pair in the test, serve its JWKS from **WireMock**, and sign tokens with it. Cover:
  - valid → forwarded, with `X-User-*` added and client-supplied `X-User-*` removed;
  - missing token → 401 `UNAUTHORIZED`;
  - expired, wrong issuer, wrong audience, wrong key → 401 `INVALID_TOKEN`;
  - JWKS returning 500 → 503;
  - public auth paths work with no token;
  - an unknown `kid` causes a refetch.

### Task 2: Route-level RBAC

- **Config-driven rules** in `config-repo/api-gateway.yml`, with the same defaults in the gateway's own `application.yml` (extend the existing drift test to cover them).
  - The rules are an **ordered list**: `method` (or `*`) + path pattern → `public`, `authenticated`, or a list of roles.
  - **First match wins.** A protected route with no matching rule means `authenticated`.
  - The checks are coarse. Owner and enrolment checks ("TRAINER (owner)", "enrolled LEARNER") **stay in the services**; the gateway only checks the role.
- **Starting rules** (from HLD §4.8 and the matrix in §4.9):

  | Method + path | Allowed |
  |---|---|
  | `POST /api/v1/auth/{register,login,refresh,logout}` | public |
  | `GET\|PATCH /api/v1/users/me`, `PUT /api/v1/users/me/password` | authenticated |
  | `* /api/v1/admin/**` | ADMIN (covers admin users, reviews moderation and reports) |
  | `GET /api/v1/courses`, `GET /api/v1/courses/*` | authenticated |
  | `POST /api/v1/courses`, `PUT /api/v1/courses/*`, `PATCH /api/v1/courses/*/publish`, `PATCH /api/v1/courses/*/archive` | TRAINER, ADMIN |
  | `POST /api/v1/courses/*/modules`, `POST /api/v1/modules/*/lessons`, `PATCH /api/v1/modules/*/order` | TRAINER, ADMIN |
  | `GET /api/v1/courses/*/content` | authenticated (enrolment checked by content-service) |
  | `PUT /api/v1/lessons/*/progress` | LEARNER |
  | `POST /api/v1/courses/*/enrolments` | LEARNER |
  | `GET /api/v1/enrolments/*` | LEARNER, ADMIN |
  | `POST /api/v1/courses/*/assessments`, `POST /api/v1/assessments/*/questions/ai-draft` | TRAINER, ADMIN |
  | `POST /api/v1/assessments/*/attempts` | LEARNER |
  | `POST /api/v1/enrolments/*/reviews` | LEARNER |
  | `GET /api/v1/courses/*/rating` | authenticated |
  | `GET /api/v1/notifications`, `PATCH /api/v1/notifications/*/read` | authenticated |
  | `GET /api/v1/*/info` | authenticated |

- **Check these rules against the teammates' real controllers** in course, content and enrolment-assessment (`@PreAuthorize` and the request mappings):
  - **Paths that exist in code but aren't covered above:** add a rule that matches the service's own `@PreAuthorize`.
  - **The service's role rule is different from the matrix:** keep the matrix rule at the gateway, **unless** it would block a role the HLD matrix says is allowed. Then list every difference in the report so Albert can decide with the teammate. The gateway must never be stricter than the HLD matrix.
- **Wrong role → 403 `FORBIDDEN`** JSON with `X-Rejected-By: api-gateway`. The request never reaches the service.
  - This also fixes the M2 note: a LEARNER sending a broken body to an admin endpoint now gets **403**, because the gateway rejects it before identity looks at the body.
- **Matrix test** (NFR-006, "a change to the matrix breaks the build"): a parameterized test with one row per (method, path, role), where role is anonymous, LEARNER, TRAINER or ADMIN, and the expected outcome is forwarded, 401 or 403. Write it as a readable table in a test resource file (CSV or YAML) so it doubles as documentation. It needs to cover every rule above, and every extra rule you add.

**Commit 1** here.

### Task 3: Rate limiting

- Use **Spring Cloud Gateway's `RequestRateLimiter` with `RedisRateLimiter`**, with two limiters:

  | Limiter | Applies to | Key | Limit |
  |---|---|---|---|
  | user | every authenticated request | `sub` from the token | **100 per minute**, burst up to 100 |
  | auth IP | `/api/v1/auth/**` | client IP | **20 per minute**, burst up to 20 |

  - **Client IP:** use the remote address. Only trust `X-Forwarded-For` when a property lists trusted proxies (empty by default).
  - **Per-minute limits:** `RedisRateLimiter` works per second. Get per-minute behaviour with `replenishRate`, `burstCapacity` and `requestedTokens` (for 100/min: replenish 100 per second, burst 6,000, 60 tokens per request). Explain the numbers in a comment and in the README, and test that request 101 in one minute is refused.
  - **Limits are configurable** through `config-repo` with env overrides, e.g. `LMS_RATE_LIMIT_USER_PER_MINUTE` and `LMS_RATE_LIMIT_AUTH_IP_PER_MINUTE`. The k6 load tests later will need higher limits through env vars, without code changes.
- **429 response:**
  - JSON body: code **`RATE_LIMITED`**, `X-Rejected-By: api-gateway`.
  - **`Retry-After`** header in whole seconds until one more request would be allowed, at least 1. The default limiter doesn't send `Retry-After`; add it.
  - Keep the `X-RateLimit-*` headers the limiter adds.
- **If Redis is down,** `RedisRateLimiter` lets requests through (fail open). Keep that (availability over strictness), document it in D-17, and **test it**: Redis stopped → requests still go through and a WARN is logged.
- **Tests** with Testcontainers Redis:
  - the user limit (request 101 → 429 with `Retry-After`);
  - the IP limit on `/auth/login` (request 21 → 429);
  - two different users don't share a bucket;
  - the auth limit doesn't affect authenticated non-auth routes.

### Task 4: Reject tokens issued before a role or status change

- A **Kafka listener** in the gateway reads `lms.identity.events` with consumer group `api-gateway` and handles only `UserRolesChanged` and `UserStatusChanged`, ignoring any other type.
- **For each event,** store `lms:tokens-valid-after:{userId}` = the event's `occurredAt` in **epoch seconds** in Redis, keeping the **larger** value if one already exists. Set a TTL of **20 minutes** (15-minute token life plus a margin), after which every older token has expired anyway.
- **On each authenticated request,** if the token's `iat` is **less than** the stored value, reject it with **401 `TOKEN_REVOKED`** and message "Your access was changed. Please sign in again." (`X-Rejected-By: api-gateway`).
  - A token issued after the change (`iat` equal or greater) passes. Note in D-17 that a token issued in the same second as the change also passes; it's a 1-second edge.
  - The user's refresh tokens were already revoked by identity, so the client has to log in again. That's the same effect as P2's `ROLE_CHANGED`. Say so in the docs.
- **Use reactive Redis for the per-request check.** If Redis is down, **allow** the request and log a WARN (fail open, the same as the rate limiter). The services still check signature and expiry, so the worst case is the 15-minute gap from D-16.
- **Duplicate or out-of-order events** are harmless because only the larger value is kept. Bad messages are logged and skipped; don't let them block the consumer. **Configure the listener so it never retries or sends messages to the DLT**: a revocation marker is safe to miss, and it expires anyway.
- **Compose:** `api-gateway` now also depends on `kafka-init` (completed successfully) and gets `KAFKA_BOOTSTRAP_SERVERS=kafka:9092`. It still **must not** depend on the six services.
- **Tests:**
  - an embedded Kafka broker (as identity uses) plus Testcontainers Redis. Publish a `UserRolesChanged` event for user X; then X's token with an older `iat` → 401 `TOKEN_REVOKED`, X's token with a newer `iat` → forwarded, and user Y is unaffected;
  - a duplicate event and an older event don't lower the marker;
  - Redis down → allowed, with a WARN.

**Commit 2** here.

### Task 5: Scripts, live run and docs

- **Update `tests/api/smoke.ps1`.**
  - The `/info` endpoints now get a **401 from the gateway**, so a no-token call no longer proves routing.
  - Change it to log in once as `learner1@lms.test` and call each service's `/api/v1/<pkg>/info` **with the token**, expecting **200 from each service**. That proves both routing and the token reaching the service.
  - Keep one check that a no-token call → 401 with `X-Rejected-By: api-gateway`.
- **New `tests/api/gateway-security.ps1`** (PowerShell 5.1, same style as the other scripts). Checks:
  1. no token → 401 (`X-Rejected-By: api-gateway`);
  2. a garbage token → 401 `INVALID_TOKEN`;
  3. a client-supplied `X-User-Id` doesn't reach the service. Show it indirectly: for example, a learner token with a forged `X-User-Roles: ADMIN` header still gets 403 on `GET /api/v1/admin/users`;
  4. learner → `GET /api/v1/admin/users` → **403 from the gateway**;
  5. learner with a **broken JSON body** → `PATCH /api/v1/admin/users/{id}/roles` → **403** (the M2 note is fixed);
  6. trainer → `POST /api/v1/courses` with a valid body is **not** stopped by the gateway: the response has no `X-Rejected-By` header, whatever course-service answers;
  7. admin → `GET /api/v1/admin/users` → 200;
  8. **revocation:**
     1. register a throwaway learner and log in;
     2. as admin1, change its roles;
     3. the learner's **old access token** → **401 `TOKEN_REVOKED`** within 10 seconds (poll; Kafka is asynchronous);
     4. after logging in again, the new token works;
  9. **user rate limit:** 101 quick requests with one token → at least one 429 with `Retry-After`;
  10. **auth IP limit:** 21 quick `/auth/login` calls (with a random unknown email, so no seed account gets locked) → 429 with `Retry-After`.

  Print pass/fail per check and exit non-zero on failure. **Never lock or change seed users.**
- **The three scripts must pass when run back to back** (`smoke.ps1`, `identity-flow.ps1`, `gateway-security.ps1`, in any order), even though they share the 20/min auth IP limit. Allowed solution: a small **dev-only** helper that each script calls first, clearing the rate-limit keys in the dev Redis through `docker exec lms-redis-1 redis-cli ...`. Clearly label it as dev-only, and **never clear the `tokens-valid-after` keys**. Or another way that doesn't weaken the real limits; describe what you did.
- **Live run:**
  1. `.\scripts\lms.ps1 up`;
  2. run all three scripts;
  3. **stop `identity-service`**: a request with a token whose JWKS is already cached still passes the gateway until the cache expires. A request needing a fresh JWKS fetch → 503. Say what you saw;
  4. start identity-service again;
  5. **stop `redis`**: requests still pass (fail open) and a WARN shows in the gateway log. Start it again;
  6. finally run `.\scripts\lms.ps1 down`.
- **Docs:**
  - **`platform/api-gateway/README.md`:** the security filter order (request ID → JWT → revocation check → RBAC → rate limit → route; say if the real order is different and why), how to add an RBAC rule, rate-limit settings and the per-minute arithmetic, error codes (`UNAUTHORIZED`, `INVALID_TOKEN`, `TOKEN_REVOKED`, `FORBIDDEN`, `RATE_LIMITED`, `SERVICE_UNAVAILABLE`), and `X-Rejected-By`.
  - **`docs/security/gateway.md`**, plain language for the presentation:
    - what happens to a request at the gateway, step by step;
    - why both the gateway and each service check the token (defence in depth);
    - RBAC at the gateway vs ownership checks in the services;
    - how a role change takes effect on the next request (event → Redis marker → `iat` check), compared with P2 and with M2 alone;
    - rate limiting and fail-open;
    - what an attacker can't do: spoof `X-User-*`, reuse an old token after a role change, brute-force login from one IP.
  - **`docs/ASSUMPTIONS.md`:** **add D-17 "Gateway security"**: rules location and first-match order, coarse RBAC at the gateway with fine checks in services, rate-limit numbers and the env overrides, client IP and trusted proxies, fail-open for Redis, the revocation design and its 1-second edge, the JWKS cache and the 503 behaviour, and the header stripping.
  - **`docs/security/identity.md`:** update the "role change" section to say M3 closes the 15-minute gap, and link to `gateway.md`.

**Commit 3** here.

## Commits

You make these three commits. Albert pushes.

1. `feat(gateway): JWT validation via JWKS and route-level RBAC with matrix test` — after Task 2. Includes this milestone file.
2. `feat(gateway): Redis rate limiting and token revocation on role or status change` — after Task 4.
3. `test(gateway): gateway-security script, smoke update, docs and D-17` — after Task 5.

If a fix is needed for something already committed, put it in the next commit. If the fix comes after commit 3, make one final `fix: ...` commit and say so.

## Acceptance checks

| Check | Expected |
|---|---|
| `.\mvnw.cmd verify` in `platform/api-gateway` | passes; report tests and line/branch % |
| `.\mvnw.cmd verify` in identity-service | still passes (no changes expected; a quick check that nothing broke) |
| `.\scripts\lms.ps1 up` | everything healthy; the gateway connects to Kafka and Redis |
| `smoke.ps1`, `identity-flow.ps1`, `gateway-security.ps1` | all pass, run back to back, twice |
| Revocation timing | how long from the role change until the old token got `TOKEN_REVOKED` (target: under 5 s) |
| Matrix test | report the number of rows; every row passes |
| RBAC differences with teammate code | listed (or "none") |
| identity stopped | gateway behaviour described (cached JWKS vs 503) |
| redis stopped | requests still pass, WARN logged |
| `git log --oneline -3` | the 3 commits above |
| `git status` | clean; no `secrets/`, `.env.dev`, `target/` or `.claude/` committed |

## Known gotchas

- **Two kinds of security config:** the gateway is **WebFlux**, so use `ServerHttpSecurity` / `SecurityWebFilterChain` and `ReactiveJwtDecoder`. The servlet `SecurityFilterChain` code in the services doesn't apply here.
- **Filter order:** Spring Security's `WebFilter` runs before Gateway's route filters. Do the revocation check and the RBAC check in a Security-level `WebFilter` or `ReactiveAuthorizationManager` after authentication, not as a route filter, so they apply to every route. Rate limiting is a Gateway filter (`RequestRateLimiter`); apply it as a **default filter** for the user limit and as a route filter for the auth IP limit.
- **`RequestRateLimiter`'s key resolver:** if the key is empty (no principal), the default is to **deny with 403**. For the user limiter, only apply it to authenticated requests. Public auth routes use the IP limiter instead. Check that public routes aren't refused with a 403.
- **`RedisRateLimiter`'s denial response** is a bare 429 by default. Wrap or replace the handling so the JSON body and `Retry-After` are added.
- **Kafka in a WebFlux app:** the `@KafkaListener` runs on its own thread, so blocking Redis calls are acceptable there (or use reactive Redis with `.block()` in the listener only). Never block in the request path.
- **Envelope key order:** identity's outbox stores the envelope as Postgres `jsonb`, so key order isn't guaranteed. Parse by field name.
- **Windows PowerShell 5.1:** the existing helpers in `identity-flow.ps1` already handle lost 4xx bodies. Reuse that approach, and don't print whole tokens in FAIL lines.
- **CORS preflight** (`OPTIONS`) must stay public and must not be rate-limited by the user limiter.

## Final report

Keep it short, in this order:

1. **Check results:** every acceptance check, with real results. If you didn't run a check, say "not run" and why.
2. **What you built** in a few bullets, plus **decisions not covered by this file** and why. Include the real filter order.
3. **TDD evidence:** red 1 / red 2 / green for token validation.
4. **RBAC differences** between the HLD matrix and teammates' `@PreAuthorize` rules: a table of path, HLD rule, service rule, and what the gateway does now.
5. **Commits made:** `git log --oneline`.
6. **PR description** for `module/m1-identity` → `dev`, filled in using `.github/pull_request_template.md`, with `Closes #8 · Closes #9 · Closes #10` (P3-GW-002, 003, 004; check the numbers with `gh issue list` if it works).
7. **Merge commit message:** title and description.
8. **Discord message** for the team:
   - pull `dev`;
   - **every request through the gateway now needs a token**: log in first (demo accounts) and send `Authorization: Bearer ...`;
   - what each error code means (401 `UNAUTHORIZED`, `INVALID_TOKEN`, `TOKEN_REVOKED`, 403 `FORBIDDEN`, 429 `RATE_LIMITED`);
   - `X-Rejected-By: api-gateway` tells you the gateway stopped the request, not your service;
   - if your endpoint gets a 403 you didn't expect, tell Albert (RBAC rules live in `config-repo/api-gateway.yml`);
   - load tests later will raise the limits with env vars.
9. **Explain it simply,** for the presentation:
   - the life of a request through the gateway;
   - why check tokens at the gateway *and* in services;
   - why RBAC is coarse at the gateway and fine in services;
   - how a role change now takes effect on the next request;
   - rate limiting and why it fails open;

   plus **likely instructor questions** with short answers:
   - what if Redis is down;
   - what if identity is down;
   - can a client fake its user id;
   - how do you test the RBAC matrix;
   - why 429 and `Retry-After`;
   - how does the gateway know about a role change without calling identity.
