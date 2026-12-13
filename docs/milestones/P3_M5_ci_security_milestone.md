# Milestone M5: CI Pipeline, Security Scans and Hardening (P3 LMS, Team 3)

> **For Claude Code.** Read this whole file before changing anything. Also read:
> - `docs/ASSUMPTIONS.md` (especially D-15 to D-19) and `docs/SERVICE_TEMPLATE.md`
> - the template in `services/identity-service` (especially `common/GlobalExceptionHandler` and test `support/`)
> - `platform/api-gateway` (RBAC rules, matrix CSV)
> - `infra/kafka/create-topics.sh` and `infra/compose/`
> - `scripts/lms.ps1` and `tests/api/*.ps1`
> - `.github/`
> - content-service's `ContentKafkaIntegrationTest`, for the `@DirtiesContext` workaround (read only)
> - HLD sections 2.2 (NFR-008, 014, 015), 4.9 (Transport and headers, Secrets), 6 (CI/CD) and 7
>
> Do the tasks in order, run the checks after each one, and stop and report if a check fails and you can't fix it without breaking a rule below.
>
> Team: Albert (M1 identity/platform/integration lead), Tushar (M2 course), Orestes (M3 content), Dennis (M4 enrolment-assessment), Vera (M5 review), Mike (M6 notification/observability).

## Goal

- **CI on GitHub Actions:** every PR and push to `dev` or `main` builds and tests the projects that changed, enforces the 95% coverage gate, checks the template is still identical across services, and runs the full stack with the API scripts.
- **Security scans:** secrets (gitleaks), dependencies (Trivy filesystem scan) and Docker images (Trivy image scan), failing on **critical or high findings that have a fix** (NFR-008).
- **Small hardening:** security headers at the gateway, and actuator limited to `health` and `prometheus`.
- **Housekeeping from recent reviews:** clearer `MALFORMED_REQUEST` messages, the `@DirtiesContext` trap in the shared test setup, and two unused gateway rules.

Backlog stories, with their acceptance criteria from the team workbook (this milestone is built to match them):
- **P3-CI-001** CI pipeline: "Matrix job per service runs mvn verify and frontend test; coverage report uploaded; PR blocked on failure." There is **no frontend yet**: leave a commented-out placeholder job for it, and note this in D-20. "PR blocked on failure" needs branch protection, which Albert sets up on GitHub; you document how (Task 4).
- **P3-SEC-001** security hardening: "Secret scan in CI (gitleaks) passes; actuator exposes only health and prometheus; CORS allowlist; security headers in stage; OWASP or Trivy report with no critical or high." CORS is already an allowlist (M1/M3); check it's still true.

**Not in this milestone** (record them as future work in D-20):
- P3-CI-002: image push to GHCR, deployment to a self-hosted runner, rollback. Only its Trivy image scan is done here.
- P3-ENV-002 stage environments, and with them TLS and HSTS.
- **Dependabot:** it isn't in the backlog. Don't add it.

## Context

- **Projects:** six services in `services/`, plus `platform/api-gateway` and `platform/config-server`. Each has its own Maven wrapper, JaCoCo gate (95% line and branch) and Dockerfile. Java 21 (`release 21`), Boot 4.1.3, Spring Cloud 2025.1.5. Testcontainers needs Docker, which GitHub's `ubuntu-latest` runners have.
- **API scripts** in `tests/api/`: `smoke.ps1`, `identity-flow.ps1`, `gateway-security.ps1`, `swagger-check.ps1`, `ha-drill.ps1`, `ha-scale.ps1`. They have only been run on **Windows PowerShell 5.1**. CI runs **PowerShell 7 (`pwsh`) on Linux**, so they must work there too.
- **Template parity:** earlier milestones used a checker (comparing template files across the six services, ignoring line endings and the names the script replaces). If it exists as a file, reuse it. If not, write **`scripts/check-template.ps1`** (PowerShell 7 and 5.1 compatible): exit non-zero, and list the differences, when a template file differs between services.
- **The repo is on GitHub** (`AddAsher/project3-team3-lms-microservices`), possibly private. Free private repos get a limited number of Actions minutes a month, so **build only what changed** on PRs.
- **You can't push**, so CI can't run until Albert pushes. That's why this milestone has a **Phase B** (below): after Albert pushes, you watch the run with `gh` (read-only) and fix what fails.

