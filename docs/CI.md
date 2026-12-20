# CI: what runs on GitHub and how to read it

Two GitHub Actions workflows check every pull request into `dev` or `main` and every push to them
(P3-CI-001, P3-SEC-001). Decisions: [`ASSUMPTIONS.md`](ASSUMPTIONS.md) D-20. The scans themselves:
[`security/hardening.md`](security/hardening.md).

| Workflow | File | Runs on | The one check that matters |
|---|---|---|---|
| **CI** | [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) | PR into dev/main, push to dev/main, by hand | `ci-ok` |
| **Security** | [`.github/workflows/security.yml`](../.github/workflows/security.yml) | PR into dev/main, push to dev/main, Mondays 05:17 UTC, by hand | `security-ok` |

No repository secrets are used. The stack job makes its own throwaway `.env.dev` (random passwords) and JWT key
on the runner, and both are gone when the job ends.

After a merge, three more workflows build the images once, deploy them and make releases (`images.yml`, `cd.yml`,
`release.yml`; P3-CI-002). They never run on pull requests and are not required checks: [`CD.md`](CD.md).

## What runs when

### CI (`ci.yml`)

| Job | What it does | On a PR | On a push to dev/main |
|---|---|---|---|
| `changes` | Works out which projects changed (`dorny/paths-filter`) | always | always (decides "everything") |
| `build (<project>)` | `mvnw verify`: compile, every test, the 95% line and branch JaCoCo gate. Coverage table in the job summary, report as an artifact | only the projects whose folder changed; all six services if a template file changed; all eight if `ci.yml` changed | all eight |
| `template-parity` | `scripts/check-template.ps1`: the template files are identical in the six services | always | always |
| `frontend` | The React app ([`FRONTEND.md`](FRONTEND.md)): Node 22, `npm ci`, ESLint, `check:api` (generated types match `contracts/openapi`), Jest with the 95/90/95/95 coverage gate (table in the job summary, report as an artifact), build, bundle check, Cypress on the mocks. Every step runs after `npm ci`, so one run shows every problem | when `frontend/`, `contracts/openapi/` or `ci.yml` changed | always |
| `stack` | builds the nine images (the eight JVMs and the web app; up to 3 tries: Maven Central sometimes answers the parallel downloads with 429), `lms.ps1 up` (whole dev stack in Docker), checks the web container on 5173, then `smoke.ps1`, `identity-flow.ps1`, `gateway-security.ps1`, `swagger-check.ps1` on PowerShell 7 | when services, platform, infra, config-repo, tests/api, `lms.ps1`, `.env.example` or the web image (`frontend/Dockerfile`, `.dockerignore`, `nginx/`) changed, and the builds passed | always |
| `ci-ok` | Passes when every job above passed or was skipped | always | always |

A docs-only PR runs `changes`, `template-parity` and `ci-ok` and is green in about two minutes.

A frontend-only PR runs `changes`, `template-parity`, `frontend` (about 3 minutes) and `ci-ok`. A PR that changes a
contract in `contracts/openapi/` also runs `frontend`: its `check:api` step fails until `npm run gen:api` was run
in `frontend/` and the regenerated types are committed with the contract.

### Security (`security.yml`)

| Job | What it does | On a PR | Push to dev/main, weekly, by hand |
|---|---|---|---|
| `changes` | Which images and whether dependencies need scanning | always | always |
| `secrets` | gitleaks over the git history | the PR's commits only | the whole history |
| `hardening` | `scripts/check-hardening.ps1`: actuator health/prometheus only, CORS allowlist, no Swagger in prod | always | always |
| `dependencies` | Trivy scan of every `pom.xml` and `frontend/package-lock.json` (without dev dependencies) | when a pom, package file or the scan settings changed | always |
| `image (<name>)` | Builds the image and scans it with Trivy (OS packages and jars; `web`: Alpine packages) | the images whose project changed (`web`: `frontend/`; all if the scan settings changed) | all nine |
| `security-ok` | Passes when every job above passed or was skipped | always | always |

Trivy fails on **CRITICAL or HIGH findings that have a fixed version**. The weekly run catches new CVEs in code
nobody touched: if it goes red, the fix is a dependency or base image bump, see
[`security/hardening.md`](security/hardening.md).

A newer push to the same PR or branch cancels the run that is still going (`concurrency`).

## How to read a failed run

1. Open the PR's **Checks** tab (or **Actions** → the run). `ci-ok` or `security-ok` is red; the job that
   actually failed is listed above it with a red cross. The summary job's log also prints every job's result.
2. Open the failed job and the failed step. What each one means:

