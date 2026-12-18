# Milestone ME7: Stage/Prod-like Environments and Continuous Delivery (P3 LMS, Team 3)

> **For Claude Code.** This milestone has **two parts, run in separate sessions**:
> - **Part A:** environments (P3-ENV-002)
> - **Part B:** image registry and deployment (P3-CI-002)
>
> **Do only the part you're asked for** ("do Part A" or "do Part B"). Stop at the end of that part.
>
> Read this whole file first. Also read:
> - `docs/ASSUMPTIONS.md` (especially D-09, D-14, D-15, D-17, D-18, D-20, D-21) and `docs/CI.md`
> - `docs/security/hardening.md`
> - `infra/compose/compose.yml`, `infra/compose/compose.ha.yml`, `infra/edge/nginx.conf`
> - `scripts/lms.ps1`, `config-repo/`, `.env.example`
> - `.github/workflows/*.yml`
> - identity-service's `JwtKeyProvider` and seed setup
> - `docs/FRONTEND.md`, `frontend/Dockerfile`, `frontend/nginx.conf` and the frontend's API config (`src/api/`)
> - HLD sections 2.2 (NFR-002, 007, 015, 016, 019), 3.6, 4.9 (Transport, Secrets), 4.14, 4.15 and 6
>
> **ME8 is merged:** `frontend/` and a `web` service (nginx, host port 5173 in dev) now exist. So there are **9 images**, not 8: everywhere this file says "the 8 images", include `web`. See A0 and A2/A3 for how the frontend runs in stage and prod-like.
>
> Naming: **ME0, ME1, …** are Albert's milestones. **M1–M6** are the modules and teammates: M1 Albert (identity/platform/integration lead), M2 Tushar (course), M3 Orestes (content), M4 Dennis (enrolment-assessment), M5 Vera (review), M6 Mike (notification/observability).

## Backlog acceptance criteria (from the team workbook)

Check the exact text with `gh issue view` for P3-ENV-002 and P3-CI-002 before starting, and follow it if it differs from the summary below.
- **P3-ENV-002:** dev, test, stage and prod-like environments run from compose files and profiles. Stage has TLS at the edge, docker secrets, JSON logs and sanitized sample data. Prod-like has replicas for the HA services, strict CORS, limited actuator, security headers, no demo seed (bootstrap admin from a secret) and a backup job (HLD §4.14).
- **P3-CI-002:** images built once, tagged with the git SHA and pushed to GHCR. The same digest is promoted from dev to stage to prod-like (NFR-015). CD runs on a self-hosted runner labelled `lms-local`: pull images by SHA → `up --wait` → migrations and seed → smoke test → record the deployed version. Rollback to the previous tags on smoke failure. Prod-like needs manual approval (HLD §6.1).

## Context

- **Branch:** `module/m1-identity`, up to date with `dev`. The repo is **public** (`AddAsher/project3-team3-lms-microservices`).
- **Branch protection:** `dev` and `main` require `ci-ok` and `security-ok`.
- **Dev today:**
  - `.\scripts\lms.ps1 up` for normal mode, `up -Ha` for HA mode (2 replicas of gateway, identity, course and enrolment-assessment behind the nginx `edge` on 8080);
  - `.env.dev` plus the dev JWT key in `secrets/`, both git-ignored;
  - the config server serves `config-repo/` per profile (dev, stage and prod files exist for some services);
  - identity and content load their demo seed in dev and stage via `db/seed/dev`.
- **Windows 11 with PowerShell 5.1 and Docker Desktop.** Albert pushes; you never do.

## Git rules (both parts)

- **You make the commits. Albert pushes.** You may run `git status/diff/log/show/add/commit` and read-only `gh` commands (`gh run list/view/watch`, `gh pr checks`, `gh issue list/view`, `gh api` GET).
- **Never:**
  - `push`, `pull`, `fetch`, `merge`, `rebase`, `reset`, `checkout`/`switch`, `stash`, `restore`, `revert`, `tag`, or anything that rewrites history;
  - any `gh` command that changes something;
  - registering or configuring a GitHub runner yourself (Albert does that, following your instructions).
- **Before starting a part:** run `git status`. You should be on `module/m1-identity`, and the only untracked file allowed is this milestone file in `docs/milestones/`. If there's anything else, stop and report. **Include the milestone file in that part's first commit if it isn't committed yet.**
- Never commit `target/`, IDE files, `.env*` (other than `.env.example`), anything in `secrets/` (keys, certificates, passwords), `.claude/`, or `deploy-state.json`.

## Hard rules (both parts)