## Git rules

- **You make the commits. Albert pushes.** You may run `git status`, `diff`, `log`, `show`, `add` and `commit`, and **read-only `gh` commands** (`gh run list`, `gh run view`, `gh run watch`, `gh pr checks`, `gh issue list`).
- **Never** run `push`, `pull`, `fetch`, `merge`, `rebase`, `reset`, `checkout`/`switch` (to change branch), `stash`, `restore`, `revert`, `tag`, or anything that rewrites history. Never run `gh` commands that change anything (`gh pr create/merge`, `gh workflow run`, `gh secret set`, …).
- **Before starting:** run `git status`. You should be on `module/m1-identity`, and the only untracked file allowed is this milestone file in `docs/milestones/`. If there's anything else, stop and report. **Include the milestone file in commit 1.**
- Make **the three commits in "Commits"**, then, in Phase B only, any `fix(ci): ...` commits needed to make the GitHub run pass. Use Conventional Commit messages.
- Never commit `target/`, IDE files, `.env*` (other than `.env.example`), keys or `secrets/`, or `.claude/`.

## Hard rules

1. **Template files stay identical across all six services** (same rule as before). Task 1 changes the template: identity-service first, then the other five.
2. **Don't change teammates' code** outside the template files. If CI or a scan fails because of teammate code, **report it** (file, line, finding, suggested fix) and leave it. Don't weaken the check to make it pass.
3. **Never lower a gate:** JaCoCo 95% line and branch, and the scan severities (critical and high). Anything ignored goes in `.trivyignore` or `.gitleaks.toml` **with a comment giving the reason**, and is listed in the report. Only ignore findings with no fix available, or genuine false positives (for example the fake values in `.env.example` or test fixtures).
4. **No real secrets in workflows.** CI creates its own throwaway `.env.dev` and JWT key on the runner. No repository secrets are needed; don't ask for any.
5. **Pin actions to a major version** (e.g. `actions/checkout@v4`); use only well-known actions: `actions/*`, `dorny/paths-filter`, `aquasecurity/trivy-action` (or the Trivy Docker image), and the gitleaks Docker image rather than the licensed gitleaks action.
6. **Files you may not touch:** `frontend/`, `scripts/github_bootstrap.py`, `scripts/backlog.json`, `.gitattributes`, and the instructor's HLD/LLD file in `docs/`. Record decisions in `ASSUMPTIONS.md` instead.
7. **Docker must be running.**

## Tasks

### Task 1: Template housekeeping and gateway cleanup (published first)

1. **Clearer bad-body messages (template).** `GlobalExceptionHandler` keeps code `MALFORMED_REQUEST`, but the message and `fieldErrors` now say **what** was wrong, without exposing internals:

   | Cause | Message | `fieldErrors` |
   |---|---|---|
   | unknown field | `Unknown field 'foo'` | `[{field: "foo", message: "unknown field"}]` |
   | invalid enum value | `Invalid value 'TEST' for 'level'` | `[{field: "level", message: "must be one of BEGINNER, INTERMEDIATE, ADVANCED"}]` (allowed values only for enums) |
   | invalid JSON syntax (e.g. a trailing comma) | `Request body is not valid JSON` | none; no parser position details |
   | missing body | `Request body is missing` | |

   Never include Java class names, stack traces or parser internals. Test each case.