| Failed job / step | Usually means | Where to look |
|---|---|---|
| `build (x)` → `mvn verify` | A test failed, or coverage is under 95% | The step log: search for `FAIL` or `Tests run:` for failures, `Rule violated` for coverage. The job summary has the coverage table; the artifact **`jacoco-<project>`** (run page → Artifacts) has the full HTML report: open `index.html` and look for red lines. |
| `template-parity` | A template file differs from identity-service's | The log prints the file and the differing lines. Don't edit template files; ask M1. |
| `stack` → `Start the stack` | A container did not become healthy | The artifact **`compose-logs`** has `ps.txt` and the last 200 lines of every container. Look at the one that is not healthy. |
| `stack` → one of the scripts | An API check failed | The step log has one `PASS`/`FAIL` line per check, the FAIL line says what came back. `compose-logs` has the containers' logs. |
| `secrets` | gitleaks found something that looks like a secret | The log names the file, line, commit and rule (the value is redacted). See "A secret was found" in [`security/hardening.md`](security/hardening.md). |
| `dependencies` / `image (x)` | A dependency or OS package has a CRITICAL or HIGH CVE with a fix | The log prints a table: CVE, package, installed version, fixed version, and where. The artifact **`trivy-dependencies`** / **`trivy-image-<name>`** has the JSON (and SARIF) report. |
| `hardening` | A config file exposes another actuator endpoint, allows every CORS origin or turns Swagger on in prod | The log names the file and line. |

3. Reproduce it on your machine with the same command:
   - a build: `cd services\<service>; .\mvnw.cmd verify`
   - the parity check: `.\scripts\check-template.ps1`
   - the stack: `.\scripts\lms.ps1 up`, then the script that failed
   - the scans: `.\scripts\security-scan.ps1` (or `-Scan images -Image course-service`, ...)
   - on PowerShell 7 like CI: `.\tests\api\run-in-pwsh7.ps1 smoke` (Docker, no install)

## How to rerun

- **Fix and push:** a new push to the PR branch starts both workflows again (and cancels the old run).
- **Rerun without a change** (a flaky network, a Maven Central hiccup): the run page → **Re-run jobs** →
  **Re-run failed jobs**. Needs write access to the repository.
- **Run by hand on any branch:** Actions → CI (or Security) → **Run workflow**, pick the branch. A manual run
  builds and scans everything.

## How many minutes it costs

GitHub bills each job in whole minutes, rounded up, on Linux runners. A **public** repository uses no minutes at
all; a private repository on a free plan has **2,000 minutes a month**. These are estimates; the real numbers
from the first runs are in the M5 report.

| Event | CI | Security | Total |
|---|---|---|---|
| Docs-only PR | changes 1 + parity 1 + ci-ok 1 = **3** | changes 1 + secrets 1 + hardening 1 + ok 1 = **4** | **~7 min** |
| Typical one-service PR (code, no pom change) | changes 1 + one build ~5 + parity 1 + stack ~12 + ci-ok 1 = **~20** | changes 1 + secrets 1 + hardening 1 + one image ~5 + ok 1 = **~9** | **~29 min** |
| Same PR with a pom change | ~20 | ~9 + dependencies ~4 = **~13** | **~33 min** |
| Push to dev (a merge) | changes 1 + eight builds ~35 + parity 1 + stack ~12 + ci-ok 1 = **~50** | changes 1 + secrets 1 + hardening 1 + dependencies ~4 + eight images ~40 + ok 1 = **~48** | **~98 min** |
| Weekly security run | | **~48** | **~48 min** |

So a month with 20 one-service PRs (two pushes each), 15 merges into dev and four weekly runs is about
20 × 2 × 29 + 15 × 98 + 4 × 48 ≈ 3,000 minutes: more than a private free plan allows. Ways to stay under:
make the repository public (free), keep PRs small and push less often (each push reruns), or batch merges into dev.

## Branch protection (Albert)

Without branch protection CI only reports: a red PR can still be merged. To make the checks required:

1. Repository **Settings** → **Rules** → **Rulesets** → **New ruleset** → **New branch ruleset**
   (or the older **Settings** → **Branches** → **Add branch protection rule**, once per branch).
2. Name: `dev and main`. Enforcement status: **Active**.
3. **Target branches** → Add target → Include by pattern: `dev`, and again: `main`.
4. Tick **Require a pull request before merging**, required approvals: **1**.
5. Tick **Require status checks to pass** → **Add checks**: `ci-ok` and `security-ok` (they appear in the list
   after the workflows have run once on any branch). Leave "Require branches to be up to date" off: it forces a
   rebuild for every merge.
6. Tick **Block force pushes** (in the classic rule: leave "Allow force pushes" off). Keep **Restrict deletions**.
7. Save.

Only `ci-ok` and `security-ok` are required, not the individual jobs: a job skipped by the path filter would
otherwise stay "Expected — waiting" forever and block the merge.

**Plan limits:** on a **private** repository owned by a personal account on the **free** plan, GitHub shows rules
and branch protection but does not enforce them. Either make the repository **public**, or the owner gets
**GitHub Pro** (free with the GitHub Student Developer Pack / Education). Otherwise branch protection is a team
agreement: nobody merges a PR whose `ci-ok` or `security-ok` is red.

**Check that it works:** open a test PR into `dev` with one failing test (for example `assertThat(1).isEqualTo(2)`
in any test class). When `ci-ok` turns red, the merge button must be greyed out with "Required statuses must
pass before merging". Close the PR without merging and delete the branch.
