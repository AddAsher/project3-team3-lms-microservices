# api-gateway

The single entry point for the frontend and API clients: routes `/api/v1/**` to the six services (P3-GW-001, HLD §3.4, §4.8)
and is the first security checkpoint (P3-GW-002, -003, -004): token check, role check, rate limits and token revocation.
A plain-language version for the presentation is in [`docs/security/gateway.md`](../../docs/security/gateway.md); the
decisions are in [`docs/ASSUMPTIONS.md`](../../docs/ASSUMPTIONS.md) D-17.

| | |
|---|---|
| Port | `8080` (API); `8090` actuator, internal only (not published to the host) |
| Package root | `com.syskan.lms.gateway` |
| Stack | Spring Cloud Gateway, WebFlux server flavour (never add `spring-boot-starter-web`), Spring Security resource server, reactive Redis, Kafka consumer |
| Health | inside the network: `http://api-gateway:8090/actuator/health/readiness` (from the host: `docker exec lms-api-gateway-1 curl -s localhost:8090/actuator/health/readiness`) |

## What it does

- **Routing.** Each request goes to the first route whose path matches (table below). The path is passed through unchanged.
- **Token check (JWT).** Every request needs a valid RS256 access token from identity-service, except the public paths
  below. Signature (identity's JWKS), expiry, issuer `lms-identity` and audience `lms-api` are checked (D-14).
- **Role check (RBAC).** Ordered rules in config decide which roles may call which method and path (see below).
- **Identity headers.** Any `X-User-Id` / `X-User-Roles` the client sent are removed, then set from the token
  (`sub`; roles joined with commas). `Authorization` is passed on unchanged: the services still check the token
  themselves (defence in depth).
- **Rate limits.** 100 requests a minute per user, 20 sign-in requests a minute per client IP (Redis).
- **Token revocation.** When an admin changes a user's roles or status, the user's older tokens stop working at once (Kafka + Redis).
- **Request id.** Keeps a safe incoming `X-Request-Id` (letters, digits, dashes, at most 64), otherwise generates a UUID.
  It is sent to the service and echoed in every response, including the gateway's own errors.
- **Tracing.** Micrometer Tracing starts a span and sends the W3C `traceparent` header to the service.
- **CORS.** Allowed origins come from config: `http://localhost:5173` (Vite) by default, `CORS_ALLOWED_ORIGINS` in prod.
  Methods GET, POST, PUT, PATCH, DELETE, OPTIONS; headers `Authorization`, `Content-Type`, `X-Request-Id`;
  exposed `X-Request-Id`, `Location`, `Retry-After`, `X-Rejected-By`. CORS runs inside the security filter chain, so
  the gateway's own 401/403/429 carry the CORS headers too and the SPA can read them.
- **Security headers.** Every answer gets `Content-Security-Policy`, `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`
  and `Permissions-Policy`, once each; the Swagger UI gets a policy that allows only the gateway itself. No HSTS until
  there is TLS. Details: [`docs/security/hardening.md`](../../docs/security/hardening.md) (D-20).

**Public paths** (no token needed, and none is read): `POST /api/v1/auth/register`, `/login`, `/refresh`, `/logout`;
CORS preflight (`OPTIONS` with `Origin` and `Access-Control-Request-Method`).
Everything else needs a token, including paths no route knows: without a token they get 401, with one 404, so an
anonymous caller can't find out which paths exist. That includes `/actuator/**` on 8080: the actuator lives on the
management port 8090 (health and prometheus only, no token), which is not published, so Prometheus scrapes
`api-gateway:8090` inside `lms-net` and the metrics are not public (D-17).

## Filter order

What happens to one request, in order (the real order in the code):

| # | Step | Where | Can answer |
|---|---|---|---|
| 1 | Request id | `RequestIdWebFilter` (`HIGHEST_PRECEDENCE`) | |
| 2 | Mark gateway answers | `RejectedByWebFilter` (`HIGHEST_PRECEDENCE + 1`): adds `X-Rejected-By: api-gateway` to every 401/403/429/503 the gateway itself produced | |
| 3 | Security headers: CSP, Referrer-Policy, nosniff, Permissions-Policy, set once just before the answer is sent (every answer, Swagger UI paths get their own CSP) | `SecurityHeadersWebFilter` (`HIGHEST_PRECEDENCE + 2`) | |
| 4 | Spring Security (`WebFilterChainProxy`, order -100). Public chain for the public paths: CORS only, no token read. Protected chain for everything else: | `SecurityConfig` | |
| 4a | CORS | security chain | 403 (bad origin) |
| 4b | Token check: bearer token, JWKS, expiry, issuer, audience | `oauth2ResourceServer` + `GatewayJwtDecoder`, `CachingJwkSource` | 401 `UNAUTHORIZED`, 401 `INVALID_TOKEN`, 503 |
| 4c | Revocation: token issued before the user's last role or status change? | `TokenRevocationWebFilter` (right after `AUTHENTICATION`) | 401 `TOKEN_REVOKED` |
| 4d | Role check: first matching RBAC rule | `RbacAuthorizationManager` (`AUTHORIZATION`) | 403 `FORBIDDEN` |
| 5 | Identity headers from the token | `IdentityHeadersWebFilter` (order 0) | |
| 6 | Route lookup | Spring Cloud Gateway | 404 `NOT_FOUND` |
| 7 | Rate limits: per user (default filter, every route), then per IP (`identity-auth` route only) | `RequestRateLimiter` + `PerMinuteRedisRateLimiter` | 429 `RATE_LIMITED` |
| 8 | Retry: GET and HEAD only, on a connection error or a 502/503 from the service, at most 2 more tries (default filter, after the rate limit so a retry is not counted again) | `Retry` | |
| 9 | Forward to the service (each new connection to the next replica in turn) | Spring Cloud Gateway + `ReplicaRotatingResolverGroup` | 503, 504 |

So a request is only counted against a rate limit once it has a valid, unrevoked token and the right role
(sign-in requests: always, per IP). A rejected request never reaches a service.

## Errors

Every error the gateway itself produces is JSON in the services' `ErrorResponse` shape
(`timestamp`, `status`, `code`, `message`, `path`, `traceId`, `fieldErrors`) and carries **`X-Rejected-By: api-gateway`**
when it is a 401, 403, 429 or 503. An error that comes from a service never has that header, so the header tells you
who said no.

| Status | `code` | When | Extra headers |
|---|---|---|---|
| 401 | `UNAUTHORIZED` | no token | `WWW-Authenticate: Bearer` |
| 401 | `INVALID_TOKEN` | bad signature, unknown key, expired, wrong issuer or audience, not a JWT | `WWW-Authenticate: Bearer error="invalid_token"` |
| 401 | `TOKEN_REVOKED` | token issued before the user's roles or status changed. Message: "Your access was changed. Please sign in again." | `WWW-Authenticate: Bearer error="invalid_token", ...` |
| 403 | `FORBIDDEN` | valid token, but no rule allows its roles | |
| 404 | `NOT_FOUND` | valid token, no route for the path | |
| 429 | `RATE_LIMITED` | over a rate limit | `Retry-After` (whole seconds, at least 1), `X-RateLimit-Remaining`, `-Replenish-Rate`, `-Burst-Capacity`, `-Requested-Tokens` |
| 503 | `SERVICE_UNAVAILABLE` | identity's keys can't be fetched (token can't be checked), or the target service is down | |
| 413 | `REQUEST_TOO_LARGE`, `FILE_TOO_LARGE` | a question over 64 KB or an upload over 21 MB for the knowledge assistant | |
| 504 | `GATEWAY_TIMEOUT` | the service took longer than 10 s (`/api/v1/ask`: 60 s) | |

## Token check: JWKS cache

identity-service's public keys (`JWKS_URI`) are fetched on the first request with a token and kept **5 minutes**.
A token signed with a key id (`kid`) the gateway doesn't know (identity changed its key) fetches them again at once,
at most once every 10 s, so a flood of made-up `kid`s can't hammer identity. A fetch that fails or takes over 2 s
gives 503: there is no fallback to old keys once they are older than 5 minutes. While the cached keys are fresh,
identity-service can be down and tokens are still checked. Settings: `lms.gateway.jwks.*`.

## RBAC rules

`lms.gateway.rbac.rules` in config, an **ordered** list. The **first** rule whose method and path match decides:

```yaml
- { method: POST, path: /api/v1/courses, access: TRAINER,ADMIN }
```

- `method`: one method, several separated by commas (`PUT,DELETE`), or `*`.
- `path`: Spring path pattern; `*` is one segment, `**` any number.
- `access`: `public` (no token), `authenticated` (any valid token), or roles separated by commas (any one is enough).
- A path no rule matches needs a valid token (any role).
- Coarse on purpose: "is this a trainer?" here, "is this trainer the course's owner?" in the service.
- The gateway is never stricter than the HLD §4.9 matrix; where a service's own `@PreAuthorize` is stricter, the
  service still says no (D-17 lists the differences).

### Adding an RBAC rule

1. Add the rule in **both** `config-repo/api-gateway.yml` and this project's `src/main/resources/application.yml`, before
   any broader rule that would also match (`RouteConfigDriftTest` fails the build if the two files differ).
2. Add four rows (anonymous, LEARNER, TRAINER, ADMIN) to `src/test/resources/rbac-matrix.csv`, with the expected result
   (`forwarded`, `401` or `403`). `RbacMatrixTest` fails if any rule has no rows.
3. `.\mvnw.cmd verify`.
4. In the running stack: `.\scripts\lms.ps1 restart config-server`, then `.\scripts\lms.ps1 rebuild api-gateway`.

A bad rule (unknown method, path without `/`, role not in capitals) stops the gateway at startup with a message naming the rule.

## Rate limits

Spring Cloud Gateway's `RequestRateLimiter` with `RedisRateLimiter` (NFR-009):

| Limit | Key | Applies to | Setting (default) |
|---|---|---|---|
| per user | token `sub` | every request with a token, all routes together | `LMS_RATE_LIMIT_USER_PER_MINUTE` (100) |
| per client IP | remote address | `/api/v1/auth/**` (`identity-auth` route) | `LMS_RATE_LIMIT_AUTH_IP_PER_MINUTE` (20) |

**The arithmetic.** `RedisRateLimiter` is a token bucket counted **per second**, with whole numbers only:
`replenishRate` tokens are added each second, the bucket holds at most `burstCapacity`, and each request takes
`requestedTokens`. 100 a minute is 1.67 a second, which isn't a whole number, so everything is scaled by 60:

| | per user (N = 100) | per IP (N = 20) |
|---|---|---|
| `replenishRate` = N tokens/s | 100 | 20 |
| `burstCapacity` = 60 × N tokens | 6000 | 1200 |
| `requestedTokens` = 60 per request | 60 | 60 |
| full bucket = burst ÷ 60 requests | **100 at once** | **20 at once** |
| refill = N ÷ 60 requests/s | one more every 0.6 s | one more every 3 s |

So a user can send 100 requests at once, and after that one every 0.6 s: 100 a minute on average. (It is a bucket,
not a fixed window: right after a full bucket is used up it keeps refilling, as token buckets do.)
**`Retry-After`** = seconds until one request's worth (60 tokens) is back: `ceil((60 − tokens left) ÷ N)`, at least 1.
That is 1 s for the user limit and 3 s for the sign-in limit (`RetryAfter`).

- Redis keys: `request_rate_limiter.{user.<sub>}.tokens` and `request_rate_limiter.{auth-ip.<ip>}.tokens` (plus
  `.timestamp`). The per-user bucket name replaces the route id, so one user has one bucket for all routes.
- **Client IP** is the connection's remote address. `X-Forwarded-For` is only believed from proxies listed in
  `LMS_TRUSTED_PROXIES` (comma-separated exact addresses or IPv4 ranges such as `10.89.0.0/24`, empty by default):
  otherwise anyone could send a fake one to get a fresh bucket. Then the client is the right-most address in
  `X-Forwarded-For` that is not a trusted proxy. HA mode sets it to the edge's fixed address (`compose.ha.yml`, D-18), so
  the sign-in limit still counts the real client, not nginx. (Not the edge's whole subnet: traffic from the host
  arrives through that network's gateway address, and trusting it would let a client forge its IP.)
- Requests without a token (sign-in, sign-up) aren't counted per user; sign-ins aren't counted on the user bucket.

## Token revocation

identity-service publishes `UserRolesChanged` and `UserStatusChanged` on `lms.identity.events`. The gateway listens
(`IdentityEventsListener`, consumer group `api-gateway`) and stores, per user:

```
lms:tokens-valid-after:{userId} = occurredAt in epoch seconds   (TTL 20 minutes)
```

On each request with a token, a token whose `iat` is **before** that second gets 401 `TOKEN_REVOKED`. The user signs in
again and gets a token with the new roles. Details:

- The marker only moves forward (a Lua script keeps the later value), so duplicate and out-of-order events are harmless.
- 20 minutes is longer than an access token's 15, so after that every token the marker could reject has expired.
  Events older than 20 minutes are skipped.
- `iat` has whole seconds, so a token issued in the **same second** as the change still passes (at most a 1-second edge).
- A broken message is logged and skipped. The listener never throws: no retries, no dead-letter topic.
- Settings: `lms.gateway.revocation.topic`, `.marker-ttl`; `KAFKA_BOOTSTRAP_SERVERS`.

## When Redis is down

Both Redis checks **fail open**: the request goes through without being counted or checked for revocation, and a
WARN says so, at most once every 30 s per check (`Redis unavailable: user rate limit skipped (fail open)`, `... token
revocation check skipped ...`). Redis commands time out after 500 ms and are refused at once while the connection is
down, so requests don't hang. Availability wins here; the token itself is still fully checked (D-17).

## Routes

Order matters: the specific paths under `/api/v1/courses/{id}/...` and `/api/v1/enrolments/{id}/reviews` come before
the general `/api/v1/courses/**` and `/api/v1/enrolments/**` routes.

| # | Route id | Path patterns | Service (address variable) |
|---|---|---|---|
| 0 | `api-docs-<service>` (six) | `/v3/api-docs/<service>`, rewritten to the service's `/v3/api-docs` (off in prod) | that service |
| 1 | `identity-auth` | `/api/v1/auth/**` (sign-in rate limit) | identity (`IDENTITY_URI`) |
| 2 | `identity-service` | `/api/v1/users/**`, `/api/v1/admin/users/**`, `/api/v1/identity/**` | identity (`IDENTITY_URI`) |
| 3 | | `/api/v1/courses/*/modules/**`, `/api/v1/courses/*/content`, `/api/v1/courses/*/progress`, `/api/v1/modules/**`, `/api/v1/lessons/**`, `/api/v1/content/**` | content (`CONTENT_URI`) |
| 4 | | `/api/v1/courses/*/enrolments/**`, `/api/v1/courses/*/assessments/**`, `/api/v1/assessments/**`, `/api/v1/enrolment/**` | enrolment-assessment (`ENROLMENT_URI`) |
| 5 | | `/api/v1/enrolments/*/reviews/**`, `/api/v1/admin/reviews/**`, `/api/v1/courses/*/rating`, `/api/v1/review/**` | review (`REVIEW_URI`) |
| 6 | | `/api/v1/enrolments/**` | enrolment-assessment (`ENROLMENT_URI`) |
| 7 | | `/api/v1/notifications/**`, `/api/v1/admin/reports/**`, `/api/v1/notification/**` | notification-reporting (`NOTIFICATION_URI`) |
| 8 | | `/api/v1/courses`, `/api/v1/courses/**`, `/api/v1/course/**` | course (`COURSE_URI`) |

Each address variable defaults to the compose hostname, e.g. `IDENTITY_URI=http://identity-service:8081`.

### Knowledge assistant (P4)

Four routes lead to the P4 RAG API, which lives in its own repo and is **optional**: without it these paths answer
503 and the rest of the LMS works as usual (ASSUMPTIONS D-25).

| Route id | Method and path | Roles | Largest request | Timeout |
|---|---|---|---|---|
| `rag-assistant-ask` | `POST /api/v1/ask` | any signed-in role | 64 KB | 60 s |
| `rag-assistant-upload` | `POST /api/v1/documents` | ADMIN | 21 MB | 10 s |
| `rag-assistant-document-status` | `GET /api/v1/documents/{id}` | ADMIN | | 10 s |
| `rag-assistant-reindex` | `POST /api/v1/reindex` | ADMIN | 64 KB | 10 s |

- **Address:** `RAG_ASSISTANT_URI`, default `http://rag-assistant:8000`. P4 joins `lms-net` under that name with its
  `compose.p3.yml`.
- **Timeout:** `lms.gateway.assistant.response-timeout-ms`, set as route metadata, so the other routes keep 10 s.
- **Size:** the `MaxContentLength` filter checks the `Content-Length` header before the body is read. A request
  without that header passes; P4 checks the size again.
- **Retries:** questions and uploads are POSTs, so they are never repeated.
- **CORS:** P4 has CORS settings of its own, so these routes remove `Origin` and only the gateway answers it.
- **Check it:** `.\tests\api\assistant.ps1 -StubMode` with both stacks running.

### Adding a route

1. Add the path to the right route in **both** `config-repo/api-gateway.yml` and this project's
   `src/main/resources/application.yml`. `RouteConfigDriftTest` fails the build if the two differ.
2. Put it before any broader pattern that would also match it (first match wins).
3. Add a line to the `@CsvSource` in `GatewayRoutingTest`, and RBAC rules and matrix rows if the path needs a role.
   Run `.\mvnw.cmd verify`.
4. In the running stack: `.\scripts\lms.ps1 restart config-server`, then `.\scripts\lms.ps1 rebuild api-gateway`.

## API docs (Swagger)

One Swagger UI for all six services: **http://localhost:8080/swagger-ui.html** (D-19). The dropdown at the top
picks the service. Each entry loads `/v3/api-docs/<service>` from the gateway, which the `api-docs-<service>` route
forwards to that service's own `/v3/api-docs`. Every service's document has the relative server URL `/`
(`lms.openapi.server-url`), so "Try it out" sends the request to the gateway, through the usual token and role
checks. Click **Authorize** and paste an access token (sign in with `POST /api/v1/auth/login` on identity-service's
page); it is kept when you switch services (`persist-authorization`).

- The UI, its files and the documents are public (RBAC `public` rules for `GET /swagger-ui.html`, `/swagger-ui/**`,
  `/webjars/**`, `/v3/api-docs/**`): they describe the API; the calls themselves still need a token.
- The gateway has no API document of its own (`springdoc.enable-default-api-docs: false`).
- **Prod:** `config-repo/api-gateway-prod.yml` turns the UI and the six routes off (`springdoc.swagger-ui.enabled`,
  `springdoc.api-docs.enabled` and `lms.gateway.api-docs.enabled` all `false`), so `/swagger-ui.html` and
  `/v3/api-docs/**` are not served there.
- Check against the running stack: `.\tests\api\swagger-check.ps1` (each document read through the gateway has the
  same paths as the service's own).

### Adding a service to the dropdown

In **both** `config-repo/api-gateway.yml` and `src/main/resources/application.yml` (`RouteConfigDriftTest` compares
the two and fails if a dropdown entry has no route):

1. a route, before the API routes:
   ```yaml
   - id: api-docs-new-service
     uri: ${NEW_URI:http://new-service:8087}
     enabled: ${lms.gateway.api-docs.enabled:true}
     predicates:
       - Path=/v3/api-docs/new-service
     filters:
       - SetPath=/v3/api-docs
   ```
2. an entry in `springdoc.swagger-ui.urls`: `name: new-service`, `url: /v3/api-docs/new-service`.

The new service needs the template's `OpenApiConfig` (relative server URL, bearer scheme). Then
`.\mvnw.cmd verify`, `.\scripts\lms.ps1 restart config-server` and `.\scripts\lms.ps1 rebuild api-gateway`.

## Replicas and retries

In HA mode (`.\scripts\lms.ps1 up -Ha`, [`docs/HA.md`](../../docs/HA.md), D-18) a service runs as several replicas
behind one compose name. Three settings make the gateway spread requests over them and skip a dead one:

- **`Retry` default filter** (after the rate limits, so a retry is not counted twice): **GET and HEAD only**, on a
  connection error (`java.io.IOException`: refused, reset, closed early) or a **502/503** from the service; at most
  2 more tries, 100 ms and then 200 ms later. Never POST, PUT, PATCH or DELETE (NFR-010): they may already have
  reached the service. A 500 or 504 is not retried: the service did answer, or was slow, and trying again would only
  double the wait.
- **`ReplicaRotatingResolverGroup`** (`routing/RoutingClientConfig`): how the gateway looks up a service's address.
  Reactor Netty's own resolver keeps a name for the DNS TTL (600 s from Docker) and always takes the first address,
  so one replica would get everything for 10 minutes and a dead one would be tried again and again. This one asks
  the JVM (which caches for 5 s, D-04) and takes the next address in turn for each new connection, so a retry goes
  to another replica, and a killed or added replica is noticed within 5 s.
- **Connection pool** (`spring.cloud.gateway.server.webflux.httpclient.pool`): `max-life-time` and `max-idle-time`
  5 s, checked every 5 s. A connection is reused for at most 5 s, so new connections (and with them the rotation)
  happen all the time: a replica added with `--scale` gets traffic within seconds, and connections to a replica that
  is gone are not kept.

Circuit breakers are not part of this: they are P3-RES-001 (team member M4).

## Run locally

From `platform\api-gateway`. Without config-server it uses its own `application.yml`; point the routes at
services on your machine with the address variables. It needs Redis (rate limits, revocation) and, for revocation,
Kafka; the dev stack's are on `localhost:6379` and `localhost:9094`.

```powershell
$env:IDENTITY_URI = "http://localhost:8081"
$env:KAFKA_BOOTSTRAP_SERVERS = "localhost:9094"
.\mvnw.cmd spring-boot:run
```

| Variable | Default |
|---|---|
| `SERVER_PORT` | `8080` |
| `CONFIG_SERVER_URL` | `http://localhost:8888` |
| `IDENTITY_URI` ... `NOTIFICATION_URI` | compose hostnames (see the route table) |
| `JWKS_URI` | `http://localhost:8081/.well-known/jwks.json` |
| `JWT_ISSUER`, `JWT_AUDIENCE` | `lms-identity`, `lms-api` |
| `REDIS_HOST`, `REDIS_PORT` | `localhost`, `6379` |
| `KAFKA_BOOTSTRAP_SERVERS` | `localhost:9092` |
| `LMS_RATE_LIMIT_USER_PER_MINUTE`, `LMS_RATE_LIMIT_AUTH_IP_PER_MINUTE` | `100`, `20` |
| `LMS_TRUSTED_PROXIES` | empty |

## Tests

```powershell
.\mvnw.cmd verify
```

**Docker must be running**: Testcontainers starts a Redis container. Kafka is embedded (`spring-kafka-test`) and
WireMock stands in for the six services and identity's JWKS (an RSA key pair is generated per run).

- `JwtValidationTest`, `JwksUnavailableTest`, `CachingJwkSourceTest`: valid, missing, expired, wrong issuer, audience
  or key, unknown `kid` refetch, JWKS down (503), public paths.
- `RbacMatrixTest` + `src/test/resources/rbac-matrix.csv`: one row per method, path and caller (anonymous, LEARNER,
  TRAINER, ADMIN); every rule must have rows.
- `RateLimitTest`: request 101 → 429 with `Retry-After`; sign-in 21 → 429; users don't share a bucket; the sign-in
  limit doesn't touch other routes.
- `TokenRevocationTest`: role or status change revokes older tokens of that user only; duplicates and older events
  don't move the marker back; broken messages are skipped.
- `RedisDownTest`: Redis stopped → requests still pass, quickly, with the WARNs.
- `GatewayRoutingTest`, `GatewayBehaviourTest`, `GatewayServiceDownTest`, `RouteConfigDriftTest`: routing, request id,
  `traceparent`, CORS, 404, 503, 504, config drift. `RouteConfigDriftTest` also checks the Swagger dropdown
  (one `api-docs-*` route per entry) and that prod turns the API docs off.
- `ManagementPortTest`, `ManagementPortMatcherTest`: actuator only on 8090, without a token; 8080 serves no `/actuator/**`.
- `AggregatedSwaggerTest`: the Swagger UI and its config are public; `/v3/api-docs/<service>` reaches that service's
  `/v3/api-docs`.
- `RetryFilterTest`: GET and HEAD retried on 502, 503 and a reset connection (at most 3 tries); 500 and every
  POST/PUT not retried.
- `AssistantRouteTest`, `AssistantTimeoutTest`: the P4 routes, size limits, one CORS header, no repeated POST, and the
  longer timeout for `/ask` only.
- `ReplicaRotatingResolverGroupTest`: replicas in turn, the others as fallback; a real Reactor Netty client alternates
  between two servers.
- `TrustedProxiesTest`, `ClientIpKeyResolverTest`: exact and CIDR proxies; a forged `X-Forwarded-For` is ignored
  behind the HA edge.

The JaCoCo gate is 95% line and branch coverage. The running stack is checked by `tests\api\gateway-security.ps1`.
