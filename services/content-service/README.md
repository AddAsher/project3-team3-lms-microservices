# content-service

Owns course modules, lessons, lesson progress and course completion (HLD §3.3, FR-009, FR-010).
Owner: M3. API contract: [`contracts/openapi/content-service.yaml`](../../contracts/openapi/content-service.yaml).

## Build and test

Needs Java 21+ and Docker (tests start a real Postgres with Testcontainers).

```bash
./mvnw verify
```

`verify` fails below 95% line or branch coverage (ASSUMPTIONS D-11).

## Run locally

```bash
./mvnw spring-boot:run
```

| Variable | Default |
|---|---|
| `CONTENT_DB_URL` | `jdbc:postgresql://localhost:5432/content_db` |
| `CONTENT_DB_USER` | `content_user` |
| `CONTENT_DB_PASSWORD` | (empty) |
| `KAFKA_BOOTSTRAP_SERVERS` | `localhost:9092` |
| `JWT_JWKS_URI` | `http://localhost:8081/.well-known/jwks.json` |
| `CONFIG_SERVER_URL` | `http://localhost:8888` (optional) |
| `OTLP_TRACES_ENDPOINT` | `http://localhost:4318/v1/traces` |

Port 8080. Public endpoints: `/actuator/health`, `/actuator/prometheus`, `/v3/api-docs`, `/swagger-ui.html`.

## Docker

```bash
docker build -t lms/content-service services/content-service
```
