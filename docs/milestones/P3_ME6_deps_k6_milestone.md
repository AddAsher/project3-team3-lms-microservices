# Milestone ME6: Dependency Fix and k6 Load, Stress and Performance Tests (P3 LMS, Team 3)

> **For Claude Code.** Read this whole file before changing anything. Also read:
> - `docs/ASSUMPTIONS.md` (especially D-17, D-18, D-20)
> - `docs/security/hardening.md` and `scripts/security-scan.ps1`
> - `services/identity-service/pom.xml` (the lz4-java / snappy-java pins, about lines 169–182)
> - `scripts/lms.ps1`, `infra/compose/`, `config-repo/api-gateway.yml` (rate limits)
> - `docs/SEED_USERS.md` and content-service's README "Sample data" (seed IDs)
> - the controllers and OpenAPI files of course-service, content-service and enrolment-assessment-service (read only)
> - HLD sections 2.2 (NFR-003, 004, 005), 4.8, 6 (perf-smoke) and 7.2 (Load, Stress, Performance rows)
>
> Do the tasks in order, run the checks after each one, and stop and report if a check fails and you can't fix it without breaking a rule below.
>
> Naming: **ME0, ME1, …** are Albert's milestones. **M1–M6** are the modules and teammates: M1 Albert (identity/platform/integration lead), M2 Tushar (course), M3 Orestes (content), M4 Dennis (enrolment-assessment), M5 Vera (review), M6 Mike (notification/observability).

## Goal

1. **Security goes green for everyone:** pin the fixed lz4-java and snappy-java versions in course-service, content-service and enrolment-assessment-service, as already done in identity-service and the gateway. The owners have agreed to this change.
2. **P3-TST-005:** k6 scripts for **load**, **stress** and a short **perf-smoke**, run against the real stack, with results checked against the NFRs and saved as a report Albert can show in the presentation.

## Context

- **Branch:** you're on `module/m1-identity`, up to date with `dev`. The repo is **public**, so GitHub Actions minutes are free.
- **Branch protection** on `dev` and `main` requires `ci-ok`. Albert adds `security-ok` once this milestone's commit 1 is merged.
- **The stack:** `.\scripts\lms.ps1 up` (normal mode) or `up -Ha` (2 copies of gateway, identity, course and enrolment-assessment behind nginx on 8080). Everything goes through the gateway: JWT, RBAC, rate limits (100 requests/min per user, 20/min per IP on `/auth/**`, both overridable with `LMS_RATE_LIMIT_USER_PER_MINUTE` and `LMS_RATE_LIMIT_AUTH_IP_PER_MINUTE`, per D-17).
- **Seed data (dev):**
  - 27 users from `docs/SEED_USERS.md`, password `Password123!`;
  - 11 published courses plus 1 draft, owned by trainer1–5 (course-service);
  - modules, lessons, enrolments and progress for learner1–4 (content-service, with fixed UUIDs in its README).
  - **enrolment-assessment-service has no seed yet** (Dennis is adding it). Don't depend on seeded enrolments there; the enrol scenario creates its own.
- **The enrolment saga:** `POST /api/v1/courses/{id}/enrolments` returns **202 PENDING**; `GET /api/v1/enrolments/{id}` shows CONFIRMED or REJECTED once course-service has answered over Kafka. A learner can only enrol once per course (409 otherwise).
- **NFR targets** (HLD §2.2):

  | NFR | Type | Target |
  |---|---|---|
  | NFR-003 | performance | p95 ≤ 500 ms for reads and ≤ 800 ms for writes at **100 concurrent virtual users** |
  | NFR-004 | load (throughput) | ≥ 200 requests/s on a mixed workload, with an error rate under 1% |
  | NFR-005 | stress | at **2× target load**, the system answers **429 or 503 quickly** (p95 < 1 s) instead of hanging |
  | NFR-011 | saga | the enrolment saga completes within 5 s p95 at nominal load |

- **It all runs on one laptop** (Docker Desktop, about 23 GB). Numbers may miss the targets because of the single machine. **Report real numbers honestly**: don't tune scripts until they "pass", and explain any miss.

## Git rules

- **You make the commits. Albert pushes.** You may run `git status`, `diff`, `log`, `show`, `add` and `commit`, and read-only `gh` commands (`gh run list/view/watch`, `gh pr checks`, `gh issue list`).
- **Never** run `push`, `pull`, `fetch`, `merge`, `rebase`, `reset`, `checkout`/`switch` (to change branch), `stash`, `restore`, `revert`, `tag`, anything that rewrites history, or any `gh` command that changes anything.
- **Before starting:** run `git status`. You should be on `module/m1-identity`, and the only untracked file allowed is this milestone file in `docs/milestones/`. If there's anything else, stop and report. **Include the milestone file in commit 1.**
- Make **exactly the commits in "Commits"**, plus in Phase B any `fix(ci): ...` commits needed. Use Conventional Commit messages.
- Never commit `target/`, IDE files, `.env*` (other than `.env.example`), keys or `secrets/`, `.claude/`, or raw k6 output bigger than about 1 MB (summaries only; see Task 4).