2. **`@DirtiesContext` trap (template test `support/`).** Closing a Spring test context currently stops the shared Postgres Testcontainer, so later test classes fail. Orestes worked around it in content-service. **Find the real cause and fix it in `support/`**, so the container lives for the whole test JVM whatever happens to contexts (e.g. a singleton started once and never registered as a bean the context can destroy, or `@ServiceConnection` on a static field rather than a destroyable bean). **Prove it** with two test classes, the first using `@DirtiesContext`, the second still connecting. Don't remove Orestes's workaround from his test; it stays harmless. Mention in the report that he can remove it.
3. Apply 1 and 2 to all six services, run `.\mvnw.cmd verify` in all six, and check template parity with the checker.
4. **Gateway cleanup:** remove the two RBAC rules for paths no service serves (`GET /api/v1/courses/*/content` and `PATCH /api/v1/modules/*/order`) from both config files and the matrix CSV. The rules for the real paths (`GET /courses/*/modules`, `PUT /courses/*/modules/order`, `PUT /modules/*/lessons/order`) stay. Run the gateway's `verify`.
5. **`infra/kafka/create-topics.sh`:** if it lists producers and consumers in comments, add content-service as a consumer of `lms.enrolment.events`. Record in ASSUMPTIONS that content-service consumes `lms.enrolment.events`, in addition to HLD §4.7.
6. **Actuator: only `health` and `prometheus` (P3-SEC-001).** Remove `info` from the actuator exposure:
   - in the template (all six services);
   - in the gateway's management port (8090);
   - in config-server;
   - in `config-repo/` if it sets exposure.

   Then:
   - update every test, script (`smoke.ps1` and the rest) and doc that calls `/actuator/info`, and the gateway's public-path and RBAC rules plus matrix CSV that mention it;
   - `/actuator/info` must return 404 everywhere after this;
   - health probes (`/actuator/health/readiness` and `/liveness`) stay.

   Run `verify` again in every project you touched.

**Commit 1** here. Then print a **Phase A handoff** and keep going:
- the commit hash;
- "Albert can push and merge this into `dev` now";
- a short team message: pull `dev`; bad request bodies now say which field is wrong; a Testcontainers fix in `support/` means `@DirtiesContext` no longer breaks later tests (Orestes can drop his workaround whenever); `/actuator/info` is gone (only health and prometheus, per P3-SEC-001); template files changed again, so don't edit them.

### Task 2: CI workflow (P3-CI-001)

- **`.github/workflows/ci.yml`:**
  - **Triggers:** `pull_request` into `dev` or `main`; `push` to `dev` or `main`; `workflow_dispatch`.
  - **`concurrency`:** cancel an older run for the same PR or branch.
  - **`changes` job** (`dorny/paths-filter`): one output per project. `services/<name>/**` → that service; `platform/<name>/**` → that app. If any **template file** changed, all six services. On **push to `dev`/`main` and `workflow_dispatch`, build everything**, ignoring the filter.
  - **`build` job:** a matrix over the changed projects. Steps:
    1. `actions/setup-java` with Temurin 21 and the Maven cache;
    2. `chmod +x mvnw` if needed, then `./mvnw -B verify`;
    3. upload `target/site/jacoco/` as an artifact named after the project;
    4. write the project's **line and branch coverage** to the job summary (parse `jacoco.csv` or `jacoco.xml`).

    `fail-fast: false`, so one red service doesn't hide the others.
  - **`template-parity` job:** runs `pwsh scripts/check-template.ps1`. Fast, always on.
  - **`stack` job** (on push to `dev`/`main`, and on PRs that change anything under `services/`, `platform/`, `infra/`, `config-repo/` or `tests/api/`). After the build jobs pass:
    1. create a CI `.env.dev` from `.env.example` with random passwords;
    2. generate the JWT key the same way `lms.ps1` does;
    3. `docker compose ... up -d --build --wait` (normal mode);
    4. run **`smoke.ps1`, `identity-flow.ps1`, `gateway-security.ps1` and `swagger-check.ps1` with `pwsh`**;
    5. on failure, dump `docker compose logs` (last 200 lines per service) as an artifact;
    6. always `down -v`.

    HA mode isn't run in CI. It takes too long for little extra value; the drill stays a local/demo script.
  - **Required check names:** keep job names stable and readable (`build (identity-service)`, `template-parity`, `stack`), so Albert can require them in branch protection later.
  - **Required checks with path filtering:** a check that doesn't run (e.g. `build (review-service)` on a PR that only touches course-service) stays "pending" forever if it's required. Add one **summary job `ci-ok`** that `needs` all the others, passes when every job that ran succeeded or was skipped, and fails otherwise. **Albert requires only `ci-ok`** (and `security-ok`, below). Test the logic with a skipped job.
  - **Frontend placeholder:** add a commented-out `frontend` job (Node 22, `npm ci`, `npm test`) with a comment saying it's enabled once a frontend exists in `frontend/` (P3-CI-001).
