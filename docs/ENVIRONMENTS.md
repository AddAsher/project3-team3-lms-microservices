# Environments: dev, test, stage and prod-like

P3-ENV-002. The decisions and why: [ASSUMPTIONS D-22](ASSUMPTIONS.md#d-22-environments). Everything runs on one
machine with Docker Desktop, one environment at a time (they use the same host ports). Step by step (start, check,
back up, recover, roll back): [runbook/platform.md](runbook/platform.md); all runbooks: [runbook/README.md](runbook/README.md).

## At a glance

| | dev | stage | prod-like |
|---|---|---|---|
| Start (Windows) | `.\scripts\lms.ps1 up` (HA: `up -Ha`) | `.\scripts\lms.ps1 up -Env stage` | `.\scripts\lms.ps1 up -Env prod-like` |
| Start (Mac/Linux) | `make up` (HA: `make up-ha`) | `make up ENV=stage` | `make up ENV=prod-like` |
| Compose files (`infra/compose/`) | `compose.yml` (+ `compose.ha.yml`) | `compose.yml` + `compose.stage.yml` | `compose.yml` + `compose.ha.yml` + `compose.stage.yml` + `compose.prod-like.yml` |
| Spring profile | `dev` | `stage` | `prod` |
| Env file (git-ignored, made on first `up`) | `.env.dev`: passwords in it | `.env.stage`: **no passwords** | `.env.prod-like`: **no passwords**, plus `CORS_ALLOWED_ORIGINS` |
| Secrets | passwords from `.env.dev`; JWT key `secrets/jwt_private.pem` | **docker secrets** from `secrets/stage/` (random passwords, JWT key) | docker secrets from `secrets/prod-like/` (its own passwords and key, the bootstrap admin) |
| On the host | gateway 8080 (the edge in HA mode), web 5173, services 8081-8086, Postgres/Kafka/Redis/config-server on 127.0.0.1 | **only the edge**: 8080 (redirects to HTTPS), **8443 API**, **5443 web** | same as stage |
| TLS | none (plain HTTP) | self-signed cert for `localhost` (`secrets/tls/`), TLS 1.2 and 1.3 only, HSTS on HTTPS | same as stage |
| Demo data | the synthetic seed: 27 demo users ([SEED_USERS.md](SEED_USERS.md)), catalogue, content | the same synthetic seed | **none**: one bootstrap admin |
| Replicas | 1 (HA mode: 2 of gateway, identity, course, enrolment-assessment) | 1 | **2** of gateway, identity, course, enrolment-assessment |
| CORS (gateway) | `http://localhost:5173` | `https://localhost:5443` | `https://localhost:5443` only, from `CORS_ALLOWED_ORIGINS` (no default); 5173 is refused |
| Swagger UI | on (gateway and services) | on: https://localhost:8443/swagger-ui.html | **off** (UI, API documents and the gateway's document routes) |
| Actuator | `health` and `prometheus` only | same | same |
| Logs | plain text | **JSON** (Elastic Common Schema), with `traceId`, `spanId`, `requestId` | JSON |
| Limits | `mem_limit` per container | `deploy.resources.limits` (CPU and memory) on every container | same |
| Volumes (data) | `pgdata`, `kafkadata` | `pgdata-stage`, `kafkadata-stage` | `pgdata-prod-like`, `kafkadata-prod-like` |
| Backups | none (`reset` starts over from the seed) | `lms.ps1 backup` / `restore` | same |

**test** has no compose file of its own: it is (1) the services' tests, which start their own Postgres, Kafka and
Redis with Testcontainers under the `test` profile (`mvnw verify`), and (2) CI's `stack` job, which starts the dev
stack with a throwaway `.env.dev` (random passwords) and runs the API scripts ([CI.md](CI.md)).

## Starting, stopping, switching

```powershell
.\scripts\lms.ps1 up -Env stage          # first time: creates .env.stage, secrets/stage/ and secrets/tls/
.\scripts\lms.ps1 ps                     # every other command finds the running environment by itself
.\scripts\lms.ps1 logs identity-service
.\scripts\lms.ps1 down                   # data is kept in that environment's volumes
.\scripts\lms.ps1 up -Env prod-like      # first time: prints the bootstrap admin's password ONCE
```

- **One at a time.** `up -Env stage` refuses while dev (or prod-like) runs: `down` first. `ps`, `logs`, `rebuild`,
  `restart`, `reset`, `backup` and `restore` use the running environment (compose writes its file list on every
  container); give `-Env` and they refuse if it is not the running one. Same in the Makefile.
- **Each environment has its own data** (its own volumes), so switching never touches dev's database.
- **First `up` of stage or prod-like** creates, all git-ignored: the env file (from `.env.example`, profile set,
  every `*_PASSWORD` key set to the marker `docker-secret`); a random password per database user and for the Postgres
  superuser; a JWT signing key; and, once for both, the self-signed certificate. Keys and the certificate are made in
  a throwaway `alpine/openssl` container, nothing is installed. Delete a file in `secrets/<env>/` and run `reset` to
  get a new one (the database keeps the passwords it was created with).
- **Times on this laptop** (images already built): dev `up` 32 s, dev `up -Ha` 43 s, stage 38 s (2 min 20 s the
  first time, with an empty database), prod-like 2 min 26 s the first time.

## URLs

| | stage and prod-like |
|---|---|
| Web app | https://localhost:5443 |
| API | https://localhost:8443/api/v1/... |
| Swagger UI (stage only) | https://localhost:8443/swagger-ui.html |
| Anything on http://localhost:8080 | `301` to the same path on https://localhost:8443 |

**The browser warns about the certificate**: it is self-signed, made on your machine, so no browser knows it. That is
expected. Click through the warning (Chrome/Edge: *Advanced* → *Proceed to localhost*) once for **each** port, 8443
and 5443: open https://localhost:8443/actuator/health first (a 401 JSON answer is fine), then https://localhost:5443.
Otherwise the web app loads but its API calls fail.

To make the warning go away on Windows, trust the certificate for your own user (a Windows dialog asks to confirm;
Chrome and Edge use this store, Firefox has its own):

```powershell
Import-Certificate -FilePath .\secrets\tls\tls.crt -CertStoreLocation Cert:\CurrentUser\Root
# to remove it again:
Get-ChildItem Cert:\CurrentUser\Root | Where-Object Subject -eq 'CN=localhost' | Remove-Item
```

The certificate is for `localhost` and `127.0.0.1` only and lasts 825 days. It never leaves your machine; trust it
only on the machine that made it.

## API scripts against stage and prod-like

Every script in `tests/api` takes `-BaseUrl` and `-SkipCertificateCheck` (Windows PowerShell 5.1 and 7):

```powershell
.\tests\api\smoke.ps1            -BaseUrl https://localhost:8443 -SkipCertificateCheck
.\tests\api\identity-flow.ps1    -BaseUrl https://localhost:8443 -SkipCertificateCheck   # stage: uses seed users
.\tests\api\gateway-security.ps1 -BaseUrl https://localhost:8443 -SkipCertificateCheck   # stage: uses seed users
.\tests\api\swagger-check.ps1    -BaseUrl https://localhost:8443 -SkipCertificateCheck   # stage: Swagger is on
.\tests\api\run-in-pwsh7.ps1 smoke -BaseUrl https://localhost:8443 -SkipCertificateCheck # the same in PowerShell 7
```

`-SkipCertificateCheck` accepts any certificate, for that script only. In **prod-like** there are no seed users and
no Swagger, so `smoke.ps1` (it registers a throwaway learner when `learner1` doesn't exist) and
`scripts\recovery-drill.ps1` are the scripts to run there; `identity-flow`, `gateway-security` and `swagger-check`
are for dev and stage.

## Secrets

- **Never in git:** `secrets/` and `.env.*` (except `.env.example`) are git-ignored, and gitleaks scans every commit.
- **Never in a container's environment** in stage and prod-like: they are compose secrets, files under
  `/run/secrets/`. Postgres reads them through `POSTGRES_PASSWORD_FILE` and `<SERVICE>_DB_PASSWORD_FILE` (the init
  script `infra/db/init/01-create-databases.sh` reads `*_FILE` first). The services read them through Spring's config
  tree: `SPRING_CONFIG_IMPORT=optional:configtree:/run/secrets/` and a secret file named `LMS_DB_PASSWORD` becomes
  the property `LMS_DB_PASSWORD`, so the `${LMS_DB_PASSWORD}` in each `application.yml` resolves without any change
  to the services. Checked: no password from `secrets/<env>/` appears in `docker inspect` of any container.
- The JWT key is the secret `jwt_private.pem` (`LMS_JWT_PRIVATE_KEY_PATH`); identity-service refuses to start
  without it outside dev.

## Logs

Stage and prod-like log one JSON object per line (Spring Boot structured logging, Elastic Common Schema,
`config-repo/application-stage.yml` and `application-prod.yml`): `@timestamp`, `log.level`, `service.name`,
`service.environment`, `message`, and the request's `traceId`, `spanId` and `requestId` when there is one. For example
an audit line from identity-service:

```json
{"@timestamp":"...","log":{"level":"INFO","logger":"AUDIT"},"service":{"name":"identity-service","environment":"stage"},"message":"...","traceId":"...","spanId":"...","requestId":"..."}
```

Read them with `.\scripts\lms.ps1 logs identity-service`, or pipe through `ConvertFrom-Json`.

## prod-like: the bootstrap admin

prod-like has no demo users. identity-service creates **one ADMIN** when it starts, **only if no active admin
exists**, from two secrets in `secrets/prod-like/`: `bootstrap_admin_email` (`admin@lms.local`) and
`bootstrap_admin_password` (random). `lms.ps1` prints the password **once**, when it creates it; later read it from
the file.

- With two identity replicas starting together, a Postgres advisory lock makes one create it and the other find it
  ("Bootstrap admin: an active admin exists, nothing to do").
- It is audited like a sign-up: `USER_REGISTERED`, no actor id, `actor: system`; the `UserRegistered` event goes
  out through the outbox like any other.
- **It fails fast:** if no admin exists and a secret is missing (under the `prod` profile), or the password breaks
  the sign-up rules, identity-service refuses to start and names the secret (never the value).
- Once an admin exists the secrets are no longer used: change the admin's password in the app after the first
  sign-in.

## Backups and restore

```powershell
.\scripts\lms.ps1 backup                     # or .\scripts\backup.ps1 (for a scheduler)
.\scripts\lms.ps1 backup list
.\scripts\lms.ps1 restore 20261218T222632Z   # asks first (-Yes to skip); stops the six services meanwhile
```

- A `backup` service (`postgres:18-alpine`, `infra/backup/backup.sh`, compose profile `tools`, so `up` never starts
  it) runs `pg_dump -Fc` of the six databases into the named volume **`pgbackups`**, under
  `<environment>/<UTC timestamp>/`, and **keeps the last 7 runs** (older ones are deleted after a successful run).
  A dump is written to a `.partial` folder first and renamed when all six are done.
- `restore` stops the six services, drops and recreates each database (owner and connect rights as the init script
  sets them), `pg_restore`s it, and starts everything again with `up --wait`.
- Stage and prod-like only: dev starts over from the seed with `reset`.
- **No nightly loop container.** A backup is one command; for a nightly run use Windows Task Scheduler (or cron):
  `schtasks /Create /SC DAILY /ST 02:00 /TN "LMS backup" /TR "powershell -NoProfile -File <repo>\scripts\backup.ps1"`.
  A container loop would only run while the stack runs and would need its own timezone and failure reporting.
- **The volume is on the same machine.** It protects against a bad write or a deleted row, not against losing the
  disk. Production would copy each run off the host (object storage), encrypted.

## Recovery drill (NFR-002)

`.\scripts\recovery-drill.ps1 -Yes` against a running prod-like (or stage):

1. registers a throwaway user and signs in;
2. kills Postgres and measures until every container is healthy and that user can sign in again through the
   gateway, and checks that no other container restarted and the user is still there;
3. takes a backup, deletes the user's row, checks sign-in fails, restores that backup, checks the row is back and
   sign-in works.

Results on this laptop, prod-like (2 replicas each of gateway, identity, course and enrolment-assessment):

| Kill | Postgres back | Sign-in works again (RTO) | Data lost (RPO) | Backup | Restore (until healthy) |
|---|---|---|---|---|---|
| crash: `SIGKILL` to Postgres's main process | running 0.4 s, healthy 6.4 s | **10.0 s** | **none** | 1.6 s | 32.7 s |
| `docker kill`, then `docker start` | running 0.7 s, healthy 6.7 s | **9.2 s** | **none** | 1.6 s | 32.2 s |

Target: RTO ≤ 2 minutes, RPO 0 for committed writes. No service restarted: their connection pools reconnected by
themselves.

**`docker kill` is a manual stop.** Docker (29.x) records `docker kill` like `docker stop`, so the restart policy
(`restart: unless-stopped`) does **not** bring the container back: in the first drill Postgres stayed down for 5
minutes until it was started by hand. A real crash (out of memory, a fault in the process) is not a manual stop, and
there the policy restarts it within a second. So the drill's default (`-Kill crash`) sends `SIGKILL` to Postgres's
process from outside the Docker API, like a crash; `-Kill docker-kill` does what the milestone says and then what an
operator would do (`docker start`). The services recover by themselves either way.

## Limits

- **One host.** Stage and prod-like run on the same laptop as dev, with a self-signed certificate. A real stage would
  have its own host, a certificate from a CA and a domain name; the compose files would stay the same apart from the
  certificate and the published name.
- **Single Postgres, Kafka, Redis and config-server** (D-18): the drill shows recovery from a crash, not from losing
  the machine.
- **config-server** is no longer published on the host in stage and prod-like (D-09's follow-up), but still has no
  authentication inside the network.
- **Images:** `lms.ps1 up` builds them locally, as before. Since P3-CI-002 every environment can also run the images
  CI built for one commit, the same digests everywhere: `.\scripts\lms.ps1 up -Env stage -Tag <git sha>`, or the CD
  workflow, which deploys to these environments on Albert's PC ([CD.md](CD.md)).