## Hard rules

1. **Pom changes:** in course, content and enrolment-assessment, change **only** the `<dependencyManagement>` pins for lz4-java and snappy-java, copied exactly from identity-service. Nothing else in teammates' code.
2. **k6 runs through Docker** (`grafana/k6:<latest stable>`). Don't install k6 on Albert's machine.
3. **Never lower a gate or a target.** If an NFR target is missed, report it with the numbers and the likely cause.
4. **Performance runs raise the rate limits only through the env overrides,** only for that run, and the report says so. The stress test runs with the **normal limits**, because the 429s are what NFR-005 expects to see.
5. **Load tests must not break the demo data:**
   - never lock, change or deactivate seed users;
   - the enrol scenario registers **fresh throwaway learners** (e.g. `k6-<run>-<n>@lms.test`) and uses those;
   - reads may use the seed accounts;
   - after the runs, `.\scripts\lms.ps1 reset` restores a clean demo state. Do the reset at the end, and say so.
6. **Files you may not touch:** `frontend/`, `scripts/github_bootstrap.py`, `scripts/backlog.json`, `.gitattributes`, the instructor's HLD/LLD in `docs/`, and teammates' code apart from rule 1.
7. **Docker must be running.**

## Tasks

### Task 1: Pin lz4-java and snappy-java (published first)

- Copy the two `<dependencyManagement>` entries from `services/identity-service/pom.xml` into the poms of **course-service, content-service and enrolment-assessment-service**. If a pom already has a `<dependencyManagement>` block, add the entries to it; don't duplicate the block.
- Run `.\mvnw.cmd verify` in each of the three, and `.\scripts\security-scan.ps1` for dependencies plus those three images. **0 findings** is expected. If anything else shows up, report it.
- Check that no other Kafka-using service is missing the pins: grep every pom for `spring-boot-starter-kafka` / `kafka-clients`. If review-service or notification-reporting-service now use Kafka without the pins, add them the same way and say so in the report. The owners agreed for all services.

**Commit 1** here. Then print a **Phase A handoff** and keep going:
- the commit hash;
- "Albert can push and merge this into `dev` now; after that, add `security-ok` to the branch ruleset";
- a short team message: pull `dev`; lz4/snappy pinned in course, content and enrolment (and any others), so Security should be green on your PRs; if you add Kafka to a service, copy the same two pins.

### Task 2: k6 scripts (P3-TST-005)

