# CD: images, deployments, rollback and releases

P3-CI-002 (NFR-015, NFR-008, NFR-019; HLD §6). The decisions and why: [ASSUMPTIONS D-23](ASSUMPTIONS.md#d-23-delivery).
The environments themselves (what dev, stage and prod-like are): [`ENVIRONMENTS.md`](ENVIRONMENTS.md). CI and the
security scans that run before any of this: [`CI.md`](CI.md).
What to do when a deploy is red, the runner, releases and rollback by hand, step by step:
[runbook/platform.md](runbook/platform.md#cd-and-the-runner) (all runbooks: [runbook/README.md](runbook/README.md)).

**In one sentence:** every merge into `dev` is built **once** into nine images tagged with the commit's SHA, those
exact images are deployed to dev, and a release promotes **the same images** (same digests) to stage and, after
Albert approves, to prod-like; a deploy that fails its smoke test is rolled back to the previous SHA.

| Workflow | File | Runs on | What it does |
|---|---|---|---|
| **Images** | [`images.yml`](../.github/workflows/images.yml) | push to `dev`; a `v*` tag; by hand on `dev` | dev: builds the nine images and pushes them to GHCR as `:<sha>` and `:dev`. Tag: adds `:<version>` to the **same digests**, builds nothing |
| **Release** | [`release.yml`](../.github/workflows/release.yml) | a `v*` tag | the GitHub Release: notes from the conventional commits, the image list, the compose files and `.env.example` attached |
| **CD** | [`cd.yml`](../.github/workflows/cd.yml) | Images succeeded on `dev`; Release succeeded; by hand | `deploy-dev`, `deploy-stage`, `deploy-prod-like` (approval) on the self-hosted runner `lms-local`, each with smoke test and rollback |

None of them runs on a pull request. Only `GITHUB_TOKEN` is used; there are no repository secrets.

## The pipeline

```mermaid
flowchart LR
    PR["PR into dev"] --> CHECKS["CI + Security<br/>(ci-ok, security-ok)"]
    CHECKS -->|merge| PUSH["push to dev"]
    PUSH --> IMAGES["Images: build the 9 images once<br/>ghcr.io/addasher/lms-&lt;name&gt;:&lt;sha&gt;"]
    IMAGES -->|workflow_run, success| DEV["deploy-dev<br/>pull by SHA, up --wait, smoke"]
    TAG["git tag v1.0.0 (Albert)"] --> PROMOTE["Images: promote<br/>:v1.0.0 = same digest, no build"]
    TAG --> RELEASE["Release: notes + files"]
    RELEASE -->|workflow_run, success| STAGE["deploy-stage<br/>pull by SHA, up --wait, smoke over HTTPS"]
    STAGE --> APPROVAL{"Environment prod-like:<br/>Albert approves"}
    APPROVAL --> PROD["deploy-prod-like<br/>refuses other digests than stage's"]
    DEV -. smoke fails .-> RB["rollback to the previous SHA<br/>(deploy-state.json), smoke again, job red"]
    STAGE -. smoke fails .-> RB
    PROD -. smoke fails .-> RB
```

Every deploy job runs [`scripts/deploy.ps1`](../scripts/deploy.ps1) on the runner:

1. `docker pull` the nine images `ghcr.io/addasher/lms-<name>:<sha>` and record their digests (prod-like: stop here
   if a digest differs from what stage just ran);
2. stop another environment if one runs (the three share the host's ports: **a deploy replaces whatever runs on
   Albert's PC**), then `lms.ps1 up -Env <env> -Tag <sha>`: `docker compose pull`, then `up -d --wait --no-build`.
   Nothing is built on the runner. Flyway migrates each database when its service starts; the demo seed applies by
   profile (dev and stage), and prod-like's bootstrap admin is created if there is no admin;
3. `tests/api/smoke.ps1` (stage and prod-like: `-BaseUrl https://localhost:8443 -SkipCertificateCheck`);
4. success: `deploy-state.json` gets this deployment as the environment's `current` (SHA, the nine digests, time, the
   run's URL) and the one before as `previous`; the job summary shows the SHA and the digests;
5. failure: [rollback](#rollback), then the job fails.

## Images and GHCR

- **Names:** `ghcr.io/addasher/lms-<name>` for `config-server`, `api-gateway`, `identity-service`, `course-service`,
  `content-service`, `enrolment-assessment-service`, `review-service`, `notification-reporting-service`, `web`.
  GHCR needs lower case (`addasher`, not `AddAsher`).
- **Tags:** the **full git SHA** of the commit on `dev` (what deploys use: it never moves), `dev` (the latest build;
  moves), and a version such as `v1.0.0` (added by the tag run; never a new build).
- **Built once:** Docker Buildx with the GitHub Actions cache, one cache per image, so a change to one service rebuilds
  only that image's changed layers. No provenance or SBOM attachments: each tag points at one plain image manifest,
  whose digest is what `docker pull` reports. A build that fails is tried once more after a minute (Maven Central
  sometimes answers with HTTP 429, D-20).
- **The web image is the same everywhere:** the API URL is runtime config (`LMS_API_BASE_URL`, D-22). Stage and
  prod-like set `https://localhost:8443` at container start; nothing environment-specific is built in.
- **Compose** (`infra/compose/compose.yml`): each app service has
  `image: ${LMS_REGISTRY:-lms/}<name>:${LMS_IMAGE_TAG:-dev}` and keeps its `build:`.
  - Nothing set (dev as always): `lms/<name>:dev`, built from the source by `lms.ps1 up`.
  - `LMS_REGISTRY=ghcr.io/addasher/lms-`, `LMS_IMAGE_TAG=<sha>`: `ghcr.io/addasher/lms-<name>:<sha>`, pulled, never
    built. `lms.ps1 up -Tag <sha>` sets both (`-Registry` for another prefix); `make up ENV=stage TAG=<sha>` too.
    The other `lms.ps1` / `make` commands read the running images from the containers and keep them (`rebuild`
    refuses: it would build from the source).
  - The prefix ends with `lms-` (not `/`), so the milestone's `${LMS_REGISTRY:-lms}/<name>` form could not be used:
    it would give `ghcr.io/addasher/lms-/<name>`, an invalid name.

### Make the packages public (Albert, once, after the first Images run)

GHCR creates a package **private**, even for a public repository. Recommended: make the nine packages **public**, so
the runner pulls without logging in and no token is stored on the PC. The images contain no secret (passwords and
keys are mounted at run time; the web image's build runs the bundle check), and the source is public anyway.

1. github.com → your profile picture → **Your profile** → **Packages** (or the repository's **Packages** box).
2. For each `lms-*` package: open it → **Package settings** (right side, bottom) → **Danger Zone** →
   **Change visibility** → **Public** → type the package name → confirm.
3. On the same page, under **Manage Actions access**, check that `project3-team3-lms-microservices` is listed with
   **Write** (images.yml's `org.opencontainers.image.source` label links each package to the repository; if one is
   missing, **Add Repository**).
4. Check: `docker logout ghcr.io; docker pull ghcr.io/addasher/lms-web:dev` works.

The alternative is a private package and `docker login ghcr.io` on the runner with a classic personal access token
(scope `read:packages` only). That works too, but it leaves a long-lived token in the Windows credential store of
the PC, and it has to be renewed: not worth it for public code.

## The self-hosted runner (Albert)

The deploy jobs need Docker on the machine the stack runs on, so they run on a **self-hosted runner** on Albert's
PC, labelled `lms-local`. GitHub's own runners still do everything else (CI, scans, image builds, the plan step).

### Setup

1. github.com → the repository → **Settings** → **Actions** → **Runners** → **New self-hosted runner** →
   **Windows**, architecture **x64**. Keep the page open: it shows the commands with a registration token (valid
   for one hour).
2. In PowerShell (a normal window, **not** "Run as administrator"):
   ```powershell
   mkdir C:\actions-runner; cd C:\actions-runner
   ```
   then the page's **Download** commands (`Invoke-WebRequest ...` and the `Expand-Archive` line). The page also
   shows a SHA-256 check; run it.
3. Configure it with the page's `config.cmd` line, and answer:
   - runner group: Enter (Default);
   - name: Enter (the PC's name) or `albert-pc`;
   - **additional labels: `lms-local`**;
   - work folder: Enter (`_work`);
   - "run as service?": **N** for the demo (see 4).
4. Start it:
   - **For the demo:** `.\run.cmd` in that window. It runs while the window is open; **Ctrl+C stops it**. This is
     the recommended way: the runner only exists while you are watching.
   - As a Windows service instead: answer **Y** in step 3 and give your own Windows account (not `NT AUTHORITY\
     NETWORK SERVICE`: it can't reach Docker Desktop). Stop it with `Stop-Service "actions.runner.*"` when not needed.
5. **Docker Desktop must be running** before a deploy. The runner's account must be able to use Docker (it is, if it
   is your account: Docker Desktop adds you to the `docker-users` group).
6. **PowerShell:** the deploy steps run in **Windows PowerShell 5.1** (`powershell.exe`, part of Windows), started
   with `-NoProfile -ExecutionPolicy Bypass -File`, so the execution policy and your profile don't matter.
   PowerShell 7 is not needed (if you want it anyway: `winget install Microsoft.PowerShell`). Git must be installed
   (it is: `actions/checkout` uses it).
7. **Check it's online:** Settings → Actions → Runners shows it with a green dot, **Idle**, and the labels
   `self-hosted`, `Windows`, `X64`, `lms-local`. The console window says `Listening for Jobs`.

### Passwords, keys and data on the runner

The runner's checkout (`C:\actions-runner\_work\...`) is wiped and checked out again for every job, so it can't hold
the git-ignored env files and secrets. `deploy.ps1` uses **`%USERPROFILE%\lms-deploy\`** instead (environment
variable `LMS_CONFIG_DIR` to change it): `.env.dev`, `.env.stage`, `.env.prod-like`, `secrets\` and
`deploy-state.json`. Created on first use like on a developer machine (dev: random passwords instead of `change-me`;
prod-like: the bootstrap admin's password is **not printed** in the job's log, which is public: read it from
`%USERPROFILE%\lms-deploy\secrets\prod-like\bootstrap_admin_password`).

**Important, once:** the deploys use the same Docker volumes as your own `lms.ps1 up` (project `lms`), and a
database keeps the passwords it was created with. So before the first deploy either

- copy your own files there, so CD and your working copy use the same passwords:
  ```powershell
  mkdir $env:USERPROFILE\lms-deploy
  Copy-Item .env.dev, .env.stage, .env.prod-like $env:USERPROFILE\lms-deploy\   # from the repo root
  Copy-Item secrets $env:USERPROFILE\lms-deploy\ -Recurse
  ```
- or start from empty databases: `.\scripts\lms.ps1 reset` (once per environment you deploy to).

### Safety: a self-hosted runner on a public repository

Anyone can open a pull request on a public repository, and a workflow job on a self-hosted runner runs on Albert's
PC. GitHub's own advice is to avoid self-hosted runners on public repositories; this project needs one (the stack
runs on that PC), so:

- **`cd.yml` never runs on `pull_request` or `pull_request_target`.** It runs only after Images or Release succeeded
  for a push to `dev` or a `v*` tag (`workflow_run`: always this file from `dev`, never a PR's copy), or by hand
  (needs write access). The `plan` job, on GitHub's runner, decides what to deploy; every self-hosted job checks
  again that the repository is `AddAsher/project3-team3-lms-microservices` and the ref is `dev`, `main` or `v*`;
  the SHA must be 40 hex characters and is the only commit checked out.
- That protects against **this** file being misused, not against a pull request that **adds** a workflow with
  `runs-on: [self-hosted, lms-local]`: on a pull request GitHub runs the PR's own workflow files. The real guards are
  these settings (Albert, once):
  1. **Settings → Actions → General → "Approval for running fork pull request workflows from contributors"** →
     **Require approval for all external contributors**. A fork PR then runs nothing until you click "Approve and
     run" — read its `.github/workflows/` changes first.
  2. **Settings → Actions → Runners:** the runner is registered on **this repository only** (never on an account or
     organization level shared with other repositories).
  3. The runner runs as **your normal user, not an administrator** (step 2 above), and never as `SYSTEM`.
  4. **Stop it when you don't need it** (Ctrl+C in the `run.cmd` window): a stopped runner runs nothing, and queued
     jobs wait (and time out after 24 hours).
  5. Team members with write access push branches to this repository, and their PRs run without approval: a
     workflow change in a teammate's PR gets a review before it is merged or run on the runner.
- **The logs are public:** `deploy.ps1` and `lms.ps1` never print a password or key (the bootstrap admin's password
  goes to the file only when `GITHUB_ACTIONS` is set).

### GitHub Environments and approval (Albert, once)

The deploy jobs use three GitHub Environments (created by the first run that uses them, or by hand in
**Settings → Environments → New environment**). Free on public repositories.

| Environment | Protection |
|---|---|
| `dev` | none: every merge deploys |
| `stage` | **Required reviewers: Albert** (the backlog item asks for "stage on release with approval"); deployment branches and tags: **Selected**: `dev`, `main`, `v*` |
| `prod-like` | **Required reviewers: Albert** (HLD §6.1, manual approval); **Prevent self-review** off (Albert is the only reviewer); deployment branches and tags: **Selected**: `dev`, `main`, `v*` |

`workflow_run` jobs run on the default branch, so the branch rules must include `dev`. A waiting job shows **Review
deployments** on the run's page; approve it there (or reject: the job is skipped). With required reviewers on
`stage` too, a release asks twice (stage, then prod-like); without them stage deploys as soon as the release exists,
and only prod-like waits.

## Deploying

| What | How |
|---|---|
| dev | merge a PR into `dev`. Images builds; when it succeeds, `deploy-dev` runs |
| stage and prod-like | `git tag v1.0.0 <sha>` and `git push origin v1.0.0` (**Albert**). Release creates the release; `deploy-stage` waits for approval (if set), deploys; `deploy-prod-like` waits for approval, deploys |
| a given SHA, from GitHub | Actions → **CD** → **Run workflow** → branch `dev`, environment, `sha` (empty = the branch's last commit), `simulate_failure` off |
| a given SHA, on the PC without GitHub | `.\scripts\deploy.ps1 -Env stage -Sha <full sha>` (same steps, same state file), or just `.\scripts\lms.ps1 up -Env stage -Tag <full sha>` (no smoke test, no state) |
| back to building from the source | `.\scripts\lms.ps1 down`, then `.\scripts\lms.ps1 up` |

**Tag a commit that Images built**: a commit on `dev` (the one dev runs: its SHA is in the last `deploy-dev`
summary). Tagging the merge commit `dev` → `main` also works when it has the same files as its `dev` parent: then the
parent's images are used ([`scripts/image-source.sh`](../scripts/image-source.sh)). A commit whose files differ from
every built commit is refused: it was never built, so it has no images to promote.

What the job summaries show: `plan` (what is deployed where), each deploy job (the SHA, the nine digests, the smoke
result, the rollback if any). `deploy-state.json` on the PC:

```json
{
  "environments": {
    "stage": {
      "current":  { "env": "stage", "sha": "a0554b91...", "registry": "ghcr.io/addasher/lms-",
                    "digests": { "config-server": "sha256:...", "...": "..." },
                    "deployedAt": "2026-12-20T10:15:02Z", "outcome": "deployed", "run": "https://github.com/..." },
      "previous": { "...": "the deployment before" },
      "lastFailure": null
    }
  }
}
```

## Rollback

When the smoke test fails (or a container never becomes healthy), `deploy.ps1`:

1. records the failed deployment as `lastFailure`;
2. redeploys the environment's `current` entry, the last version that passed (if the failed SHA *is* `current`, a
   redeploy of the same commit: `previous`), with `lms.ps1 up -Tag <previous sha> -Rollback`;
3. checks that compose.rollback.yml is in effect and runs the smoke test again;
4. **fails the job** whichever way it went, and reports both in the summary: "Rolled back ... still fails" or
   "Rollback failed too". With nothing recorded before (the first deploy of an environment), there is nothing to go
   back to: the job fails and says so.

**Flyway and older images.** Migrations only go forward: after a rollback an older image runs on a database that a
newer one migrated. Flyway refuses to start when the database has a migration the image doesn't know, e.g. an image
from before a service's `R__` seed file ("Detected applied migration not resolved locally"; found in content-service's
runbook drill). The rollback, and only the rollback, adds [`compose.rollback.yml`](../infra/compose/compose.rollback.yml):
`SPRING_FLYWAY_IGNOREMIGRATIONPATTERNS: "*:missing,*:future"` for the six services. Flyway needs the type before the
colon (`*` = versioned and repeatable); the milestone's `":missing,:future"` is rejected by Flyway. The next normal
deploy starts without it. A rollback can't undo a migration that changed or dropped data the old version needs: such
a change has to be written backwards-compatible (expand, then contract in a later release).

The rollback uses the compose files of the commit being deployed (the job's checkout), with the older images.

**Prove it:** Actions → CD → Run workflow → environment `dev`, **simulate_failure** ticked. The new deploy passes its
real smoke test, then the step fails on purpose; the summary shows the rollback, compose.rollback.yml in effect, the
second smoke test passing, and the job is red.

**By hand**, without GitHub: `.\scripts\lms.ps1 up -Env <env> -Tag <previous sha> -Rollback` (the SHA is
`current.sha` in `%USERPROFILE%\lms-deploy\deploy-state.json`).

## NFR-015: the same digest in every environment

| Where | What it shows |
|---|---|
| Images run on `dev`, each `build (<name>)` summary | the digest pushed for `:<sha>` and `:dev` |
| Images run on the tag, `promote` summary | `:<version>` = the same digest, checked by the step (it fails otherwise). It copies the manifest with `imagetools create --prefer-index=false`: without the flag, imagetools wraps a plain manifest in a new index with a **new** digest (tried locally) |
| CD `deploy-dev`, `deploy-stage`, `deploy-prod-like` summaries | the digests each environment pulled for the same SHA |
| `deploy-prod-like` | refuses to start if a digest differs from what `deploy-stage` ran |
| `deploy-state.json` | `current.digests` per environment |

Check by hand:

```powershell
docker buildx imagetools inspect ghcr.io/addasher/lms-identity-service:<sha>     # Digest: sha256:...
docker buildx imagetools inspect ghcr.io/addasher/lms-identity-service:v1.0.0    # the same Digest
docker inspect --format '{{.Image}} {{.Config.Image}}' lms-identity-service-1    # what runs
```

## Tested before the merge

GHCR and the runner exist only after the merge, so `deploy.ps1`, `lms.ps1 -Tag`, the rollback and the scripts were
first run on Albert's PC against a throwaway local registry (`registry:2` on `localhost:5000`, `-Registry
localhost:5000/lms-`) holding the stack's images under made-up SHAs, Windows PowerShell 5.1, 2026-12-19:

| Test | Result |
|---|---|
| Deploy **stage** by SHA (dev was running) | dev stopped, images pulled (10 s), healthy (39 s), smoke test over HTTPS passed, `deploy-state.json` and the digests written; 1 min 47 s |
| Pre-seed content-service image (built from the commit before `R__seed_content.sql`) on the seeded stage database, **without** compose.rollback.yml | restart loop: "Detected applied migration not resolved locally: seed content" (the runbook's failure, reproduced) |
| Same, with the milestone's `":missing,:future"` | restart loop: Flyway "Invalid migration type ''" |
| **simulate_failure**: deploy SHA B to stage, with stage's last good SHA being the set with that pre-seed image | B healthy, smoke passed, failed on purpose; rollback with compose.rollback.yml: the pre-seed content-service **healthy**, Flyway patterns present in all six services, smoke passed; exit code 1; 2 min 22 s |
| **prod-like** with stage's digests when one image differs | stopped before starting anything (named the image and both digests); stage kept running; exit code 1 |
| **prod-like** with stage's digests, all equal | stage stopped, HA prod-like healthy, smoke passed; 1 min 32 s |
| Deploy **dev** by SHA (prod-like was running) | prod-like stopped, dev healthy, smoke passed; 51 s |
| `lms.ps1 ps` / `rebuild web` on a stack running registry images under compose.rollback.yml | `ps` keeps the images and the rollback file; `rebuild` refuses |
| `scripts/image-source.sh` | a built commit: itself; the merge commit whose second parent was built and has the same tree: that parent; a commit with other files: refused |
| `imagetools create` | `--prefer-index=false` kept the digest (index and plain manifest); without it a plain manifest got a new digest |
| A fresh runner `.env.dev` | random 32-hex passwords, no `change-me` |
| `lms.ps1 down`, then `up`, **in the same PowerShell window**, after a registry deploy | first try: `up` still pulled the registry images, because `lms.ps1` had left `LMS_REGISTRY` in the window. Fixed: the variables are set only around each `docker compose` call and put back (same for `deploy.ps1`'s `LMS_CONFIG_DIR`). Again: nothing left in the window, `up` builds `lms/<name>:dev`, the four API scripts pass |
| `docker compose config` of dev, dev HA, stage and prod-like, new files vs. the previous commit's, without the new variables | identical |

The workflows themselves (GHCR push, `workflow_run`, approvals) can only run after the merge: Phase B below.

## Phase B checklist (after the merge)

1. The merge into `dev` runs **Images**: nine green `build (<name>)` jobs, each with its digest in the summary.
2. Make the nine packages **public** (above). Set up the **runner** and the **Environments** (above), copy the env
   files and `secrets\` to `%USERPROFILE%\lms-deploy`, start `run.cmd`.
3. Images → **Re-run all jobs** (or wait for the next merge): **CD** `deploy-dev` runs on the runner and is green.
   (If CD already ran and waited for a runner, it picks the job up when the runner starts.)
4. Actions → CD → Run workflow → `dev`, **simulate_failure** ticked: `deploy-dev` is **red**, its summary shows the
   rollback and the second smoke test passing.
5. Optional: `git tag v0.9.0 <the sha dev runs>`; `git push origin v0.9.0`. Images `promote` and Release run;
   `deploy-stage` (approve), then `deploy-prod-like` (approve). The digests in the promote, deploy-stage and
   deploy-prod-like summaries are the same as in the `dev` build.

## Limits

- **One host.** dev, stage and prod-like are on Albert's PC and only one runs at a time; deploying one replaces the
  others. A real setup would have a machine (or cluster) per environment and deploy all three independently.
- **The PC must be on**, with Docker Desktop and the runner running; otherwise a deploy waits in the queue (24 hours
  at most, then it is cancelled).
- The images of every commit on `dev` stay in GHCR (no clean-up policy yet). Free for public packages.
- Rollback goes back one version (the last that passed), not to an arbitrary one: for that, deploy a SHA by hand.
