# Runbook: api-gateway

Part of the team runbook (P3-DOC-001; index: [README.md](README.md)). Owner: M1 Albert. How the gateway works, its
routes, filter order and settings are in [`platform/api-gateway/README.md`](../../platform/api-gateway/README.md); the
plain-language version in [`docs/security/gateway.md`](../security/gateway.md); the decisions in
[ASSUMPTIONS D-17](../ASSUMPTIONS.md#d-17-gateway-security). This page is about running it and reading its answers.

Commands are PowerShell from the repo root; Mac and Linux use `make` with the same words. Every command was run on
the dev stack.

## At a glance

| | |
|---|---|
| Does | routes `/api/v1/**` to the six services; checks the token (JWKS), revocation, roles (RBAC) and rate limits; strips client identity headers; retries reads; serves the aggregated Swagger UI |
| Container | `lms-api-gateway-1`; two copies (`-1`, `-2`) behind the nginx edge in dev HA and prod-like |
| Port | `8080` (dev normal mode). dev HA: the edge on 8080. Stage and prod-like: the TLS edge, https://localhost:8443 |
| Management | `8090`, internal only (health and prometheus, no token): `docker exec lms-api-gateway-1 curl -s localhost:8090/actuator/health/readiness` |
| Needs | the six services (each only for its own paths), identity's JWKS (token check), Redis (rate limits, revocation markers; fails open), Kafka (revocation events; group `api-gateway`), config-server |
| Config | `config-repo/api-gateway.yml` (+ `-stage`, `-prod`) and `platform/api-gateway/src/main/resources/application.yml`; the two must match (`RouteConfigDriftTest`) |
| Swagger UI | http://localhost:8080/swagger-ui.html (stage: https://localhost:8443/swagger-ui.html; off in prod-like) |

## Start, stop, restart, logs

| What | Windows | Mac / Linux |
|---|---|---|
| Restart (all copies), e.g. after a `config-repo/` change | `.\scripts\lms.ps1 restart config-server`, then `.\scripts\lms.ps1 restart api-gateway` | `make restart NAME=config-server`, `make restart NAME=api-gateway` |
| Build and start new code | `.\scripts\lms.ps1 rebuild api-gateway` | `make rebuild NAME=api-gateway` |
| Logs | `.\scripts\lms.ps1 logs api-gateway` | `make logs NAME=api-gateway` |
| Health | `docker exec lms-api-gateway-1 curl -s localhost:8090/actuator/health/readiness` | same |

If the gateway is down, everything is down in normal mode (the web app can't reach any API). In HA mode the edge
sends requests to the other gateway; a few requests right after the kill take about 2 s.

| Log line | Meaning | Action |
|---|---|---|
| `Service unreachable for <path>: ...` | The service behind that path is down or restarting: the caller got 503 | Check that service (`lms.ps1 ps`, its runbook) |
| `Token check unavailable for <path>: ...` | identity's JWKS couldn't be fetched (down, or slower than 2 s): 503 | [identity-service.md](identity-service.md#health-and-logs) |
| `Redis unavailable: <check> skipped (fail open): ...` | Redis down: no rate limits, no revocation check, at most one WARN per 30 s per check | Fix Redis ([below](#redis-or-kafka-down)) |
| `Tokens of user <id> issued before <time> are revoked` | A role or status change arrived: older tokens of that user now get 401 `TOKEN_REVOKED` | None |
| `Redis unavailable: could not revoke the older tokens of user <id> ...` | The revocation event arrived while Redis was down; it is lost | That user's older tokens work until they expire (15 min). Fix Redis |
| `Skipped a broken message on lms.identity.events ...` | An event the gateway can't read; skipped, never retried | Tell M1 with the partition and offset |
| `Unhandled gateway error on <path>` | A bug: the caller got 500 | Read the stack trace; tell M1 |
| Stops at start-up naming an RBAC rule | A bad rule (unknown method, path without `/`, role not in capitals) | Fix the rule in both config files |

## Who said no: `X-Rejected-By`

Every 401, 403, 429 and 503 the **gateway itself** produced carries `X-Rejected-By: api-gateway`. An answer that came
back from a service never has it. Look at the headers first:

```powershell
curl.exe -si http://localhost:8080/api/v1/users/me -H "Authorization: Bearer $token"
```

(stage: `curl.exe -sik https://localhost:8443/...`). The body is the usual JSON error with `code`, `message` and
`traceId`; every answer has `X-Request-Id`, which is also in the gateway's and the service's logs.

## Troubleshooting by response code

### 401: `UNAUTHORIZED`, `INVALID_TOKEN`, `TOKEN_REVOKED`

| `code` (with `X-Rejected-By`) | Cause | Fix |
|---|---|---|
| `UNAUTHORIZED` | No `Authorization: Bearer` header. Also any unknown path without a token (401, not 404, so strangers can't probe paths) | Send the token |
| `INVALID_TOKEN` | Expired (15 minutes), not a JWT, wrong issuer or audience, or a `kid` identity no longer publishes (key changed, token from another environment) | Refresh or sign in again. Key questions: [identity-service.md](identity-service.md#tokens-are-refused-everywhere-jwks-or-key-mismatch) |
| `TOKEN_REVOKED`, "Your access was changed. Please sign in again." | An admin changed this user's roles or status after the token was issued | Expected: sign in again; the new token has the new roles |

**How revocation works, for checking it:** identity-service publishes `UserRolesChanged` / `UserStatusChanged`; the
gateway (Kafka group `api-gateway`) writes `lms:tokens-valid-after:{userId}` = the change's time in epoch seconds
to Redis, for 20 minutes; a token whose `iat` is **earlier** than that second is rejected. Measured: under a second
after the admin's change.

```powershell
docker exec lms-redis-1 redis-cli GET "lms:tokens-valid-after:<user id>"     # epoch seconds, or (nil)
docker exec lms-redis-1 redis-cli TTL "lms:tokens-valid-after:<user id>"
docker exec lms-kafka-1 /opt/kafka/bin/kafka-consumer-groups.sh --bootstrap-server localhost:9092 --describe --group api-gateway
```

- **A revoked token still works:** the marker is missing (event not out yet: identity's
  [outbox](identity-service.md#events-dont-go-out-outbox); `api-gateway` lag above 0; or Redis was down when it
  arrived), **or** the token was issued in the **same second** as the change: `iat` has whole seconds and the check
  is "earlier than", so that token passes (accepted, at most 1 second; D-17). Sign in again after the change.
- **A user gets `TOKEN_REVOKED` again right after signing in again:** another role or status change came after that
  sign-in (the gateway logs `Tokens of user <id> issued before <time> are revoked` for each). If there was none,
  compare the marker with the new token's `iat` and tell M1.
- Never delete a revocation marker by hand: the revoked token would work again.

### 403 `FORBIDDEN`

With `X-Rejected-By`: the gateway's role rules. The token is valid but no rule allows its roles for this method and
path (for example a learner on `/api/v1/admin/**`).

1. Find the rule: `lms.gateway.rbac.rules` in [`config-repo/api-gateway.yml`](../../config-repo/api-gateway.yml),
   top to bottom, **first match wins**; no match means any valid token.
2. Is the user's role what you think? The token's `roles` claim is set at sign-in. After a role change the user must
   sign in again (their old token is revoked anyway).
3. If the rule is wrong: change it in **both** `config-repo/api-gateway.yml` and
   `platform/api-gateway/src/main/resources/application.yml`, add four rows (anonymous, LEARNER, TRAINER, ADMIN) to
   `platform/api-gateway/src/test/resources/rbac-matrix.csv` (`RbacMatrixTest` fails a rule without rows),
   `.\mvnw.cmd verify`, then `.\scripts\lms.ps1 restart config-server` and `.\scripts\lms.ps1 rebuild api-gateway`
   ([gateway README, Adding an RBAC rule](../../platform/api-gateway/README.md#adding-an-rbac-rule)).

Without `X-Rejected-By`: the service's own, finer rule (owner, enrolment, account status). See that service's
runbook. A forged `X-User-Roles: ADMIN` header changes nothing: the gateway removes `X-User-Id` / `X-User-Roles` and
sets them from the token.

### 429 `RATE_LIMITED`

| Limit | Applies to | Refill |
|---|---|---|
| 100 requests/min per user (`sub`) | every request with a token, all routes together | one more every 0.6 s; `Retry-After: 1` |
| 20 requests/min per client IP | `/api/v1/auth/**` (sign-in, sign-up, refresh, logout) | one more every 3 s; `Retry-After: 3` |

- Wait `Retry-After` seconds. The web app shows "Too many requests. Please wait N seconds" with a Retry button.
- **In dev, from tests:** the API scripts and Cypress empty the counters first; after your own loops,
  `.\tests\api\reset-rate-limits.ps1` (dev only: [platform runbook](platform.md#rate-limits-in-tests)). Never as
  a fix in stage or prod-like.
- **Load tests, the HA drill:** raise the limits for that run (`LMS_RATE_LIMIT_USER_PER_MINUTE`,
  `LMS_RATE_LIMIT_AUTH_IP_PER_MINUTE`, then `up`), and put them back ([platform runbook, HA](platform.md#ha-mode-and-replica-kill)).
- See the counters: `docker exec lms-redis-1 redis-cli --scan --pattern 'request_rate_limiter.*'`.
- Behind the HA edge the client IP is still the real one: `X-Forwarded-For` is believed only from the edge's own
  address (`LMS_TRUSTED_PROXIES`).

### 503 and 504

| Answer | Cause | What to do |
|---|---|---|
| 503 `SERVICE_UNAVAILABLE` **with** `X-Rejected-By`, "The service is not available. Try again later" | The target service is down or restarting (log: `Service unreachable for <path>`). Other paths still work | `.\scripts\lms.ps1 ps`; the service restarts by itself after a crash. Restart-looping: its logs from the start, its runbook. A GET was already retried twice (100 and 200 ms) on another copy |
| 503 **with** `X-Rejected-By`, "Sign-in can't be checked right now" | The gateway's cached keys are older than 5 minutes and identity's JWKS can't be fetched (log: `Token check unavailable`) | Get identity-service healthy ([identity-service.md](identity-service.md#health-and-logs)); the next request fetches the keys |
| 503 **without** `X-Rejected-By` | The service itself answered 503, usually because *it* couldn't fetch identity's keys (`Token not checked, the identity service's keys are unavailable` in its log), with `Retry-After: 1` | identity-service first; then that service's runbook |
| 504 `GATEWAY_TIMEOUT` | The service took longer than 10 s | That service's logs; not retried |

### 404 `NOT_FOUND`

With a valid token, no route matches the path. Routes are in the gateway README's
[route table](../../platform/api-gateway/README.md#routes); first match wins. Without a token the same path gives 401.

## Redis or Kafka down

| Down | What happens | What to do |
|---|---|---|
| Redis | **Fails open:** requests go through without rate limits and without the revocation check; the token itself is still fully checked. WARN `Redis unavailable ...` every 30 s | `docker exec lms-redis-1 redis-cli ping` → `PONG`; `.\scripts\lms.ps1 ps`; `docker start lms-redis-1` if it was killed. Revocation events that arrived meanwhile are lost (old tokens expire within 15 min) |
| Kafka | Requests work. Revocations wait; when Kafka is back the `api-gateway` group catches up from its offsets (events older than 20 minutes are skipped) | Fix Kafka; check `api-gateway` lag goes to 0 |
| identity-service | Tokens are checked with cached keys for up to 5 minutes, then 503 | Get identity healthy |

## Rollback

As for every service: run the previous image ([platform runbook, Rollback](platform.md#rollback)). The gateway has
no database; a rollback only needs its config to match: an older gateway image reads today's `config-repo/` from
config-server, so a route or rule added since must also be understood by the old code (rules and routes are plain
config, so this normally holds).

## Replica kill

- **Normal mode:** one gateway. If it dies, every API call fails until Docker restarts it (`restart:
  unless-stopped`). Try it like a crash: `docker exec lms-api-gateway-1 kill 1`.
- **dev HA and prod-like:** two gateways behind the edge. The edge retries a read on the other gateway when it can't
  connect within 2 s or gets 502/503; the HA drill kills one gateway under load with 0 failed requests (worst case
  about 2 s) ([HA.md](../HA.md#drill-results)). Both share the Redis counters and markers, and both are in one Kafka
  group, so each revocation event is handled once. By hand: `docker kill lms-api-gateway-1`, then `docker start
  lms-api-gateway-1` (Docker doesn't restart a killed container by itself:
  [platform runbook](platform.md#ha-mode-and-replica-kill)).
- Writes (POST, PUT, PATCH, DELETE) are never retried by the gateway or the edge: if one fails while a copy dies,
  the client sees the error and decides.

## Aggregated Swagger

http://localhost:8080/swagger-ui.html, one dropdown entry per service; **Authorize** with an access token. A service
missing from the dropdown or showing an error: that service is down (its `/v3/api-docs` route answers 503). Check:
`.\tests\api\swagger-check.ps1`. Off in prod-like (`config-repo/api-gateway-prod.yml`).

## Checks

| Check | Command | Where |
|---|---|---|
| Token and role checks, header stripping, revocation timing, both rate limits, `X-Forwarded-For`, security headers | `.\tests\api\gateway-security.ps1` | dev, dev HA; stage with `-BaseUrl https://localhost:8443 -SkipCertificateCheck` |
| Routing to each service, 401 without a token, `X-Request-Id`, metrics only on 8090 | `.\tests\api\smoke.ps1` | all |
| Swagger: every service's endpoints visible | `.\tests\api\swagger-check.ps1` | dev, dev HA, stage |
| Unit and integration tests (RBAC matrix, rate limits, revocation, Redis down, retries) | `cd platform\api-gateway; .\mvnw.cmd verify` | your machine (Docker running) |
