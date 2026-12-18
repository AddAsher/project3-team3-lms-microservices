# Milestone ME8: Frontend Foundation from the P2 App (P3 LMS, Team 3)

> **For Claude Code.** Read this whole file before changing anything. Also read:
> - `docs/ASSUMPTIONS.md` (especially D-14, D-16, D-17, D-20) and `docs/security/identity.md`
> - `services/identity-service/README.md` (endpoints and error codes) and `docs/SEED_USERS.md`
> - `contracts/openapi/*.yaml`
> - `.github/workflows/ci.yml` (the commented-out frontend job) and `infra/compose/compose.yml`
> - HLD sections 3.2, 3.6, 4.1 (frontend), 4.8 and 4.9
>
> Then read the **P2 frontend** (below). Do the tasks in order, run the checks after each one, and stop and report if a check fails and you can't fix it without breaking a rule below.
>
> Naming: **ME0, ME1, …** are Albert's milestones. **M1–M6** are the modules and teammates: M1 Albert (identity/platform/integration lead), M2 Tushar (course), M3 Orestes (content), M4 Dennis (enrolment-assessment), M5 Vera (review), M6 Mike (notification/observability).

## Goal

The team decided to **reuse the P2 React frontend** for P3. This milestone:
1. brings it into the repo;
2. adapts its **shared layer** to P3 (gateway URL, tokens with refresh, UUIDs, roles array, P3 error codes);
3. wires **Albert's identity pages** to the real API;
4. keeps every other module's pages working on **mock data**, with a switch per module;
5. generates **API types from `contracts/openapi/`** (HLD §4.1);
6. writes a **guide for each teammate** to wire their own pages;
7. adds a **`web` container** to the stack and **turns on CI's frontend job**.

Like the ME0 service template, the shared layer is what everyone else builds on, so it's published early (Phase A).

## Where the P2 frontend is (read only)

- **`..\P2-T3-LMS\frontend`**, a separate repo next to this one. Albert has `main` checked out with the final P2 code; report `git -C ..\P2-T3-LMS log -1 --oneline`.
- **Stack:** React + Vite + TypeScript, Tailwind v4, Jest + React Testing Library (coverage gate **95/90/95/95** for statements/branches/functions/lines), Cypress (mock e2e plus an API e2e).
- **Its mock mode** is `VITE_USE_MOCK_API`. Identity and courses used the real P2 API; content, enrollments and assignments used mocks; reviews and notifications were placeholders.
- **P2 auth:** an access token kept in memory plus `sessionStorage` (never `localStorage`), and 401 `ROLE_CHANGED` sends the user to login.
- **Never** write to the P2 folder or run Git commands there that change anything. If you can't read it, stop and tell Albert to start Claude Code with `claude --add-dir ..\P2-T3-LMS`.

## Git rules

- **You make the commits. Albert pushes.** You may run `git status/diff/log/show/add/commit` and read-only `gh` commands.
- **Never** run `push`, `pull`, `fetch`, `merge`, `rebase`, `reset`, `checkout`/`switch`, `stash`, `restore`, `revert`, `tag`, anything that rewrites history, or any `gh` command that changes something.
- **Before starting:** run `git status`. You should be on `module/m1-identity`, up to date with `dev`, and the only untracked file allowed is this milestone file in `docs/milestones/`. If there's anything else, stop and report. **Include the milestone file in commit 1.**
- Never commit `node_modules/`, `dist/`, `coverage/`, Cypress videos or screenshots, `.env*.local`, `target/`, `secrets/`, or `.claude/`.

## Hard rules

1. **Don't change any backend service**, the template, the gateway or `contracts/`. The frontend adapts to the APIs as they are. If an API makes something impossible, report it.
2. **Keep P2's security choices:**
   - access token in memory only;
   - refresh token in `sessionStorage`, never `localStorage`;
   - no tokens or passwords in logs or in the built bundle.
3. **The Jest coverage gate stays at 95/90/95/95.** You may exclude generated type files and the mock data files from coverage; say so.
4. **Other modules' pages:** adapt them only as far as the shared layer requires (types, IDs, imports), so they keep compiling and running on mocks. **Their real wiring belongs to their owners** (Task 5's guide).
5. **No new UI framework or state library.** Use what P2 already has. Allowed new dev dependency: `openapi-typescript` (for Task 4). Nothing else unless a check can't pass without it; explain any addition.
6. **Docker must be running** for the stack checks.

