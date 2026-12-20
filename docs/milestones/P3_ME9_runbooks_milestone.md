# Milestone ME9: Runbook Index and Platform Runbook (P3 LMS, Team 3)

> **For Claude Code.** Read this whole file first, then:
> - Run `gh issue list --search "P3-DOC-001"` and `gh issue view <n>` to get the **exact acceptance criteria** for P3-DOC-001. If they differ from the summary below, follow the issue and say what differed.
> - Read the existing docs you'll link to:
>   - `README.md`, `docs/ASSUMPTIONS.md`, `docs/ENVIRONMENTS.md`, `docs/CD.md`, `docs/CI.md`, `docs/HA.md`, `docs/FRONTEND.md`, `docs/SEED_USERS.md`, `docs/SERVICE_TEMPLATE.md`
>   - `docs/security/*.md`, `docs/perf/REPORT.md`
>   - everything already in `docs/runbook/` (Orestes's content-service runbook is there; use it as the style reference for per-service runbooks)
> - Skim `scripts/lms.ps1`, `scripts/deploy.ps1`, `scripts/backup.ps1`, the recovery drill script, `tests/api/*.ps1`, and HLD sections on operations (4.14, 4.15, 6) so every command you write actually exists.
>
> Naming: **ME0, ME1, …** are Albert's milestones. **M1–M6** are the modules and teammates: M1 Albert (identity/platform/integration lead), M2 Tushar (course), M3 Orestes (content), M4 Dennis (enrolment-assessment), M5 Vera (review), M6 Mike (notification/observability).

## Goal

Close out Albert's side of P3-DOC-001: an **index** for all runbooks and a **platform runbook** (plus identity and gateway, which are Albert's services). Teammates write their own service runbooks; this milestone does **not** write them and does **not** wait for them.

## Context

- **Branch:** `module/m1-identity`, up to date with `dev`. The repo is **public**.
- **Done so far:** ME0–ME8 and ME7 Parts A and B. Stage/prod-like environments, CD on the self-hosted runner, GHCR images, backups and the recovery drill all exist and are documented.
- **Windows 11, PowerShell 5.1, Docker Desktop.** Albert pushes; you never do.

## Git rules

- **You make the commits. Albert pushes.** You may run `git status/diff/log/show/add/commit` and read-only `gh` commands (`gh issue list/view`, `gh run list/view`, `gh pr checks`, `gh api` GET).
- **Never:** `push`, `pull`, `fetch`, `merge`, `rebase`, `reset`, `checkout`/`switch`, `stash`, `restore`, `revert`, `tag`, anything that rewrites history, or any `gh` command that changes something.
- **Before starting:** run `git status`. You should be on `module/m1-identity`, and the only untracked file allowed is this milestone file in `docs/milestones/`. If there's anything else, stop and report. **Include the milestone file in commit 1.**
- Never commit `.env*` (other than `.env.example`), `secrets/`, `.claude/`, `deploy-state.json`, or any real password, key or token. **No secret values in the docs**: say where a secret lives (`secrets/prod-like/…`), never what it is.

## Hard rules

1. **Docs only.** No code, config, compose, workflow or template changes. If you find a doc that's wrong or a command that doesn't work, fix the **doc**; if the fix needs code, report it instead.
2. **Don't edit teammates' runbooks** or their service READMEs. Link to them.
3. **Every command in the runbooks must be real.** Check each against the scripts (parameter names, paths). Run the read-only ones (`lms.ps1 ps`, `lms.ps1 help`, `--help` style output) to confirm; don't run destructive ones (`reset`, `restore`, the drill) just to check wording.
4. **Link, don't copy.** Where a topic is already documented (ENVIRONMENTS, CD, HA, security), the runbook gives the short "do this" steps and links to the full doc. No duplicated long sections that can drift apart.
5. Docker may be running or not; this milestone doesn't need the stack. If you do start it to confirm something, put it back the way you found it.

---

## Task 1: `docs/runbook/README.md` (the index)

