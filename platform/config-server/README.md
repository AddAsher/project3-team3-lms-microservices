# config-server

Serves the files in [`config-repo/`](../../config-repo) to every service and to the gateway (P3-PLT-004, ASSUMPTIONS D-09).

| | |
|---|---|
| Port | `8888` (bound to `127.0.0.1` in the dev stack) |
| Backend | `native`: reads a folder, no git credentials needed |
| Package root | `com.syskan.lms.config` |
| Health | http://localhost:8888/actuator/health/readiness |

## How it works

A service starts, reads `spring.config.import: optional:configserver:${CONFIG_SERVER_URL}` and asks
`GET /<service-name>/<profile>`, for example http://localhost:8888/identity-service/dev. The answer
lists the matching files, highest precedence first:

1. `<service>-<profile>.yml` (e.g. `identity-service-dev.yml`)
2. `application-<profile>.yml` (e.g. `application-dev.yml`, every service)
3. `<service>.yml`
4. `application.yml` (every service, every profile)

Spring Boot ranks every profile-specific file above every plain file, which is why
`application-dev.yml` beats `identity-service.yml`. To override a dev setting for one service, use `<service>-dev.yml`.

`optional:` means a service still starts if config-server is down; it then uses its own `application.yml` defaults.

## What goes in config-repo

- **Behaviour settings** (log levels, actuator exposure, CORS, rate limits, feature flags), per profile.
- **Not connection settings.** Database URL, user and password, and the Kafka, Redis and JWKS addresses come from
  environment variables that compose sets, so every service also runs from the IDE against `localhost`.
- **Never secrets.** Use `${ENV_VAR}` placeholders; the service resolves them from its own environment.
- No `-test` files: tests never use config-server.

### Adding a config file

1. Create `config-repo/<service-name>.yml` or `config-repo/<service-name>-<profile>.yml`. The name must match the
   service's `spring.application.name`. Only create a file if it has something to say.
2. The folder is mounted, so no rebuild is needed: `.\scripts\lms.ps1 restart config-server`, then
   `.\scripts\lms.ps1 restart <service-name>` so the service reads the new values.
3. Check it: `curl.exe http://localhost:8888/<service-name>/dev`.

## Run locally

From `platform\config-server` (it reads `..\..\config-repo` by default):

```powershell
.\mvnw.cmd spring-boot:run
```

| Variable | Default |
|---|---|
| `SERVER_PORT` | `8888` |
| `CONFIG_REPO_PATH` | `file:../../config-repo` (compose: `file:/config-repo`, mounted read-only) |

## Tests

```powershell
.\mvnw.cmd verify
```

`ConfigServerIntegrationTest` serves a small copy of a config repo from `src/test/resources/test-config-repo`
and checks the precedence order above. No Docker needed.

## Security (follow-up for stage and prod)

There is **no authentication** on config-server yet. In dev it is reachable only inside the `lms-net` Docker network
and on `127.0.0.1:8888`, and the repo holds no secrets. Before stage or prod: put it behind basic auth or mTLS,
stop publishing its port, and consider the `git` backend with read-only credentials (D-09).