## Tasks

### Task 1: Import the P2 frontend as is

- Copy `..\P2-T3-LMS\frontend` into this repo's `frontend/`, replacing the `.gitkeep`. **Exclude** `node_modules/`, `dist/`, `coverage/`, Cypress outputs and any `.env*.local`.
- Run `npm ci`, `npm run lint`, `npm test` (with coverage) and `npm run build` **unchanged**, in mock mode, to get a baseline. Report the numbers.
- **Commit 1** (the import, so the history shows the P2 starting point).

### Task 2: P3 shared layer (TDD for the auth pieces)

- **API base URL:** `VITE_API_BASE_URL`, default `http://localhost:8080` (the gateway). The gateway's CORS already allows `http://localhost:5173` (Vite dev). Keep `.env.example` for the frontend.
- **API client:**
  - adds `Authorization: Bearer`;
  - parses P3's `ErrorResponse` (`timestamp, status, code, message, path, traceId, fieldErrors`);
  - exposes `code`, `fieldErrors`, `traceId` and the `X-Rejected-By` header to callers;
  - **429 `RATE_LIMITED`:** a friendly message using `Retry-After`;
  - **503 `SERVICE_UNAVAILABLE`:** a "service temporarily unavailable" message;
  - **`MALFORMED_REQUEST` / `VALIDATION_FAILED`:** field errors shown on forms.