Put everything in `tests/perf/`:
- **`lib/auth.js`:** logs in once per virtual user (or once per test in `setup()`) and reuses the token until it nears expiry (15-minute access tokens). Never log tokens.
- **`lib/config.js`:** base URL from `BASE_URL` (default `http://api-gateway:8080`, when k6 runs inside `lms-net`); seed IDs (a few published course UUIDs, learner1's enrolled course, trainer1); thresholds.
- **`load.js`, the nominal mixed workload (NFR-003, NFR-004, NFR-011):**
  - Ramp to **100 virtual users**, hold for **5 minutes**, then ramp down.
  - **Mix:**

    | Share | Requests |
    |---|---|
    | 60% catalogue reads | `GET /api/v1/courses` with page, sort and filters; `GET /api/v1/courses/{id}` |
    | 20% content reads | learner1–4's enrolled courses: `GET /courses/{id}/modules`, `GET /lessons/{id}`, `GET /courses/{id}/progress` |
    | 10% identity | `GET /users/me` |
    | 10% writes | enrol a throwaway learner in a published course (`POST .../enrolments` → 202), then poll `GET /enrolments/{id}` until CONFIRMED or REJECTED, recording the **saga time** as a custom `Trend` (`saga_duration`); `PUT /lessons/{id}/progress` for seed learners (idempotent) |

  - **Thresholds,** tagged as reads or writes:
    - `http_req_duration{kind:read}` p(95) < 500;
    - `http_req_duration{kind:write}` p(95) < 800;
    - `http_req_failed` rate < 0.01;
    - `http_reqs` rate ≥ 200;
    - `saga_duration` p(95) < 5000.
  - **Treat these as expected, not errors:** 202 and 409 on enrol, and 429 if it ever appears in load (it shouldn't, because limits are raised for this run; see Task 3).
- **`stress.js`, ramp to 2× (NFR-005):** run the same mix, ramping to **200 virtual users** and beyond, with the **normal rate limits**.
  - **Pass condition:** responses stay fast, with `http_req_duration` p(95) < 1000 **including the 429s and 503s**, and nothing hangs (no timeouts).
  - **Record** the share of 429 and 503 responses and the error types.
  - Use k6 `expected_response` callbacks so 429 counts as "expected under stress".
- **`perf-smoke.js`** (HLD §6): **50 virtual users for 60 seconds** on reads only, with the read thresholds. Used by CI (Task 4) and as a quick local check.
- **Per-endpoint breakdown:** tag requests with `name` (grouped paths, e.g. `GET /courses/{id}`) so the summary shows p95 for each endpoint. This covers HLD §7.2's "Performance: per-endpoint latency, top 10 endpoints".
- **`tests/perf/run.ps1`** (5.1 and 7 compatible):
  - Parameters: `-Test load|stress|smoke`, `-Ha`, `-OutDir`.
  - It runs `grafana/k6` in Docker **attached to `lms-net`**, mounts `tests/perf`, and passes `BASE_URL`.
  - It writes `--summary-export` JSON and the **k6 web dashboard HTML report** (`K6_WEB_DASHBOARD=true`, `K6_WEB_DASHBOARD_EXPORT=...html`) to the out folder.
  - For `load` and `smoke`, it **checks the stack was started with the raised limits** (it can read the gateway container's env with `docker inspect`) and prints the exact `up` command if not.

### Task 3: Run the tests for real

1. **Normal mode, load:**
   ```
   $env:LMS_RATE_LIMIT_USER_PER_MINUTE='100000'
   $env:LMS_RATE_LIMIT_AUTH_IP_PER_MINUTE='100000'
   .\scripts\lms.ps1 up
   .\tests\perf\run.ps1 -Test load
   ```
2. **HA mode, load:** the same with `up -Ha`. Compare with normal mode: does running two copies change throughput or p95?
3. **Stress, with normal limits** (`down`, clear both env vars, `up`): `.\tests\perf\run.ps1 -Test stress`. Check NFR-005.
4. **`perf-smoke`** once in normal mode.
5. **During the load run,** take a `docker stats --no-stream` snapshot: CPU and memory per container. Note which container is the bottleneck.
6. **After all runs,** run `.\scripts\lms.ps1 reset` to restore the clean demo data. Then `up`, run `smoke.ps1` to check the demo state is healthy, and `down`.

If a target is missed, do **one** quick investigation: which endpoint, and which container is maxed out. Suggest a cause (laptop CPU, connection pool size, a slow query). **Don't change teammates' code to fix it.** For identity or gateway (yours), a small safe fix is allowed (e.g. a missing index on `users.email`, or the HikariCP pool size), with a before/after number.

### Task 4: CI perf-smoke, report and docs

- **`.github/workflows/perf.yml`:**
  - runs on `workflow_dispatch`, and nightly on `dev` (`schedule`);
  - steps: build and start the stack the way the `stack` job in `ci.yml` does (with raised limits for this job only), run `perf-smoke.js`, upload the summary JSON and HTML report as an artifact (`retention-days: 14`), then `down -v`;
  - **fails if a threshold fails.**

  Not on PRs, to keep PR feedback fast. `actionlint` must be clean.
- **`docs/perf/REPORT.md`** (the presentation source), plain language:
  1. **Setup:** machine (CPU, RAM, Docker memory), mode, virtual users, duration, rate limits used.
  2. **A table per NFR:** target, measured value, PASS/MISS.
  3. **Per-endpoint p95 table** (top 10 by request count).
  4. **Saga duration:** p50 and p95.
  5. **Normal vs HA comparison.**
  6. **Stress:** when 429s started, p95 under stress, error breakdown.
  7. **Bottleneck** from `docker stats`.
  8. **What would change in production** (several machines, managed Postgres and Kafka, more replicas).

  Save the **HTML dashboard reports** under `docs/perf/reports/` (only if each is under about 1 MB; otherwise link the CI artifact) and the summary JSONs.
- **`tests/perf/README.md`:** how to run each test, how to read the HTML report, and the rate-limit overrides.
- **Root `README.md`:** one line for `tests\perf\run.ps1`.
- **`docs/ASSUMPTIONS.md`: add D-21 "Performance testing":**
  - k6 in Docker;
  - perf runs raise rate limits through env vars, while stress keeps the normal limits;
  - throwaway learners for writes, and a reset afterwards;
  - single-laptop limitation;
  - perf-smoke runs nightly and on demand, not on PRs.

**Commit 2** after Task 2 (scripts). **Commit 3** after Task 4 (workflow, report, docs).

### Phase B: after Albert pushes

Albert will push and open (or update) the PR into `dev`, then tell you "pushed". Then:
1. Watch CI and Security with `gh run list` / `gh run watch`. **Security should be green this time,** since the pins are in.
2. Albert will also trigger `perf.yml` manually on the branch once the PR is open (Actions → Perf → Run workflow) and tell you. Watch that run too.
3. If anything of ours fails, fix it with a `fix(ci): ...` commit and tell Albert to push. Never weaken a gate or threshold to get green. If the GitHub runner is simply slower than the laptop, report the numbers. Changing a CI-only threshold needs Albert's OK, and has to be written down in D-21.

## Commits

1. `fix(deps): pin lz4-java and snappy-java in course, content and enrolment-assessment` — after Task 1. Includes this milestone file.
2. `test(perf): k6 load, stress and perf-smoke scripts with run.ps1` — after Task 2.
3. `test(perf): perf workflow, results report and docs (P3-TST-005)` — after Task 4.
4. Phase B only: `fix(ci): ...` as needed.

## Acceptance checks

| Check | Expected |
|---|---|
| `verify` in course, content, enrolment-assessment (+ any other pinned) | passes |
| `security-scan.ps1` (dependencies + those images) | 0 findings |
| `load` (normal mode) | completes; NFR-003, 004, 011 numbers reported with PASS/MISS |
| `load` (HA mode) | completes; comparison reported |
| `stress` | NFR-005 numbers reported; 429 share; no hangs |
| `perf-smoke` | thresholds pass locally |
| `docs/perf/REPORT.md` | filled with real numbers and HTML reports saved or linked |
| Demo data after the runs | `reset`, then `up` and `smoke.ps1` pass |
| `actionlint` | 0 errors |
| **Phase B:** CI, Security and Perf on GitHub | CI and Security green; Perf result reported (green, or numbers plus an explanation) |
| `git log --oneline` | commits 1–3 plus any `fix(ci)` |
| `git status` | clean |

## Known gotchas

- **k6 inside Docker on Windows:** `localhost` inside the k6 container is the container itself. Attach it to `lms-net` and use `http://api-gateway:8080` (normal mode) or `http://edge:8080` (HA mode; check the edge service name in `compose.ha.yml`).
- **Rate limits come from the gateway container's environment,** so they're fixed when it starts. Changing the env vars needs a restart (`lms.ps1 up` recreates it). Check with `docker inspect`.
- **The per-IP sign-in limit:** all k6 traffic comes from one container IP, so 100 virtual users logging in at once would trip 20/min without the override. Log in once per virtual user and reuse the token.
- **Registering throwaway learners** also goes through `/auth/register` (auth IP limit). Do it in `setup()` in batches, or raise the auth limit for the load run (already in the commands above).
- **409 on enrol** (already enrolled) is expected if a throwaway learner is reused; tag and exclude it from the error rate.
- **The saga needs Kafka and course-service healthy.** If enrolments stay PENDING, check the course-service logs for `ValidateCourse` handling before blaming k6.
- **k6's `http_req_failed`** counts 4xx/5xx by default. Use `http.setResponseCallback(http.expectedStatuses(...))` per scenario so expected 202/409/429 aren't counted as failures.
- **The HTML dashboard export** needs a recent k6 (0.49+). The `grafana/k6` image has it.
- **GitHub runners** have 2 CPUs (a laptop typically has many more). CI perf-smoke may miss the read p95 target. Report it; don't quietly raise it.

## Final report

Keep it short, in this order:

1. **Check results:** every acceptance check, with real results; "not run" with the reason where applicable.
2. **The NFR table** (target, measured, PASS/MISS), normal and HA, plus stress.
3. **Bottleneck and suggested improvements** (who owns each: Albert or the teammate).
4. **What you built** in a few bullets, plus **decisions not covered by this file**.
5. **Commits made:** `git log --oneline`.
6. **PR description** for `module/m1-identity` → `dev`, filled in using `.github/pull_request_template.md`, with `Closes #<P3-TST-005>` (`gh issue list`).
7. **Merge commit message:** title and description.
8. **Discord message** (as if merged):
   - pull `dev`;
   - Security should now be green;
   - how to run the k6 tests;
   - the headline numbers;
   - any performance issue found in someone's service, by name.
9. **Explain it simply,** for the presentation:
   - load vs stress vs perf-smoke;
   - what p95 means;
   - why the limits are raised for load but not for stress;
   - what the numbers say;
   - single-laptop caveats;

   plus **likely instructor questions** with short answers:
   - how many users can it handle;
   - what happens beyond that;
   - where's the bottleneck;
   - how would you scale it;
   - why k6.