1. **Dev keeps working exactly as before:** `lms.ps1 up` and `up -Ha`, all API scripts, CI. New environments are added beside it, as override files and profiles.
2. **Template files stay identical across the six services.** A template change goes to identity first, then the other five, as in earlier milestones. **Teammates' code is off limits.** If an environment needs something from their service, report it.
3. **Secrets:**
   - never committed;
   - generated locally by scripts into `secrets/` (git-ignored);
   - mounted as docker secrets in stage and prod-like;
   - in CI, only GitHub's own `GITHUB_TOKEN` is used.

   Check with gitleaks (`scripts/security-scan.ps1 -Scan secrets`) before each commit.
4. **Gates stay as they are:** 95% coverage, scans, `ci-ok`, `security-ok`.
5. **Docker must be running.**

---

# Part A: Environments (P3-ENV-002)

## A0. Identity OpenAPI contract (small, do first)

ME8 found that `contracts/openapi/` has no identity contract, so the frontend's identity types are written by hand.
- Add **`contracts/openapi/identity.yaml`**, exported from identity-service's running `/v3/api-docs` and tidied to match the style of the existing contracts (course, content, enrolment). Remove the `/info` endpoint as the others do, or keep it consistently; say which.
- Run `npm run gen:api` in `frontend/` and switch the hand-written identity types to the generated ones where it's a straight swap. Keep the coverage gate and `check:api` green.
- Don't write contracts for review or notification-reporting (Vera's and Mike's). Report that they're still missing.
- Commit it separately: `docs(contracts): identity OpenAPI contract and generated frontend types`.

## A1. Environment selection