- **Auth** (P3 identity, see identity's README):
  - **login** `POST /api/v1/auth/login` → `{ accessToken, tokenType, expiresAt, refreshToken, refreshExpiresAt, user }`. Access token in memory; refresh token in `sessionStorage`;
  - **automatic refresh** (`POST /api/v1/auth/refresh`) shortly before `expiresAt`, and **once** on a 401 `INVALID_TOKEN` (expired), then retry the original request **once**. Only one refresh at a time when several requests fail together;
  - **401 `TOKEN_REVOKED`** (role or status change, from the gateway) → clear the session and go to login with "Your access was changed. Please sign in again." This replaces P2's `ROLE_CHANGED`;
  - **refresh failing** (401 `INVALID_REFRESH_TOKEN`) → same as above, with a "session expired" message;
  - **logout** → `POST /api/v1/auth/logout` with the refresh token, then clear everything;
  - **page reload** → use the refresh token from `sessionStorage` to get a new access token and load `/users/me`.
- **Types:**
  - all IDs are **strings (UUIDs)**;
  - `User` = `{ id, email, firstName, lastName, roles: string[], status: 'ACTIVE'|'INACTIVE', createdAt, lastLoginAt }`;
  - role checks use **`roles.includes(...)`** helpers, and route guards and menus use them.

  Fix every compile error this causes in other modules' pages, as small type and ID fixes only (rule 4).
- **Mock switches per module:**
  - `VITE_MOCK_IDENTITY`, `VITE_MOCK_COURSE`, `VITE_MOCK_CONTENT`, `VITE_MOCK_ENROLMENT`, `VITE_MOCK_REVIEW`, `VITE_MOCK_NOTIFICATION`, plus the old `VITE_USE_MOCK_API` as "all on";
  - default: **identity real, everything else mock**;
  - each owner turns theirs off once wired;
  - mock users must use the **seed UUIDs** from `docs/SEED_USERS.md`, so mock and real data line up.
- **TDD evidence:** for the refresh-and-retry logic and the `TOKEN_REVOKED` handling (red 1 / red 2 / green, shortened output for the report).

### Task 3: Identity pages on the real API (Albert's M1)

- **Login and register** (`POST /auth/register` → 201, then log in):
  - 409 `EMAIL_EXISTS`, 401 `INVALID_CREDENTIALS`, 403 `ACCOUNT_INACTIVE`;
  - **423 `ACCOUNT_LOCKED`**: show "Too many attempts, try again in N minutes" from `Retry-After`.
- **Profile:**
  - `GET /users/me`;
  - `PATCH /users/me` (first and last name);
  - `PUT /users/me/password`, where 400 `INVALID_CURRENT_PASSWORD` shows on the current-password field.
- **Admin users** (ADMIN only):
  - `GET /admin/users`, paged, with search, role and status filters;
  - `PATCH /admin/users/{id}/roles`, multi-select of roles, non-empty;
  - `PATCH /admin/users/{id}/status`;
  - show `CANNOT_MODIFY_SELF` and `LAST_ADMIN` messages.
- **Keep the P2 UX where it fits.** Drop the dev role switcher from real mode (keep it only when identity is mocked).
- **Tests:** keep the gate. Update the P2 identity tests to the P3 API and add tests for the new cases (423, multi-role, revoked).

**Commit 2** here. Then print a **Phase A handoff** and keep going:
- the commit hash;
- "Albert can push and merge this into `dev` now so teammates can start wiring their pages";
- a short team message:
  - pull `dev`;
  - the frontend is in `frontend/`: `npm ci`, `npm run dev`, open `http://localhost:5173` with the stack running;
  - identity is real, every other module is on mocks;
  - turn off your `VITE_MOCK_<MODULE>` when you wire your pages;
  - read `docs/FRONTEND.md`;
  - don't edit the shared layer (`src/api/client*`, auth, types); ask Albert.

### Task 4: Generated API types (HLD §4.1)

- **`npm run gen:api`** runs `openapi-typescript` on each `contracts/openapi/<service>.yaml` → `src/api/types/<service>.ts`. Commit the generated files so builds don't need the generator.
- **Use the identity types** in the identity API code.
- If a contract file is missing or out of date compared with the running service's `/v3/api-docs`, **report it per owner**; don't edit `contracts/`.
- Add a quick check: a script or test that fails when the generated files are stale.

### Task 5: Wiring guide for teammates

**`docs/FRONTEND.md`:**
- how to run (dev with Vite against the stack; or the `web` container);
- the mock switches;
- the shared layer and what not to touch;
- how to call an API with the client and the generated types;
- error handling;
- testing and the coverage gate;
- **a section per owner**, listing their P2 pages and files, each P2 call with its **P3 replacement endpoint** (from their OpenAPI), and what changes:
  - **Tushar (course):** catalogue paging, sort and filters, levels limited to BEGINNER, INTERMEDIATE and ADVANCED; trainer course management; publish/archive (409 on invalid transitions); categories (read-only).
  - **Orestes (content):** `/courses/{id}/modules`, lessons, `PUT /lessons/{id}/progress`, `GET /courses/{id}/progress`; 403 when not enrolled; 409 `COURSE_ARCHIVED`.
  - **Dennis (enrolment and assessment):**
    - **enrolment is asynchronous:** `POST /courses/{id}/enrolments` → **202 PENDING**, then poll `GET /enrolments/{id}` until CONFIRMED or REJECTED (show a spinner, then the result or the rejection reason);
    - assessments, attempts and scoring;
    - trainer AI drafts (`POST /assessments/{id}/questions/ai-draft`, 503 `AI_UNAVAILABLE`) and approval.
  - **Vera (review):** review form after completion (rating 1–5), one per enrolment (409); admin moderation; course rating summary.
  - **Mike (notification):** `GET /notifications`, mark as read, admin `GET /admin/reports/summary`.

  Write each section from the real OpenAPI and controllers (read only), and note any endpoint the HLD lists that doesn't exist yet.

### Task 6: `web` container and CI

- **`web` service** in `infra/compose/compose.yml`: a multi-stage build (Node 22 → `nginx:<stable>-alpine`) serving `dist/` on **host port 5173**, so it matches the gateway's CORS. Build arg `VITE_API_BASE_URL=http://localhost:8080`. SPA fallback (`try_files ... /index.html`), gzip, and cache headers for assets.
  - **HA mode:** check the web app works with the edge on 8080 (same URL).
  - **Stage:** note in the docs that ME7 will add the HTTPS URL.
  - `lms.ps1 up` starts it; `rebuild web` works.
- **CI:** turn on the commented-out **`frontend` job** in `ci.yml` (Node 22, `npm ci`, `lint`, `test` with the coverage gate, `build`), path-filtered on `frontend/**`. **`ci-ok` must include it** (skipped counts as OK). Also build the `web` image in the `stack` job, and optionally run the **Cypress mock e2e** if it stays under about 3 minutes. `actionlint` must be clean.
- **Security:** add the `web` image to the Trivy image scan matrix (`security.yml` and `security-scan.ps1`). Fix findings in the web image as the other images were fixed (base tag, remove unused binaries); report anything you can't fix.

### Task 7: Run it for real, docs, final commit

- **Stack up** (`lms.ps1 up`). Open `http://localhost:5173` (the `web` container) and check through the real gateway:
  - **identity flows:** register a throwaway user → log in → profile edit → change password → admin1 changes that user's roles → the user's next action shows "Your access was changed" (`TOKEN_REVOKED`);
  - **lockout** message on the 6th bad login (throwaway user);
  - **refresh:** shorten nothing in code; prove refresh with a unit test, plus one manual check by waiting past expiry if practical, or say "not run";
  - **other modules' pages** load on mocks without errors.

  Use the built-in browser if available; otherwise check through fetches and the test suite and say so.
- **Never lock or change seed users.** Finish with `lms.ps1 down`.
- **Docs:**
  - root `README.md`: frontend run lines;
  - **`docs/ASSUMPTIONS.md`: add D-24 "Frontend"** covering:
    - the P2 frontend reused;
    - gateway base URL;
    - token storage (memory and `sessionStorage`);
    - refresh and `TOKEN_REVOKED` handling;
    - per-module mock switches;
    - generated types;
    - the `web` container on 5173;
    - CI job.
- **Commit 3:** `feat(frontend): generated API types, web container, CI job and wiring guide`.

### Phase B: after Albert pushes

Albert pushes, opens the PR into `dev` and says "pushed". Watch CI and Security (`gh run watch`), and fix ours with `fix(frontend|ci): ...` commits. Never weaken a gate.

## Commits

1. `chore(frontend): import P2 frontend as the P3 starting point` — Task 1. Includes this milestone file.
2. `feat(frontend): P3 API layer with refresh tokens, UUIDs and roles array; identity pages on the real API` — Tasks 2–3 (Phase A).
3. `feat(frontend): generated API types, web container, CI job and wiring guide` — Tasks 4–7.
4. Phase B only: `fix(...)` as needed.

## Acceptance checks

| Check | Expected |
|---|---|
| Baseline (Task 1) | P2 numbers reported (tests, coverage, build) |
| `npm run lint`, `npm test` (coverage gate), `npm run build` | pass after Tasks 2–6; report numbers |
| TDD evidence | refresh-and-retry and `TOKEN_REVOKED`: red 1 / red 2 / green |
| Identity flows on the real stack | all listed checks pass (or "not run" with reason) |
| Mock pages | load without console errors |
| `gen:api` staleness check | passes |
| `web` container | serves the app on 5173 and talks to the gateway; works in HA mode |
| Bundle check | no `Password123!`, tokens or `lms.test` demo credentials in `dist/` (mock data excluded from the production build, or report it) |
| `actionlint`, security scan incl. `web` image | clean (or findings reported) |
| Phase B: CI and Security | green |
| `git status` | clean |

## Known gotchas

- **Vite env vars** are baked in at build time. The `web` image needs `VITE_API_BASE_URL` as a build arg, not a runtime env.
- **CORS:** the gateway allows `http://localhost:5173` only. If the app ends up on another port, it fails with a CORS error. Keep 5173 for both `npm run dev` and the `web` container (not both at once).
- **Jest and `import.meta.env`:** P2 had a setup for this; keep it working with the new variables.
- **Refresh races:** several requests can get 401 together. Queue them behind one refresh promise.
- **`TOKEN_REVOKED` vs `INVALID_TOKEN`:** only `INVALID_TOKEN` (expired) triggers a refresh. Revoked means log out; the refresh token is already revoked anyway.
- **Mock data in production builds:** make sure mock modules are tree-shaken out, or only imported when their switch is on. P2 had a bundle check (`Select-String ... "Password123!"`); keep one.
- **Windows:** `npm ci` can fail with EPERM if a Vite or Node process is still running; stop only this project's node processes.
