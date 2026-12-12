# api-gateway

The single entry point for the frontend and API clients: routes `/api/v1/**` to the six services (P3-GW-001, HLD §3.4, §4.8).

| | |
|---|---|
| Port | `8080` |
| Package root | `com.syskan.lms.gateway` |
| Stack | Spring Cloud Gateway, WebFlux server flavour (never add `spring-boot-starter-web`) |
| Health | http://localhost:8080/actuator/health/readiness |

## What it does today

- **Routing.** Each request goes to the first route whose path matches (table below). The path is passed through unchanged.
- **Request id.** Keeps a safe incoming `X-Request-Id` (letters, digits, dashes, at most 64), otherwise generates a UUID.
  It is sent to the service and echoed in every response, including the gateway's own errors.
- **Tracing.** Micrometer Tracing starts a span and sends the W3C `traceparent` header to the service, so the
  gateway and service logs share a `traceId`.
- **CORS.** Allowed origins come from config: `http://localhost:5173` (Vite) by default, `CORS_ALLOWED_ORIGINS` in prod.
  Methods GET, POST, PUT, PATCH, DELETE, OPTIONS; headers `Authorization`, `Content-Type`, `X-Request-Id`;
  exposed `X-Request-Id`, `Location`. Preflight requests are answered by the gateway.
- **Errors as JSON**, in the services' `ErrorResponse` shape:
  - service stopped or not resolvable: **503 `SERVICE_UNAVAILABLE`** (connect timeout 2 s);
  - service too slow: **504 `GATEWAY_TIMEOUT`** (response timeout 10 s);
  - no route for the path: **404 `NOT_FOUND`**.
  Circuit breakers come in Sprint 2.

**Not yet: authentication.** Requests pass through as they are, and each service checks the token itself (no token = 401).
JWT validation, RBAC and Redis rate limiting at the gateway come in milestone M3. Swagger aggregation comes in Sprint 2.

## Routes

Order matters: the specific paths under `/api/v1/courses/{id}/...` and `/api/v1/enrolments/{id}/reviews` come before
the general `/api/v1/courses/**` and `/api/v1/enrolments/**` routes.

| # | Path patterns | Service (address variable) |
|---|---|---|
| 1 | `/api/v1/auth/**`, `/api/v1/users/**`, `/api/v1/admin/users/**`, `/api/v1/identity/**` | identity (`IDENTITY_URI`) |
| 2 | `/api/v1/courses/*/modules/**`, `/api/v1/courses/*/content`, `/api/v1/courses/*/progress`, `/api/v1/modules/**`, `/api/v1/lessons/**`, `/api/v1/content/**` | content (`CONTENT_URI`) |
| 3 | `/api/v1/courses/*/enrolments/**`, `/api/v1/courses/*/assessments/**`, `/api/v1/assessments/**`, `/api/v1/enrolment/**` | enrolment-assessment (`ENROLMENT_URI`) |
| 4 | `/api/v1/enrolments/*/reviews/**`, `/api/v1/admin/reviews/**`, `/api/v1/courses/*/rating`, `/api/v1/review/**` | review (`REVIEW_URI`) |
| 5 | `/api/v1/enrolments/**` | enrolment-assessment (`ENROLMENT_URI`) |
| 6 | `/api/v1/notifications/**`, `/api/v1/admin/reports/**`, `/api/v1/notification/**` | notification-reporting (`NOTIFICATION_URI`) |
| 7 | `/api/v1/courses`, `/api/v1/courses/**`, `/api/v1/course/**` | course (`COURSE_URI`) |

Each address variable defaults to the compose hostname, e.g. `IDENTITY_URI=http://identity-service:8081`.

### Adding a route

1. Add the path to the right route in **both** `config-repo/api-gateway.yml` and this project's
   `src/main/resources/application.yml`. `RouteConfigDriftTest` fails the build if the two differ.
2. Put it before any broader pattern that would also match it (first match wins).
3. Add a line to the `@CsvSource` in `GatewayRoutingTest` and run `.\mvnw.cmd verify`.
4. In the running stack: `.\scripts\lms.ps1 restart config-server`, then `.\scripts\lms.ps1 rebuild api-gateway`.

## Run locally

From `platform\api-gateway`. Without config-server it uses its own `application.yml`; point the routes at
services on your machine with the address variables:

```powershell
$env:IDENTITY_URI = "http://localhost:8081"
.\mvnw.cmd spring-boot:run
```

| Variable | Default |
|---|---|
| `SERVER_PORT` | `8080` |
| `CONFIG_SERVER_URL` | `http://localhost:8888` |
| `IDENTITY_URI` ... `NOTIFICATION_URI` | compose hostnames (see the route table) |
| `REDIS_HOST`, `REDIS_PORT` | `localhost`, `6379` (used from milestone M3) |

## Tests

```powershell
.\mvnw.cmd verify
```

No Docker needed: WireMock servers stand in for the six services. The tests cover every route (including the
ordering cases), the request id, `traceparent`, CORS, 404, 503 and 504.
