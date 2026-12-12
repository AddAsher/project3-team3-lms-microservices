# identity-service

**Owns:** users, roles, user_roles, refresh_tokens, audit (HLD §3.3). Publishes UserRegistered, UserStatusChanged.

| | |
|---|---|
| Port | `8081` |
| Database | `identity_db`, user `identity_user` (Flyway migrations in `src/main/resources/db/migration`) |
| Package root | `com.syskan.lms.identity` |
| Swagger UI | http://localhost:8081/swagger-ui.html |

Built from the service template. Read [`docs/SERVICE_TEMPLATE.md`](../../docs/SERVICE_TEMPLATE.md) before adding code.

## Run locally

You need JDK 21 or 25. Run these from `services\identity-service`.

**Option A: with a throwaway Postgres in Docker** (no local database needed; Docker Desktop must be running):

```powershell
.\mvnw.cmd spring-boot:test-run
```

**Option B: against your own Postgres** (database `identity_db`, user `identity_user`):

```powershell
$env:LMS_DB_PASSWORD = "<identity_user password>"
.\mvnw.cmd spring-boot:run
```

The config server is optional: if nothing answers on port 8888 the service starts with its local defaults.

| Variable | Default |
|---|---|
| `SERVER_PORT` | `8081` |
| `LMS_DB_URL` | `jdbc:postgresql://localhost:5432/identity_db` |
| `LMS_DB_USERNAME` | `identity_user` |
| `LMS_DB_PASSWORD` | none (required) |
| `CONFIG_SERVER_URL` | `http://localhost:8888` |
| `JWKS_URI` | `http://localhost:8081/.well-known/jwks.json` |
| `OTLP_TRACING_ENABLED` | `false` |

## Tests and coverage

Docker Desktop must be running (integration tests start a real Postgres with Testcontainers).

```powershell
.\mvnw.cmd verify
```

The build fails if line or branch coverage drops below 95%. Open the report at `target\site\jacoco\index.html`.

## Docker

```powershell
docker build -t lms/identity-service:dev .
```

The image runs as a non-root user and has a healthcheck on `/actuator/health/readiness`.

## Endpoints

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/api/v1/identity/info` | any valid token | Service name, version and active profiles |
| GET | `/actuator/health/readiness`, `/actuator/health/liveness` | public | Probes (readiness includes the database) |
| GET | `/actuator/info`, `/actuator/prometheus` | public | Build info and metrics |
| GET | `/swagger-ui.html`, `/v3/api-docs` | public | API docs |
