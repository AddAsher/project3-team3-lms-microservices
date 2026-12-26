# Runbook: platform

Part of the team runbook (P3-DOC-001; index: [README.md](README.md)). Owner: M1 Albert. Covers what every service
stands on: the `lms.ps1` scripts, the four environments, config-server, Postgres, Kafka, Redis, the HA and TLS edges,
the web container, backups, the recovery drill, CI, CD and releases. The gateway and identity-service have their own
pages: [api-gateway.md](api-gateway.md), [identity-service.md](identity-service.md).

Commands are PowerShell from the repo root; Mac and Linux use the `make` targets in the [Makefile](../../Makefile)
with the same words. Background lives in [ENVIRONMENTS.md](../ENVIRONMENTS.md), [HA.md](../HA.md), [CD.md](../CD.md)
and [CI.md](../CI.md); this page gives the steps and links there.

## Contents

- [At a glance](#at-a-glance)
- [Start, stop, status, logs, reset](#start-stop-status-logs-reset)
- [First-time setup on a new machine](#first-time-setup-on-a-new-machine)
- [Health checks](#health-checks)
- [The self-signed certificate](#the-self-signed-certificate)
- [HA mode and replica kill](#ha-mode-and-replica-kill)
- [JWT signing key](#jwt-signing-key)
- [Rate limits in tests](#rate-limits-in-tests)
- [Kafka, Postgres and Redis checks](#kafka-postgres-and-redis-checks)
- [A service restart-loops on a Flyway error](#a-service-restart-loops-on-a-flyway-error)
- [Backup and restore](#backup-and-restore)
- [Recovery drill](#recovery-drill)
- [Rollback](#rollback)
- [CD and the runner](#cd-and-the-runner)
- [Releases](#releases)
- [CI or Security red with no code change](#ci-or-security-red-with-no-code-change)
- [The web app](#the-web-app)
- [Common local problems](#common-local-problems)

## At a glance

| | dev | dev HA | stage | prod-like |
|---|---|---|---|---|
| Start | `.\scripts\lms.ps1 up` | `.\scripts\lms.ps1 up -Ha` | `.\scripts\lms.ps1 up -Env stage` | `.\scripts\lms.ps1 up -Env prod-like` |
| Web app | http://localhost:5173 | http://localhost:5173 | https://localhost:5443 | https://localhost:5443 |
| API | http://localhost:8080 | http://localhost:8080 (nginx edge) | https://localhost:8443 | https://localhost:8443 |
| Env file / secrets (git-ignored) | `.env.dev`, `secrets\jwt_private.pem` | same as dev | `.env.stage`, `secrets\stage\`, `secrets\tls\` | `.env.prod-like`, `secrets\prod-like\`, `secrets\tls\` |
| Demo seed users | yes | yes | yes | no: one bootstrap admin |
| Swagger UI | on | on | on | off |
| Backups | no (`reset` starts over) | no | yes | yes |

Containers are named `lms-<service>-<n>`: `lms-postgres-1`, `lms-kafka-1`, `lms-redis-1`, `lms-config-server-1`,
`lms-web-1`, and in HA mode `lms-course-service-1` and `-2`, `lms-edge-1`. The full comparison of the environments:
[ENVIRONMENTS.md, At a glance](../ENVIRONMENTS.md#at-a-glance).

## Start, stop, status, logs, reset

| To | Windows | Mac / Linux |
|---|---|---|
| Start dev (build what changed, wait until healthy) | `.\scripts\lms.ps1 up` | `make up ENV=dev` |
| Start dev in HA mode | `.\scripts\lms.ps1 up -Ha` | `make up-ha` |
| Start stage / prod-like | `.\scripts\lms.ps1 up -Env stage` / `-Env prod-like` | `make up ENV=stage` / `ENV=prod-like` |
| Status and health of every container | `.\scripts\lms.ps1 ps` | `make ps` |
| Follow one container's logs (no name: all) | `.\scripts\lms.ps1 logs identity-service` | `make logs NAME=identity-service` |
| Restart one container, no rebuild (e.g. after editing `config-repo/`) | `.\scripts\lms.ps1 restart config-server` | `make restart NAME=config-server` |
| Rebuild one image and restart it | `.\scripts\lms.ps1 rebuild course-service` | `make rebuild NAME=course-service` |
| Stop (data kept) | `.\scripts\lms.ps1 down` | `make down` |
| Stop and **delete** that environment's database and Kafka data | `.\scripts\lms.ps1 reset` (type `RESET`) | `make reset` |
| The usage line / full help | `.\scripts\lms.ps1` / `Get-Help .\scripts\lms.ps1 -Detailed` | the Makefile's header |

- **One environment at a time.** They share the host ports. `up` refuses while another environment (or the other
  dev mode) runs: run `down` first. Every other command finds the running environment by itself; give it `-Env`
  only for `reset` when nothing runs (`.\scripts\lms.ps1 reset -Env stage`).
- **`up` waits** until every container is healthy (at most 7 minutes) and prints the URLs. If it times out:
  `.\scripts\lms.ps1 logs <name>` for the one that isn't healthy, then `up` again.
- **`reset` deletes only the running (or named) environment's volumes.** Stage and prod-like data are separate from
  dev's. In dev, `reset` then `up` is also how you get clean demo data back.
- **`rebuild` refuses while registry images run** (a stack started with `-Tag`, or deployed by CD): `down`, then
  `up` without `-Tag` to build from the source.
- **A stack the CD runner deployed** uses the env files and secrets in `%USERPROFILE%\lms-deploy`, not the repo's.
  Before `up`, `reset`, `backup` or `restore` on it from your own window, either have copied your files there once
  ([CD.md, Passwords, keys and data on the runner](../CD.md#passwords-keys-and-data-on-the-runner)), or point the
  window at that folder:
  ```powershell
  $env:LMS_CONFIG_DIR = "$env:USERPROFILE\lms-deploy"
  .\scripts\lms.ps1 backup
  Remove-Item Env:LMS_CONFIG_DIR
  ```
  `ps`, `logs` and `down` work either way.

**Check:** `.\scripts\lms.ps1 ps` shows every container `Up (healthy)` (and `lms-kafka-init-1` `Exited (0)`: it only
creates the topics). The first line says which environment and, for registry images, which tag runs.

## First-time setup on a new machine

1. **Install:** Docker Desktop (Settings → Resources: **at least 8 GB** memory; 10 GB for HA with an IDE open), Git.
   Windows PowerShell 5.1 is built in. JDK 21 or 25 only to build or test a service outside Docker; Node.js 22 only
   for `npm run dev`. Full list: [README, Prerequisites](../../README.md#prerequisites).
2. **Start Docker Desktop** and wait until it says "running".
3. `.\scripts\lms.ps1 up`. The first time it creates, all git-ignored:

   | Environment | File | What |
   |---|---|---|
   | dev | `.env.dev` | copied from `.env.example`, with `change-me` passwords |
   | dev | `secrets\jwt_private.pem` | the dev JWT signing key (RSA 2048) |
   | stage, prod-like | `.env.<env>` | no passwords in it (`*_PASSWORD=docker-secret` markers) |
   | stage, prod-like | `secrets\<env>\*_password`, `secrets\<env>\jwt_private.pem` | random passwords per database user and the Postgres superuser; that environment's JWT key |
   | stage and prod-like, once | `secrets\tls\tls.crt`, `tls.key` | the self-signed certificate for `localhost` (825 days) |
   | prod-like | `secrets\prod-like\bootstrap_admin_email`, `bootstrap_admin_password` | the bootstrap admin (`admin@lms.local`, random password) |

   Keys and the certificate are made in a throwaway `alpine/openssl` container: nothing to install.
4. **dev: change every `change-me` password in `.env.dev`**, then `.\scripts\lms.ps1 reset` and `up` again (the
   database keeps the passwords it was created with).
5. **prod-like** prints the bootstrap admin's password **once**. Missed it? It is in the file
   `secrets\prod-like\bootstrap_admin_password` (on the CD runner: under `%USERPROFILE%\lms-deploy\`; CD never prints
   it, the Actions logs are public). Open the file, don't paste it anywhere. Change the password in the app after
   the first sign-in.
6. Run the [health checks](#health-checks).

To get a new password or key: `down`, delete that file in `secrets\<env>\`, `reset`, `up` (passwords are baked into
the database at creation). Never commit anything under `secrets\` or any `.env.*` but `.env.example`.

## Health checks

**The smoke test** (readiness of every container, sign-in, each route, gateway basics). Ends with "All smoke checks
passed.", exits 1 otherwise:

| Environment | Command |
|---|---|
| dev, dev HA | `.\tests\api\smoke.ps1` |
| stage, prod-like | `.\tests\api\smoke.ps1 -BaseUrl https://localhost:8443 -SkipCertificateCheck` |
| any, under PowerShell 7 like CI | `.\tests\api\run-in-pwsh7.ps1 smoke` (add `-BaseUrl ... -SkipCertificateCheck` as above) |

The other API scripts, each with one PASS/FAIL line per check:

| Script | What | dev | stage | prod-like |
|---|---|---|---|---|
| `tests\api\identity-flow.ps1` | sign-up, sign-in, refresh, lockout, admin API, JWKS | yes | yes (`-BaseUrl`, `-SkipCertificateCheck`) | no: uses seed users |
| `tests\api\gateway-security.ps1` | token and role checks, revocation, rate limits, headers | yes | yes (same) | no: uses seed users |
| `tests\api\assistant.ps1` | Knowledge Assistant (P4) through the gateway; needs the P4 stack too | yes (`-StubMode` while P4 runs its stubs) | no | no |
| `tests\api\swagger-check.ps1` | aggregated Swagger UI | yes | yes (same) | no: Swagger is off |
| `tests\api\ha-drill.ps1`, `ha-scale.ps1` | replica kill under load, scale out | dev HA only | no | no |
| `scripts\recovery-drill.ps1` | Postgres kill, backup and restore | no | yes | yes |

prod-like has no seed users and no Swagger: `smoke.ps1` registers a throwaway learner there, and the recovery drill
is the other script to run ([ENVIRONMENTS.md, API scripts](../ENVIRONMENTS.md#api-scripts-against-stage-and-prod-like)).

**One container by hand:** `curl.exe -s http://localhost:<port>/actuator/health/readiness` → `{"status":"UP"}`
(ports in the [index](README.md#services)). Where the port isn't published (HA replicas, stage, prod-like, the
gateway's 8090): `docker exec <container> curl -s localhost:<port>/actuator/health/readiness`.

## The self-signed certificate

Stage and prod-like serve HTTPS with a certificate made on this machine, so the browser warns. That is expected.
**Before a demo**, in the browser you will present from:

1. Open https://localhost:8443/actuator/health and click through the warning (Chrome/Edge: *Advanced* →
   *Proceed to localhost*). A 401 JSON answer is fine.
2. Then open https://localhost:5443 and do the same.

Skip step 1 and the web app loads but every API call fails. To stop the warning for good, trust the certificate for
your Windows user (one PowerShell line, and how to remove it again): [ENVIRONMENTS.md, URLs](../ENVIRONMENTS.md#urls).
Only on the machine that made it.

## HA mode and replica kill

**What runs twice** (dev HA and prod-like): api-gateway, identity-service, course-service,
enrolment-assessment-service, behind an nginx edge on 8080. content, review, notification-reporting, Postgres,
Kafka, Redis and config-server run once. Why those four: [HA.md](../HA.md#what-runs-twice-and-why-those-four).

**The HA drill** (dev HA only). It sends about 600 requests a minute with one user, so the per-user rate limit must
be raised first, and put back after:

```powershell
.\scripts\lms.ps1 down
$env:LMS_RATE_LIMIT_USER_PER_MINUTE = '1000'; .\scripts\lms.ps1 up -Ha
.\tests\api\ha-drill.ps1      # kills one identity, one course and one gateway replica under load; passes only with 0 failed requests
.\tests\api\ha-scale.ps1      # a third course-service replica gets traffic, then back to two
Remove-Item Env:LMS_RATE_LIMIT_USER_PER_MINUTE; .\scripts\lms.ps1 up -Ha
```

The drill checks the limit first and says so if you forgot. Last result: 400 requests, 0 failed, three runs in a
row ([HA.md, Drill results](../HA.md#drill-results)).

**Kill a replica by hand** (dev HA, prod-like): `docker kill lms-course-service-1`. Requests go to `-2` within
seconds. `docker kill` counts as a manual stop in Docker 29, so the restart policy does **not** bring it back: start
it again with `docker start lms-course-service-1` (or `.\scripts\lms.ps1 up -Ha` in dev HA).

**A single-copy container dies** (content, review, notification-reporting in any mode, every service in dev): users
get 503 from the gateway for that service's paths until Docker restarts it (`restart: unless-stopped`; about 10 s
for content-service). To try it like a real crash, not a manual stop: `docker exec lms-content-service-1 kill 1`.
Each service's runbook has its own numbers.

## JWT signing key

identity-service signs every access token with this RSA key; the gateway and the services check tokens with its
public key (JWKS).

| Environment | Where the key lives |
|---|---|
| dev, dev HA | `secrets\jwt_private.pem` |
| stage | `secrets\stage\jwt_private.pem` |
| prod-like | `secrets\prod-like\jwt_private.pem` |
| on the CD runner | the same paths under `%USERPROFILE%\lms-deploy\` |

**To rotate it** (with the scripts as they are, about a minute of downtime):

1. `.\scripts\lms.ps1 down`
2. Move the old key out of the way, e.g. `Rename-Item secrets\stage\jwt_private.pem jwt_private.pem.old`.
3. `.\scripts\lms.ps1 up -Env stage` (or `up`, `-Env prod-like`): `lms.ps1` creates a new key when the file is
   missing.
4. **Check:** `.\scripts\lms.ps1 logs identity-service` shows `JWT signing key loaded from /run/secrets/jwt_private.pem
   (kid ...)` with a new kid; `.\tests\api\smoke.ps1` (with `-BaseUrl`, `-SkipCertificateCheck` for stage) passes.
5. Delete the `.old` file.

What users notice: their access tokens (signed with the old key) get 401 `INVALID_TOKEN`. Refresh tokens are random
values in the database, not JWTs, so they keep working: the web app refreshes once and carries on; an API client
signs in again. Because `down`/`up` restarts the gateway and every service too, nobody keeps the old public key; when
only identity-service restarts, a token with an unknown `kid` makes the gateway fetch the keys again at once (at most
every 10 s), and old cached keys expire within 5 minutes.

**Without downtime** the old public key must be published next to the new one for 20 minutes (identity-service
README, [Changing the key](../../services/identity-service/README.md#changing-the-key-rotation),
`LMS_JWT_PREVIOUS_PUBLIC_KEY_PATH`). The compose files don't mount a second key or set that variable yet, so this
needs a compose change first; not supported by the scripts today.

## Rate limits in tests

The gateway allows 100 requests a minute per user and 20 sign-ins a minute per IP. The API scripts sign in many
times and Cypress runs many specs, so on the **dev** stack they first empty the rate-limit counters in Redis
(`tests\api\reset-rate-limits.ps1`, called by each script). It deletes only `request_rate_limiter.*` keys, never the
revocation markers (`lms:tokens-valid-after:*`), so a revoked token never works again.

- Run it yourself after a 429 in dev: `.\tests\api\reset-rate-limits.ps1`.
- **Never by hand in stage or prod-like** to get past a 429: there the limits are the real protection. Wait a
  minute instead (`Retry-After` says how long).
- Careful: the script doesn't check which environment runs. Stage and prod-like on this machine have the same
  Redis container name (`lms-redis-1`), so the API scripts (and CD's smoke test) run against them empty their
  counters too. Harmless on a stage only you use. Against an environment others use, pass `-SkipRateLimitReset`
  (then `gateway-security.ps1`'s rate-limit checks can fail on leftover counts).
- The k6 load and smoke tests raise the limits for one run instead ([tests/perf/README.md, Rate limits](../../tests/perf/README.md#rate-limits)).

## Kafka, Postgres and Redis checks

Read-only; dev shown, the same in every environment (the containers have the same names).

```powershell
.\scripts\lms.ps1 ps                                                    # all three healthy?
docker exec lms-kafka-1 /opt/kafka/bin/kafka-topics.sh --bootstrap-server localhost:9092 --list
docker exec lms-kafka-1 /opt/kafka/bin/kafka-consumer-groups.sh --bootstrap-server localhost:9092 --list
docker exec lms-kafka-1 /opt/kafka/bin/kafka-consumer-groups.sh --bootstrap-server localhost:9092 --describe --group enrolment-saga
```

- **Consumer groups:** `api-gateway` (revocations), `course-validation` (course-service, the saga's validation
  step), `enrolment-saga` (enrolment-assessment-service), `content-service`, `review-service`. `LAG` should be 0.
  A group with lag that doesn't go down, or with no `CONSUMER-ID`, means that service isn't consuming: check its
  container and logs.
- **Enrolment stuck in `PENDING`:** Kafka healthy? `course-validation` and `enrolment-saga` have consumers and no
  lag? If Kafka was down, the saga continues when it is back (outboxes keep the messages). Beyond that: the
  enrolment-assessment runbook (pending, M4 Dennis) and course-service runbook (pending, M2 Tushar).
- **Dead letters:** every topic has a `.DLT`. Count and read them as in
  [content-service.md, A message is in a dead-letter topic](content-service.md#common-problems); the commands work
  for any topic. A dead letter is a bug in the sender: tell its owner, don't copy it back by hand.
- **An outbox** (events waiting to leave a service): each service runbook has its query; identity's is in
  [identity-service.md](identity-service.md#events-dont-go-out-outbox).
- **Postgres:** `docker exec lms-postgres-1 psql -U <service>_user -d <service>_db` with `identity`, `course`,
  `content`, `enrolment`, `review`, `notification`. Read only; never change data by hand in stage or prod-like.
- **Redis:** `docker exec lms-redis-1 redis-cli ping` → `PONG`. If Redis is down the gateway fails open (no rate
  limits, no revocation check) and logs a WARN ([api-gateway.md](api-gateway.md#redis-or-kafka-down)).

## A service restart-loops on a Flyway error

`.\scripts\lms.ps1 ps` shows it `Restarting` or `unhealthy`; `.\scripts\lms.ps1 logs <name>` shows the Flyway line.

| Flyway says | Cause | Fix |
|---|---|---|
| `Validate failed` ... checksum mismatch | A merged migration was edited or renumbered | dev: `reset`, then `up` (deletes dev data). Stage, prod-like: never reset; the owner reverts the edit and adds a new migration instead, then redeploy. Never edit a merged migration |
| `Detected applied migration not resolved locally` | An older image runs on a database a newer one migrated (or a seed file it doesn't have) | Run the newer image again, or start the old one with `-Rollback` ([Rollback](#rollback)) |
| `password authentication failed` (not Flyway, same loop) | The password in the env file or secret changed after the database was created | Put the old password back, or (dev) `reset` and `up` |

## Backup and restore

Stage and prod-like only (dev: `reset` starts over from the seed). Background: [ENVIRONMENTS.md, Backups and
restore](../ENVIRONMENTS.md#backups-and-restore).

| To | Windows | Mac / Linux |
|---|---|---|
| Back up the six databases | `.\scripts\lms.ps1 backup` (or `.\scripts\backup.ps1`) | `make backup` |
| List the backups | `.\scripts\lms.ps1 backup list` | no target: `make restore` without `TS=` prints the command |
| Restore one (asks you to type `RESTORE`) | `.\scripts\lms.ps1 restore 20261218T222632Z` | `make restore TS=20261218T222632Z` |

- Backups go into the Docker volume `pgbackups`, under `<env>\<UTC timestamp>`; the **last 7 runs are kept**.
- `restore` stops the six services, replaces all six databases with that backup, and starts everything again with
  `up --wait`. Everything written since the backup is lost.
- **Backups stay on this machine** (a volume on the same disk): they protect against a bad write or a deleted row,
  not against losing the disk.
- **Nightly:** Windows Task Scheduler runs `scripts\backup.ps1` (the `schtasks` line is in ENVIRONMENTS.md). It
  backs up whatever stage or prod-like is running; for a stack the CD runner deployed, the task needs
  `LMS_CONFIG_DIR` set to `%USERPROFILE%\lms-deploy` ([above](#start-stop-status-logs-reset)).

**Check:** `backup list` shows the new timestamp; after a restore, `lms.ps1 ps` is all healthy and the smoke test
passes.

## Recovery drill

Against a running prod-like (or stage). **Destructive:** it kills Postgres and restores a backup it takes seconds
before; asks first unless `-Yes`.

```powershell
.\scripts\recovery-drill.ps1 -Yes                     # crash: SIGKILL to Postgres's process, the restart policy brings it back
.\scripts\recovery-drill.ps1 -Yes -Kill docker-kill   # docker kill, then docker start, as an operator would
```

Last results, prod-like on Albert's laptop (target RTO ≤ 2 minutes, RPO 0):

| Kill | Sign-in works again (RTO) | Data lost (RPO) | Backup | Restore until healthy |
|---|---|---|---|---|
| crash | 10.0 s | none | 1.6 s | 32.7 s |
| `docker kill`, then `docker start` | 9.2 s | none | 1.6 s | 32.2 s |

**Docker 29 finding:** `docker kill` is recorded as a manual stop, so `restart: unless-stopped` does **not** restart
the container. In the first drill Postgres stayed down 5 minutes until started by hand. A real crash is not a
manual stop and is restarted within a second. So after any `docker kill`, `docker start` the container yourself.
Details: [ENVIRONMENTS.md, Recovery drill](../ENVIRONMENTS.md#recovery-drill-nfr-002).

## Rollback

Code goes back by running an older image. **The database only goes forward:** Flyway migrations are never undone,
and the older image runs on the newer schema.

- **A CD deploy whose smoke test fails** rolls back by itself ([A deploy is red](#a-deploy-is-red)).
- **To a version CD built** (any commit merged into `dev` since P3-CI-002), any environment:
  ```powershell
  .\scripts\lms.ps1 down
  .\scripts\lms.ps1 up -Env stage -Tag <full git sha> -Rollback
  ```
  `-Rollback` adds [`compose.rollback.yml`](../../infra/compose/compose.rollback.yml): Flyway ignores migrations the
  older image doesn't know. The SHA of the last good deploy is `current.sha` in `deploy-state.json`
  ([below](#cd-and-the-runner)). With smoke test and state file instead: `.\scripts\deploy.ps1 -Env stage -Sha <full sha>`
  (no `-Rollback` there: deploy.ps1 adds it only on its own rollback).
- **Back to building from the source:** `.\scripts\lms.ps1 down`, then `.\scripts\lms.ps1 up` (without `-Tag`, so
  without compose.rollback.yml).
- **One service only, built locally:** keep the working image before you rebuild (`docker tag
  lms/<service>:dev lms/<service>:previous`) and put it back if needed: the steps are in
  [content-service.md, Rollback](content-service.md#rollback).

A rollback can't undo a migration that changed or dropped data the old version needs: such changes must be
backwards-compatible (expand now, contract in a later release). [CD.md, Rollback](../CD.md#rollback).

## CD and the runner

Deploys run on a self-hosted runner on Albert's PC (label `lms-local`). **A deploy replaces whatever stack is
running on that PC**, your own `lms.ps1 up` included. Full setup and safety rules: [CD.md](../CD.md).

**Start and stop the runner** (keep it off when you're not using it: a stopped runner runs nothing, and queued jobs
wait up to 24 hours):

```powershell
cd C:\actions-runner; .\run.cmd      # runs while the window is open; Ctrl+C stops it
```

Installed as a service instead: `Stop-Service "actions.runner.*"` / `Start-Service "actions.runner.*"`. Docker
Desktop must be running before a deploy. Online check: GitHub → Settings → Actions → Runners shows it green, Idle.

| Workflow | Runs on | Does |
|---|---|---|
| CI (`ci.yml`), Security (`security.yml`) | PRs and pushes to `dev`/`main` | builds, tests, scans ([CI.md](../CI.md)) |
| Images (`images.yml`) | push to `dev`; a `v*` tag | builds the nine images once, pushes `ghcr.io/addasher/lms-<name>:<sha>`; on a tag adds `:<version>` to the same digests |
| CD (`cd.yml`) | Images succeeded on `dev`; Release succeeded; by hand | `deploy-dev`; `deploy-stage` then `deploy-prod-like`, each waiting for approval |
| Release (`release.yml`) | a `v*` tag | the GitHub Release with notes and files |
| Perf (`perf.yml`) | nightly, by hand | k6 perf-smoke on a fresh dev stack |

**Deploy a specific SHA by hand:**

| From | How |
|---|---|
| GitHub | Actions → **CD** → **Run workflow** → branch `dev`, environment (`prod-like` = stage then prod-like), `sha` (empty = latest), `simulate_failure` off |
| this PC, with smoke test, state and rollback | `.\scripts\deploy.ps1 -Env stage -Sha <full sha>` |
| this PC, just start those images | `.\scripts\lms.ps1 up -Env stage -Tag <full sha>` |

**Approval:** `stage` and `prod-like` are GitHub Environments with Albert as required reviewer. The run page shows
**Review deployments**: approve or reject there.

**`deploy-state.json`** (`%USERPROFILE%\lms-deploy\deploy-state.json`, never committed) holds per environment the
`current` deployment (SHA, nine digests, time, run URL), the `previous` one and the `lastFailure`:

```powershell
$state = Get-Content $env:USERPROFILE\lms-deploy\deploy-state.json -Raw | ConvertFrom-Json
$state.environments.dev.current | Select-Object env, sha, deployedAt, outcome
$state.environments.dev.lastFailure
```

**Prove the rollback:** Actions → CD → Run workflow → environment `dev`, **simulate_failure** ticked. The new
deploy passes its real smoke test, the step then fails on purpose, the rollback runs, and the job is red.

### A deploy is red

1. Open the run → the red deploy job → its summary. It says where it failed (`pull`, `start`, `smoke`) and what the
   rollback did:
   - "**Rolled back** ... still fails": the previous version runs again and passed its smoke test. The environment
     is fine; the new commit isn't. Fix it and merge again.
   - "**Rollback failed too**": nothing good runs. On the PC: `.\scripts\lms.ps1 ps`, `.\scripts\lms.ps1 logs
     <name>`; then [Rollback](#rollback) by hand to `current.sha`.
   - "**No rollback**": the first deploy of that environment, nothing to go back to.
   - "Stopped before starting": prod-like's digests differ from stage's (nothing was changed), or a pull failed
     (images not built, or the GHCR packages not public: [CD.md](../CD.md#make-the-packages-public-albert-once-after-the-first-images-run)).
2. A job that stays **Queued**: the runner is off or offline. Start it.
3. A job **Waiting**: it needs approval (Review deployments).

## Releases

**Albert only.** Tag a commit Images built (the SHA dev runs, from the last `deploy-dev` summary or
`deploy-state.json`):

```powershell
git tag v1.0.0 <sha>
git push origin v1.0.0
```

What happens next: Images `promote` adds `:v1.0.0` to the same digests (no build) → Release creates the GitHub
Release with notes → `deploy-stage` waits for approval, deploys, smoke-tests → `deploy-prod-like` waits for
approval, checks the digests equal stage's, deploys, smoke-tests.

**Check the digests match** (NFR-015): the promote, deploy-stage and deploy-prod-like summaries show the same nine
digests; by hand, the `docker buildx imagetools inspect` and `docker inspect` lines in
[CD.md, NFR-015](../CD.md#nfr-015-the-same-digest-in-every-environment).

## CI or Security red with no code change

1. **Re-run first:** the run page → **Re-run jobs** → **Re-run failed jobs**.
2. Transient, green on a re-run:
   - **Maven Central HTTP 429** during a build or the `stack` image builds (the builds already retry; sometimes not
     enough);
   - **Trivy can't download its database** (a timeout or 429 from the database registry) in `dependencies` or an
     `image (<name>)` job.
3. **Red again with a CVE in the table** (`dependencies` or `image (x)`): a new CRITICAL or HIGH vulnerability with
   a fix was published. That needs a real fix: bump Spring Boot / Spring Cloud, pin the library with a comment
   naming the CVE, or rebuild the image without the cache for an OS package
   ([hardening.md, How to run the scans yourself](../security/hardening.md#how-to-run-the-scans-yourself)). **Never
   add a `.trivyignore` entry without the team agreeing**, and only for "no fix exists" or a real false positive,
   with the reason written next to it.
4. Reproduce locally: `.\scripts\security-scan.ps1 -Scan dependencies` (or `-Scan images -Image <name>`), and for a
   red stack job `.\scripts\lms.ps1 up` and the script that failed ([CI.md, How to read a failed run](../CI.md#how-to-read-a-failed-run)).

## The web app

The `web` container serves the production build of `frontend/` with nginx: http://localhost:5173 in dev,
https://localhost:5443 in stage and prod-like. Developer details: [FRONTEND.md](../FRONTEND.md#1-running-it).

| Problem | Check | Fix |
|---|---|---|
| Page loads, every API call fails (browser console: CORS) | The origin must be exactly `http://localhost:5173` in dev (not `127.0.0.1`), `https://localhost:5443` in stage and prod-like | Use that URL. prod-like allows only `CORS_ALLOWED_ORIGINS` from `.env.prod-like` |
| Page loads, calls go to the wrong place | `curl.exe -s http://localhost:5173/config.js` (stage: `curl.exe -sk https://localhost:5443/config.js`): `apiBaseUrl` must be `http://localhost:8080` (stage, prod-like: `https://localhost:8443`) | The container writes it at start from `LMS_API_BASE_URL` (dev: the image's default; stage and prod-like: `compose.stage.yml`). Check with `.\scripts\lms.ps1 ps` that the environment you expect is the one running |
| Stage: page loads, calls fail, no CORS error | The certificate for 8443 not accepted yet | [The self-signed certificate](#the-self-signed-certificate) |
| Port 5173 taken, or you see an old build | The container and `npm run dev` both hold 5173 (on Windows even without an error). `curl.exe -sI http://localhost:5173`: `Server: nginx` is the container | Run one of them: `docker compose -p lms -f infra/compose/compose.yml stop web` for `npm run dev`; stop `npm run dev` for the container |
| A frontend change doesn't show | The container serves the last built image | `.\scripts\lms.ps1 rebuild web` |
| "Your access was changed. Please sign in again." | 401 `TOKEN_REVOKED`: an admin changed this user's roles or status | Expected: sign in again |
| "Your session expired" right after duplicating a tab | Both tabs held one refresh token; the second refresh was refused | Open a new tab and sign in ([FRONTEND.md, Known limits](../FRONTEND.md#10-known-limits)) |

## Common local problems

| Problem | Fix |
|---|---|
| `ports are not available: ... 127.0.0.1:5432` | A local Postgres has 5432. Set `POSTGRES_HOST_PORT=5433` in `.env.dev` and `up` again (only dev publishes Postgres). |
| `Bind for 0.0.0.0:8082 failed: port is already allocated` | A service started from the IDE, or another stack. `Get-NetTCPConnection -LocalPort 8082` finds it. |
| Port 5173 | [The web app](#the-web-app). |
| Containers restart, exit code **137** | Out of memory: Docker Desktop → Settings → Resources, at least 8 GB (10 GB for HA), then `up`. |
| `Docker is not running` | Start Docker Desktop, wait for "running". |
| `up` pulls `ghcr.io/...` images when you expected a build | A registry tag is still set in this window. `Get-ChildItem Env:LMS_*` shows it; `Remove-Item Env:LMS_REGISTRY, Env:LMS_IMAGE_TAG`. (`lms.ps1` itself no longer leaves them behind, fixed in P3-CI-002.) Every `lms.ps1` command prints `Images: ... (from the registry ...)` when registry images are used. |
| `-Env stage` refused: "dev is running" | One environment at a time: `.\scripts\lms.ps1 down` first. |
| `required variable ... is missing` | The env file lacks a key: compare with `.env.example`. |
| `secrets\jwt_private.pem is a folder` | Docker made a folder where the file was missing. Delete it and `up` again. |
| A script won't run ("running scripts is disabled") | `powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\lms.ps1 ps` (what CD does). |
| Odd errors in PowerShell 5.1 | The scripts already handle 5.1's quirks (docker's stderr turned into errors, JSON arrays, `-SkipCertificateCheck`, quoted labels): run them as documented, not their `docker compose` lines pasted by hand. `.\tests\api\run-in-pwsh7.ps1` runs the API scripts under PowerShell 7 in Docker. |

More, with the dev-only fixes: [README, Common problems](../../README.md#common-problems).