- **PowerShell 7 / Linux compatibility.** Make the six `tests/api/*.ps1` scripts and `scripts/lms.ps1` work on **both** Windows PowerShell 5.1 and PowerShell 7 on Linux:
  - path separators;
  - `docker` argument quoting (5.1 mangles embedded quotes; 7 doesn't);
  - `HttpClient` vs `Invoke-WebRequest` error handling, which differs between versions;
  - no Windows-only cmdlets.

  **Test on PowerShell 7 locally with Docker**, e.g. `docker run --rm --network host -v "${PWD}:/repo" -w /repo mcr.microsoft.com/powershell:latest pwsh ./tests/api/smoke.ps1` against a running stack. (`--network host` doesn't reach the Windows host from Docker Desktop. Use `host.docker.internal` and a base-URL parameter, or attach the container to `lms-net`; pick what works and document it.) Then **retest on 5.1**. Both must pass.
- **Validate the workflow locally** before committing: run `actionlint` through Docker (`docker run --rm -v "${PWD}:/repo" -w /repo rhysd/actionlint:latest`). Zero errors.
- **Actions minutes estimate:** in the report, estimate the minutes for a typical one-service PR and for a push to `dev`, so Albert knows the cost on a free private repo.

**Commit 2** here.

### Task 3: Security scans and hardening (P3-SEC-001)

- **`.github/workflows/security.yml`:** runs on PRs into `dev`/`main`, pushes to `dev`/`main`, weekly (`schedule`) and `workflow_dispatch`. Three jobs:
  1. **`secrets`:** the gitleaks **Docker image**. Scans the PR's commits on PRs and the full history otherwise. `.gitleaks.toml` allowlists only the known fakes: `.env.example` `change-me` values, test-only keys generated at runtime (if any are in fixtures), and the BCrypt hash of `Password123!` in seed files (a public demo password, documented). Each entry has a comment.
  2. **`dependencies`:** Trivy filesystem scan of the repo (Maven `pom.xml` files and lockless deps), `--severity CRITICAL,HIGH --ignore-unfixed --exit-code 1`.
  3. **`images`:** builds the 8 images (matrix) and runs `trivy image` with the same settings. Optionally also uploads SARIF to the Security tab if the repo allows it; if the upload isn't allowed (private repo without GHAS), skip it without failing.
  4. **`security-ok`:** a summary job that `needs` the three above (same pattern as `ci-ok`), for branch protection.
- **Run all three scans locally first,** with a new **`scripts/security-scan.ps1`** (Docker-based, 5.1 and 7 compatible, the same settings as CI), so Albert can run it before the demo. **Fix what you can**:
  - bump dependency versions **through the Boot/Cloud BOM properties** (don't pin random transitive versions unless needed, and say so);
  - update base image tags in **template** Dockerfiles;
  - for the gateway, update its own pom and Dockerfile.

  For findings in **teammate-added dependencies,** report them; don't change their poms. Everything left over goes in `.trivyignore` only if no fix exists, with a reason and the date. **Report the before and after counts.**
- **Security headers at the gateway** (P3-SEC-001 says "security headers in stage"; we add them in every environment, which covers stage). A global response filter adds:
  - `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'` for API responses;
  - **a relaxed CSP for the Swagger UI paths** (it needs its own scripts and styles; allow `'self'` and whatever springdoc needs, nothing external);
  - `Referrer-Policy: no-referrer`;
  - `X-Content-Type-Options: nosniff`;
  - `Permissions-Policy` with sensitive features off.

  Don't add duplicate headers that the services already send. **HSTS** is only for TLS (stage, P3-ENV-002): don't send it over plain HTTP. Note this in D-20. Test API and Swagger responses, and check in the browser-equivalent fetch that Swagger UI still loads.
- **Check that NFR-008 and P3-SEC-001 hold:**
  - actuator exposure is only `health` and `prometheus` in every service, the gateway and config-server;
  - CORS on the gateway is an explicit allowlist (no `*`);
  - prod turns Swagger off.

  Add these as an automated check: a test, or a step in the `stack` job plus `security-scan.ps1`.

### Task 4: Docs and local run

- **`docs/CI.md`**, plain language:
  - what runs when;
  - how to read a failed run (which job, where the JaCoCo artifact and compose logs are);
  - how to rerun;
  - the minutes estimate;
  - **"PR blocked on failure" (P3-CI-001), step by step for Albert:**
    1. GitHub → repo → **Settings → Rules → Rulesets** (or **Branches → Add branch protection rule**);
    2. target `dev` and `main`;
    3. require a pull request with 1 approval;
    4. require status checks **`ci-ok`** and **`security-ok`**;
    5. block force pushes.

    Say clearly that **a private repo on a free personal plan can't enforce this.** Albert needs to make the repo public, or use GitHub Pro / GitHub Education; otherwise it's a team agreement. Also explain how to check the setting works: open a test PR with a failing test and confirm the merge button is blocked.
- **`docs/security/hardening.md`:**
  - what each scan catches;
  - how to run `security-scan.ps1`;
  - the ignore files and their entries;
  - the headers;
  - actuator limited to health and prometheus;
  - what's still open (TLS and HSTS in stage, image signing, SBOM, dependency update automation). Mark these as future work.
- **Root `README.md`:** CI and security badges (workflow status badges work on private repos when logged in), plus one line each for `security-scan.ps1` and `check-template.ps1`.
- **`docs/ASSUMPTIONS.md`:** **add D-20 "CI and security scanning"** covering:
  - path-filtered builds on PRs, full builds on `dev`/`main`;
  - no HA in CI;
  - PowerShell 7 support;
  - Trivy for dependencies and images (instead of OWASP dependency-check; the HLD allows either);
  - gitleaks;
  - critical and high with a fix available = fail;
  - the ignore policy;
  - headers, and HSTS deferred to TLS;
  - actuator limited to health and prometheus (P3-SEC-001);
  - the `ci-ok` / `security-ok` summary checks for branch protection;
  - the frontend CI job waits for a frontend;
  - P3-CI-002 (GHCR push, CD to a self-hosted runner, rollback) and P3-ENV-002 are future work.
- **Final local run:**
  1. `.\scripts\lms.ps1 up`;
  2. all four API scripts on **5.1 and on PowerShell 7 (via Docker)**;
  3. `security-scan.ps1`;
  4. `check-template.ps1`;
  5. `actionlint`;
  6. `down`.

**Commit 3** here.

### Phase B: after Albert pushes

Albert will push and open (or update) the PR into `dev`, then tell you "pushed". Then:
1. `gh run list --branch module/m1-identity`, then `gh run watch <id>` for the CI and security runs.
2. If a job fails: `gh run view <id> --log-failed`. Find the cause, fix it locally, re-run the same step locally if you can, then **commit `fix(ci): <what>`**, and tell Albert to push again. Repeat until both workflows are green.
3. **Don't weaken a gate to get green.** If a failure is teammate code or a finding with no fix, report it and stop that item.
4. Finally, report the run links (`gh run view --web` URL text), job durations and real minutes used.

## Commits

1. `chore(services): clearer malformed-request messages, Testcontainers lifecycle fix, actuator health/prometheus only; gateway rule cleanup` — after Task 1. Includes this milestone file.
2. `ci: GitHub Actions build/test with coverage, template parity and stack smoke; PowerShell 7 support` — after Task 2.
3. `ci(security): gitleaks, Trivy dependency and image scans, gateway security headers, docs` — after Task 4.
4. Phase B only: `fix(ci): ...` commits as needed.

## Acceptance checks

| Check | Expected |
|---|---|
| `.\mvnw.cmd verify`, all 6 services + gateway | passes |
| Bad-body messages | unknown field, bad enum, broken JSON, missing body each give the specified message (test and one live curl through the gateway) |
| `@DirtiesContext` fix | two-class proof passes in identity (and the parity check shows the same `support/` in all six) |
| `check-template.ps1` | passes; a deliberately changed file makes it fail (show it, then revert) |
| `actionlint` | 0 errors |
| API scripts on 5.1 **and** PowerShell 7 | all four pass on both |
| `security-scan.ps1` | report findings before and after fixes; final run passes, or lists only documented ignores and teammate findings |
| Headers | API response has the strict CSP; Swagger UI loads, with the relaxed CSP |
| NFR-008 / P3-SEC-001 check | passes: actuator only health + prometheus everywhere (`/actuator/info` → 404), CORS allowlist, Swagger off in prod |
| `ci-ok` / `security-ok` summary jobs | pass when other jobs are skipped by the path filter; fail when one fails |
| **Phase B:** GitHub CI and security workflows | **green**, with run links, job durations and minutes used |
| `git log --oneline` | commits 1–3 plus any `fix(ci)` |
| `git status` | clean |

## Known gotchas

- **`mvnw` on Linux:** the executable bit must be set in Git (`git update-index --chmod=+x`), or CI fails with "Permission denied". M0 already set it; check the platform apps too.
- **Testcontainers on GitHub runners** works out of the box (Docker is there). Don't set `TESTCONTAINERS_RYUK_DISABLED` unless a run shows you need it.
- **Line endings:** `.gitattributes` forces LF for `*.sh`, `mvnw` and YAML. `.ps1` files may be CRLF in the working tree; `pwsh` on Linux handles that.
- **`docker compose --wait` on the runner:** the first build pulls Maven dependencies for 8 images. Allow a generous timeout (about 20 min for the job), and cache the Maven repository for the image builds if it's simple (BuildKit cache mounts or `actions/cache`).
- **Trivy's first run** downloads its vulnerability database (about 1 minute). Cache it in CI if it's simple.
- **Gitleaks false positives:** seed files with BCrypt hashes and the `kid`/JWK test fixtures can trigger rules. Allowlist by path plus rule, not globally.
- **Swagger UI with CSP:** springdoc's UI uses inline styles and scripts. Test the actual page load (fetch `swagger-ui.html` and the JS and CSS it references, and check the CSP on each). Prefer hash or `'self'`-based rules over `'unsafe-inline'`. If `'unsafe-inline'` is unavoidable for the Swagger paths only, say so in D-20.
- **PowerShell 7 vs 5.1:** `Invoke-WebRequest` in 7 has `-SkipHttpErrorCheck`; 5.1 doesn't. Use one code path that works on both (`HttpClient`).

## Final report

Keep it short, in this order:

1. **Check results:** every acceptance check, with real results; "not run" with the reason where applicable.
2. **What you built** in a few bullets, plus **decisions not covered by this file**.
3. **Scan results:** counts before and after; what you fixed and how; the ignore list with reasons; **teammate findings** as a table (owner, file, dependency, CVE, fixed version).
4. **CI minutes estimate** (and, after Phase B, the real numbers).
5. **Commits made:** `git log --oneline`.
6. **PR description** for `module/m1-identity` → `dev`, filled in using `.github/pull_request_template.md`. Close P3-CI-001 and P3-SEC-001 with their issue numbers (`gh issue list`).
7. **Merge commit message:** title and description.
8. **Discord message** (written as if already merged):
   - pull `dev`;
   - CI now runs on every PR: what a red check means and where to look;
   - keep PRs small, so only your service builds;
   - bad-body messages now name the field;
   - `/actuator/info` is gone;
   - how branch protection works once Albert turns it on (PRs can't merge until `ci-ok` and `security-ok` are green);
   - `security-scan.ps1`;
   - any teammate scan findings, by name (Tushar, Orestes, Dennis, Vera, Mike).
9. **Explain it simply,** for the presentation:
   - what CI checks on every PR and why;
   - path filtering;
   - what each scan catches;
   - why "high with a fix" is the fail line;
   - CSP;

   plus **likely instructor questions** with short answers:
   - why no CD yet;
   - how do you stop a secret being committed;
   - what if a dependency has a CVE with no fix;
   - how long does CI take;
   - why both 5.1 and 7.