- `.\scripts\lms.ps1 up -Env dev|stage|prod-like`, with `dev` as the default and existing behaviour. `-Ha` stays for dev. **prod-like always runs the HA replicas.**
- **Compose files:**
  - `compose.yml` (base)
  - `compose.dev.yml` (only if dev-only things need moving out of the base without changing dev's behaviour)
  - **`compose.stage.yml`**
  - **`compose.prod-like.yml`** (which also brings in `compose.ha.yml`'s replicas and edge)
- `lms.ps1` picks the env file (`.env.stage`, `.env.prod-like`, both git-ignored, created from `.env.example` with random passwords on first use, like dev) and the compose files. It remembers the running env so that `down`, `ps`, `logs`, `rebuild` and `reset` work. **Refuse to start a second environment while one is running** (same host ports).
- **Add `make up ENV=stage|prod-like`** to the Makefile.

## A2. Stage

- **Profile:** `SPRING_PROFILES_ACTIVE=stage` for every service, config-server and the gateway. Add any missing `config-repo/*-stage.yml` files (logging, CORS for `https://localhost:5443`, Swagger on).
- **TLS at the edge:**
  - `edge` (nginx) serves **HTTPS on host port 8443**, and port 8080 redirects to HTTPS (301);
  - certificate: a **self-signed cert** for `localhost`, generated by `lms.ps1` on first use (an OpenSSL container, the same way the JWT key is made) into `secrets/tls/`, mounted read-only;
  - TLS 1.2+ only;
  - **HSTS** (`Strict-Transport-Security: max-age=31536000`) is sent **only on HTTPS**, by the edge. This closes the HSTS item deferred in D-20.
  - **Scripts:** the API scripts need a `-BaseUrl https://localhost:8443` and a `-SkipCertificateCheck` option that works on 5.1 and 7 (on 5.1, a callback in the shared `tests/api/lib/http.ps1` HttpClient handler, used only when asked).
- **Docker secrets:**
  - DB passwords and the JWT private key become **compose secrets** (`secrets/stage/*`), not env vars.
  - Services read them through Spring's **config tree** (`spring.config.import: optional:configtree:/run/secrets/`) with file names that map to the existing property names, so no `application.yml` placeholders change for dev. If this needs a template change, do it in all six (rule 2) and test it.
  - Postgres reads its passwords from `*_FILE` variables (the init script must support it).
  - Check with `docker inspect` that no password appears in any container's env in stage.
- **JSON logs** in stage (P3-ENV-002 asks for it). Spring Boot's structured logging (`logging.structured.format.console: ecs` or `logstash`) via `config-repo/application-stage.yml`, with `traceId`, `spanId` and `requestId` included. Dev keeps plain text.
- **Sample data:** stage loads the same synthetic demo seed as dev (it's sanitized: fake names, `@lms.test` emails, a demo password). Say so in D-22.
- **Resource limits** (`deploy.resources.limits`) for every container in stage. They fit in the 23 GB Docker Desktop has.

## A2b. The frontend in stage and prod-like

- **Build once still applies to `web`** (Part B promotes the same digest to every environment), so the API base URL can't stay a build-time `VITE_API_BASE_URL` only. Give the `web` image **runtime config**: nginx serves a small `/config.js` (or `config.json`) generated at container start from an env var (`LMS_API_BASE_URL`), and the app reads it first, falling back to `import.meta.env.VITE_API_BASE_URL` for `npm run dev`. Keep the CSP working (no inline script; extend `script-src 'self'` only if needed). TDD the config loader and keep the coverage gate.
- **Ports:** the edge serves the API on **https://localhost:8443** (as above) and the frontend on **https://localhost:5443** (same self-signed cert; 5173 redirects to it, or isn't published in stage/prod-like; say which). Separate ports avoid SPA routes such as `/courses` colliding with API paths.
- **CORS:** stage and prod-like allow **`https://localhost:5443`** only (prod-like via `CORS_ALLOWED_ORIGINS`, no defaults). `http://localhost:5173` must be rejected in prod-like.
- **Checks:** in stage and prod-like, open https://localhost:5443, sign in (stage: a seed user; prod-like: the bootstrap admin), reload (session restored), sign out. Use throwaway users for anything that changes data, as in ME8.

## A3. Prod-like

- **Profile `prod`.** HA replicas (gateway, identity, course and enrolment-assessment ×2) behind the HTTPS edge (same TLS as stage, separate secrets under `secrets/prod-like/`).
- **No demo seed:** the dev/stage seed locations aren't loaded.
- **Bootstrap admin:** identity-service creates **one ADMIN** at startup **only if no admin exists**, from secrets `LMS_BOOTSTRAP_ADMIN_EMAIL` and `LMS_BOOTSTRAP_ADMIN_PASSWORD`, which `lms.ps1` generates into `secrets/prod-like/` and prints **once** when first created. Audit it (`USER_REGISTERED` with actor `system`). TDD it in identity-service:
  - created when there are no admins;
  - skipped when one exists;
  - prod fails fast if the secrets are missing **and** no admin exists.
- **Strict CORS:** origins from `CORS_ALLOWED_ORIGINS` (set to `https://localhost:5443`, the frontend's origin, in `.env.prod-like`), no defaults.
- **Swagger off** (already in `*-prod.yml`; check it, including the gateway's aggregated UI).
- **Actuator:** health and prometheus only (already). Check it.
- **Security headers:** the gateway's from ME5, plus HSTS from the edge.
- **Backups (NFR-002):**
  - a `backup` service, run by `lms.ps1 backup` (and `scripts/backup.ps1`), does a `pg_dump` of the six databases into a named volume `pgbackups`, keeping the last 7 runs;
  - `lms.ps1 restore <timestamp>` restores them;
  - a scheduled nightly run inside compose (a small loop container) is optional; say what you chose.
- **Recovery drill (NFR-002: RTO ≤ 2 min, RPO 0 for committed writes):**
  1. In prod-like, register a user.
  2. `docker kill` Postgres.
  3. Show compose restarts it, the services recover by themselves (`restart: unless-stopped` + health checks), and the user is still there. **Measure the recovery time.**
  4. Then do backup → delete a row → restore → the row is back.
  5. Write the numbers in the report.

## A4. Checks, docs, commits

- **Run for real:**
  - **dev:** `up` and `up -Ha` with all API scripts (nothing broke);
  - **stage:** `up -Env stage` with all API scripts via `https://localhost:8443` (`-SkipCertificateCheck`); plus HTTP → HTTPS redirect, HSTS present, no passwords in `docker inspect`, JSON log lines;
  - **prod-like:** `up -Env prod-like`; the bootstrap admin can log in; demo users don't exist; Swagger is off; CORS rejects `http://localhost:5173`; the recovery drill; then `down`.
- **CI stays green:** `ci.yml`'s stack job keeps using dev. Optionally add a CI job that starts **stage** and runs `smoke.ps1` over HTTPS, if it fits in the time; it's not required.
- **Docs:**
  - **`docs/ENVIRONMENTS.md`:** table of dev/stage/prod-like (profile, ports, TLS, secrets, seed, replicas, CORS, Swagger, logs); how to start each; certificate trust note (the browser warning is expected; how to trust the self-signed cert on Windows if wanted); the bootstrap admin; backup and restore; the drill results.
  - **Root `README.md`:** the `-Env` option.
  - **`docs/ASSUMPTIONS.md`: add D-22 "Environments":** stage/prod-like on one host, self-signed TLS, config-tree secrets, stage reusing the synthetic seed, bootstrap admin, backups to a volume (not off-host; production would ship them elsewhere), and the RTO/RPO measured.
- **Commits** (after the A0 commit):
  1. `feat(infra): stage and prod-like environments with TLS edge, docker secrets and JSON logs`
  2. `feat(identity): bootstrap admin from secrets for prod-like`, if done separately; otherwise fold it into commit 1 and say so
  3. `feat(infra): backups, restore and recovery drill; environments docs (P3-ENV-002)`

  The `web` runtime config (A2b) goes in commit 1, or its own `feat(frontend): runtime API config for build-once images` commit; say which.

**End of Part A:** report the checks, numbers and decisions; give a PR description (`Closes #<P3-ENV-002>`), a merge message and a Discord message; then **stop**. Phase B, after Albert pushes and says "pushed": watch CI and Security and fix ours with `fix(...)` commits, never weakening a gate.

---

# Part B: Image registry and deployment (P3-CI-002)

**Only start Part B when Albert says "do Part B"**, in a new session, after Part A is merged into `dev`.

## B1. Images to GHCR, built once

- **New workflow `.github/workflows/images.yml`:**
  - **on push to `dev`** (after merge): build the 9 images (8 services plus `web`) **once** and push them to **`ghcr.io/addasher/lms-<name>`**, tagged with the **full git SHA** and `dev`. Use `GITHUB_TOKEN` with `packages: write`, and Docker Buildx with the GitHub Actions cache;
  - **on tag `v*`:** **no rebuild**. Add the version tag (e.g. `v1.0.0`) to the **same image digest** that the tagged commit's SHA tag points to, using `docker buildx imagetools create` or `crane tag`. That's NFR-015, the same digest promoted.
  - Record each image's digest in the job summary.
- **Package visibility:** GHCR packages start **private** even for a public repo. Document the one-time step for Albert: Profile → Packages → each `lms-*` package → Package settings → **Change visibility → Public**, so pulls need no login. Or log in with a PAT on the runner; say which you recommend.
- **Compose:** each app service gets `image: ${LMS_REGISTRY:-lms}/<name>:${LMS_IMAGE_TAG:-dev}` and keeps its `build:`.
  - Dev still builds locally exactly as before (`LMS_REGISTRY` unset gives `lms/<name>:dev`).
  - Stage and prod-like **pull by SHA** when `LMS_REGISTRY=ghcr.io/addasher/lms-` and `LMS_IMAGE_TAG=<sha>` are set, and never build. Check the naming works both ways.

## B2. CD with a self-hosted runner

- **Self-hosted runner on a public repo, safety first.** Anyone can open a PR on a public repo, and a self-hosted runner would run their code on Albert's PC. So:
  - the deploy workflow **never** triggers on `pull_request` or `pull_request_target`; only on `push` to `dev`, `release: published`, and `workflow_dispatch`;
  - jobs that use `runs-on: [self-hosted, lms-local]` check `github.repository == 'AddAsher/project3-team3-lms-microservices'` and that the ref is `dev`, `main` or a `v*` tag;
  - document for Albert:
    - Settings → Actions → General → **"Require approval for all external contributors"** for fork PR workflows;
    - Settings → Actions → Runners: the runner **only** for this repo;
    - run it as a normal user (not admin);
    - stop it when not needed.
- **`.github/workflows/cd.yml`:**
  - **`deploy-dev`** (on push to `dev`, after `images.yml` succeeds; use `workflow_run`, or one job that waits for the images): on the `lms-local` runner, deploy **dev**;
  - **`deploy-stage`** (on release): deploy **stage** with the release's SHA;
  - **`deploy-prod-like`** (after stage, using a GitHub **Environment `prod-like`** with **required reviewers = Albert**, which is free on public repos): deploy **prod-like** after manual approval;
  - **each deploy job:**
    1. `docker compose ... pull` the SHA-tagged images;
    2. `up -d --wait`;
    3. Flyway runs automatically at service start; the seed applies per profile;
    4. run `tests/api/smoke.ps1` against that environment;
    5. on success, write `deploy-state.json` (git-ignored, kept on the runner machine, e.g. `%USERPROFILE%\lms-deploy\deploy-state.json`) with env, SHA, digests and time, and keep the **previous** entry too;
    6. put the deployed version in the job summary;
  - **rollback:** if the smoke test fails, redeploy the **previous** SHA from `deploy-state.json`, run the smoke test again, and **fail the job** (so it shows red) whether or not the rollback worked. Report both results in the summary.
  - **Flyway and older images (found by Orestes's runbook drill):** an image built before a service's `R__` seed file existed refuses to start on a database where that seed has run ("Detected applied migration not resolved locally"). The rollback deploy must start services with `SPRING_FLYWAY_IGNOREMIGRATIONPATTERNS=":missing,:future"` (rollback only, not normal deploys), and the rollback test must cover it. Record it in D-23.
  - **Prove rollback:** a `workflow_dispatch` input `simulate_failure: true` makes the smoke step fail on purpose. Use it once in Phase B.
- **`.github/workflows/release.yml`** (HLD §6): on tag `v*`, create a GitHub Release with notes generated from conventional commits (`gh release create --generate-notes`, or an equivalent action) and attach the compose files and `.env.example`. Albert creates the tag himself later (Git rules forbid you to).
- **Runner setup guide** in `docs/CD.md`. These are steps **Albert** follows, because you can't register runners:
  1. Settings → Actions → Runners → **New self-hosted runner** → Windows x64;
  2. download and extract into `C:\actions-runner`;
  3. `config.cmd` with the shown token, label **`lms-local`**;
  4. run it interactively for the demo (`run.cmd`), or install it as a service;
  5. Docker Desktop must be running;
  6. which PowerShell the runner uses;
  7. how to check it's online.

## B3. Phase B (Part B)

Albert pushes and opens the PR; CI and Security run. **CD can only run after merge** (it triggers on `dev`), so:
1. Merge → `images.yml` pushes images (check the packages and digests) → Albert makes packages public (or sets up a login) → `deploy-dev` runs on his runner. Watch it.
2. Albert runs `cd.yml` by hand with `simulate_failure: true` → check rollback happened and the job is red.
3. **Optional:** Albert creates a test release `v0.9.0` → stage deploy → approval → prod-like deploy. Check the **same digests** are used throughout (NFR-015).

Fix ours with `fix(cd): ...` commits. Never weaken a gate.

## B4. Docs and commits (Part B)

- **`docs/CD.md`:** pipeline diagram (Mermaid: push → CI/Security → images → deploy-dev; release → stage → approval → prod-like); runner setup and safety; GHCR visibility; rollback; how to deploy a specific SHA by hand; NFR-015 evidence.
- **Root `README.md`:** a CD and Images badge, and a link to `docs/CD.md`.
- **`docs/ASSUMPTIONS.md`: add D-23 "Delivery":** GHCR, SHA tags, promote by digest, self-hosted runner and its safety rules, GitHub Environments approval, rollback via `deploy-state.json`, and why it's a local machine and not cloud.
- **Commits:**
  1. `ci: build once and push images to GHCR with SHA tags; promote by digest on release`
  2. `ci(cd): deploy to dev/stage/prod-like on a self-hosted runner with smoke test, rollback and approval; release workflow`
  3. `docs: CD guide, runner setup and D-23 (P3-CI-002)`

**End of Part B:** report, PR description (`Closes #<P3-CI-002>`), merge message, Discord message, and **Explain it simply** for the presentation (build once/promote, why SHA tags, what the runner does, rollback, why approval for prod-like), with likely instructor questions and answers.

---

## Known gotchas

- **Config tree and property names:** files in `/run/secrets/` become properties named after the file (`lms.db.password` → `lms.db.password`). Check how that interacts with the existing `${LMS_DB_PASSWORD}` placeholders (relaxed binding doesn't apply to placeholder lookups). A tiny template change may be the cleanest fix: e.g. `${lms.db.password:${LMS_DB_PASSWORD}}`. Test it in dev (env var) and stage (secret file).
- **Postgres `POSTGRES_PASSWORD_FILE`** is supported by the official image. The custom init script must read the per-service passwords from files too.
- **nginx TLS** on Docker Desktop: mount the cert and key read-only; check `ssl_protocols TLSv1.2 TLSv1.3;`. The browser warns about the self-signed cert; that's expected.
- **Windows PowerShell 5.1 and self-signed certs:** `HttpClientHandler.ServerCertificateCustomValidationCallback` works on .NET Framework 4.7.1+. Test it.
- **Compose `!reset`** is already used in `compose.ha.yml`. Prod-like combines `compose.yml` + `compose.ha.yml` + `compose.prod-like.yml`; check the merged result with `docker compose config`.
- **GHCR image names must be lower-case** (`addasher`, not `AddAsher`).
- **`workflow_run`** triggers only for workflows on the default branch and receives the triggering run's `head_sha`. Use it to deploy the exact SHA the images were built from.
- **Self-hosted runner on Windows:** shell `pwsh` may not exist. Use `shell: powershell` (5.1), or say how to install PowerShell 7. Docker must be reachable for the runner's user.
- **Same host, three environments:** they share ports and the Docker host, so only one environment runs at a time (A1). CD deploys replace whatever is running; say so in `docs/CD.md`.