- **Purpose line:** what a runbook is for here (operate and troubleshoot the LMS locally and in stage/prod-like).
- **Service table:** service, owner (M#, name), port(s), health URL, runbook link. For each of the six services plus platform, gateway and frontend (`web`):
  - link the runbook if it exists in `docs/runbook/`;
  - otherwise write **"pending (owner)"**. Don't create placeholder files for teammates.
- **"Where to look first" triage table:** symptom → likely cause → which runbook section. At least:
  - 401 `INVALID_TOKEN` / `TOKEN_REVOKED`, 403, 423 `ACCOUNT_LOCKED`, 429 `RATE_LIMITED`, 503 from the gateway (`X-Rejected-By: api-gateway` vs from a service);
  - enrolment stuck in PENDING (saga, Kafka, course-service);
  - an event not arriving (outbox relay, topic, `.DLT`);
  - a service restart-looping on a Flyway error;
  - the frontend showing "Your access was changed" or not loading (CORS, runtime `/config.js`, port 5173 clash);
  - CI or Security red with no code change (Maven Central 429, Trivy DB, new CVE);
  - a CD deploy red (smoke failed → rollback ran).
- **How to add a service runbook:** a short checklist for teammates (copy the structure of `content-service.md`; required sections; add your row's link in this index in the same PR).
- **Conventions:** commands are PowerShell from the repo root; `make` equivalents where they exist; environment named in each step.

## Task 2: `docs/runbook/platform.md`

Short, task-oriented sections ("To do X: steps; check; if it fails"). Link to the full docs for background.

1. **Start, stop, status, logs, reset** for dev, dev HA, stage and prod-like (`lms.ps1 up -Env …`, `-Ha`, `down`, `ps`, `logs`, `reset`), and the one-environment-at-a-time rule.
2. **First-time setup on a new machine:** prerequisites, what `lms.ps1` generates (env files, JWT key, TLS cert, prod-like bootstrap admin) and where (`secrets/…`, git-ignored). Where the bootstrap admin password is found if the one-time print was missed.
3. **Health checks:** the smoke script per environment (with `-BaseUrl`/`-SkipCertificateCheck` for stage and prod-like), the other API scripts and where each can run (prod-like has no seed users or Swagger).
4. **Self-signed certificate:** why the browser warns, how to accept or trust it (link ENVIRONMENTS.md); do it before a demo.
5. **HA mode:** what runs twice, the HA drill, the raised per-user rate-limit precondition.
6. **JWT signing key:** where it lives per environment, how to rotate it (generate a new key, restart identity; gateway picks up JWKS within 5 minutes; existing tokens fail and users sign in again). If rotation isn't supported by the scripts as-is, say what the steps are by hand and note it.
7. **Rate limits in tests:** why API and Cypress tests clear the dev Redis counters; never in stage/prod-like.
8. **Backup and restore:** `lms.ps1 backup`, `restore <timestamp>`, keep-7, `scripts/backup.ps1` with Task Scheduler; backups stay on this machine.
9. **Recovery drill:** how to run it (crash mode and `-Kill docker-kill`), the measured RTO/RPO, and the Docker 29 `docker kill` finding.
10. **CD and the runner:** start and stop the runner (keep it off when not in use), what each workflow does, deploying a specific SHA by hand (`lms.ps1 up -Tag <sha>`, `deploy.ps1`), reading `deploy-state.json`, what a rollback looks like, the `prod-like` (and `stage`) approval, `simulate_failure`. The runner replaces whatever stack is running.
11. **Releases:** tagging `v*` (Albert only), what happens next (release notes → stage → approval → prod-like), checking the digests match.
12. **CI and Security red with no code change:** re-run first; Maven Central 429 and Trivy DB download failures are transient; a new CVE needs a real fix (pin or base-image bump), never a Trivy ignore without team agreement.
13. **Common local problems:** port 5432 taken (`POSTGRES_HOST_PORT`), port 5173 held by both the web container and `npm run dev`, PowerShell 5.1 quirks the scripts already handle, Docker Desktop memory, stale `LMS_REGISTRY` in a shell (fixed, but how to check).

## Task 3: `docs/runbook/identity-service.md` and `docs/runbook/api-gateway.md`

These are Albert's services, so they get full runbooks in the same structure as `content-service.md`.
- **identity-service:** what it owns (users, roles, status, refresh tokens, lockout, audit, JWKS), health, key endpoints, events published (`lms.identity.events`), seed and bootstrap admin, and troubleshooting: login 401 vs 423 lockout (how to unlock: wait, or an admin action if one exists; never edit the DB by hand in stage/prod-like), refresh-token reuse revoking a family, outbox not publishing, JWKS/key mismatch.
- **api-gateway:** routing, JWT validation via JWKS (cache), RBAC rules file and its matrix test, rate limits (fails open if Redis is down), revocation markers (`lms:tokens-valid-after:{userId}`, whole-second comparison per D-17), header stripping, retries, aggregated Swagger, management port 8090, and troubleshooting by response code using `X-Rejected-By`.

## Task 4: Links and checks

- **Link the index** from the root `README.md` (docs section) and from `docs/ENVIRONMENTS.md` and `docs/CD.md` (one line each).
- **Check every relative link** in the new and edited files resolves to a real file (a small throwaway script is fine; don't commit it).
- **Check every command** against the scripts (rule 3).
- **Secrets check:** `scripts/security-scan.ps1 -Scan secrets` before committing.

## Commits

1. `docs(runbook): runbook index and platform runbook (P3-DOC-001)` (includes this milestone file)
2. `docs(runbook): identity-service and api-gateway runbooks; link the index`

## End of milestone

Report:
- the P3-DOC-001 acceptance criteria and how each is met (or what's still pending, and from whom);
- which runbooks exist and which are pending per owner;
- any doc you found wrong and fixed, and any command or behaviour that needs a code fix (reported, not changed);
- a PR description (**don't** write `Closes #…` while teammates' runbooks are pending; write `Part of #<n>`), a merge commit title and description, and a short Discord message asking the remaining owners for their runbooks and pointing them at the "How to add a service runbook" checklist.

Then **stop**. Phase B, after Albert pushes and says "pushed": watch CI and Security (most jobs will be skipped by the path filter) and fix ours with `fix(docs): …` commits.
