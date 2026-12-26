# Frontend guide (P3)

The P3 frontend is the P2 React app, moved to `frontend/` and pointed at the API gateway. Identity
(login, register, profile, admin users), M2 course, M3 content, M4 enrolment/assessment and M5 review
run on their real services; M6 still uses P2 mock data until its owner wires it. This guide is for that
wiring.

Questions about the shared layer: ask Albert (M1). Decisions behind it: ASSUMPTIONS **D-24**.

## Contents

1. [Running it](#1-running-it)
2. [Mock switches](#2-mock-switches)
3. [The shared layer (don't edit)](#3-the-shared-layer-dont-edit)
4. [Calling the API](#4-calling-the-api)
5. [Errors](#5-errors)
6. [Testing and the coverage gate](#6-testing-and-the-coverage-gate)
7. [Wiring checklist](#7-wiring-checklist)
8. [Per module: P2 calls → P3 endpoints](#8-per-module-p2-calls--p3-endpoints)
9. [API contracts and generated types](#9-api-contracts-and-generated-types)
10. [Known limits](#10-known-limits)

## 1. Running it

Start the stack first, from the repo root: `.\scripts\lms.ps1 up` (gateway on
<http://localhost:8080>). Then **one** of:

| How | Command | Use it for |
| --- | --- | --- |
| Vite dev server | `cd frontend`, `npm ci` once, then `npm run dev` | Working on pages: hot reload, dev tools (Mock badge, demo accounts panel) |
| `web` container | part of `.\scripts\lms.ps1 up`; after frontend changes `.\scripts\lms.ps1 rebuild web` | Checking the production build the way the demo runs it (nginx) |

Both serve <http://localhost:5173>. **Never run both at once**: they want the same port, and the
gateway's CORS allows only the origin `http://localhost:5173` (use exactly `localhost`, not
`127.0.0.1`). If `npm run dev` says the port is taken, stop the container:
`docker compose -p lms -f infra/compose/compose.yml stop web`. On Windows the two can even hold
the port at the same time without an error (Docker on all addresses, Vite on `localhost`), and the
browser then reaches either one: check with `curl -I http://localhost:5173` (`Server: nginx` is the
container).

Vite reads env values at build/start time: restart `npm run dev` after changing `.env.local`.

**The web image reads the gateway URL when it starts, not when it is built** (ME7, ASSUMPTIONS
D-22), so the same image runs in every environment. nginx serves `/config.js`
(`window.__LMS_CONFIG__ = {"apiBaseUrl": ...}`), written at container start from `LMS_API_BASE_URL`
(dev: `http://localhost:8080`, the build arg's default; stage and prod-like: `https://localhost:8443`),
and sets the CSP's `connect-src` to the same origin. `src/services/runtimeConfig.ts` picks the URL:
`/config.js` first, then the build-time `VITE_API_BASE_URL`, then `http://localhost:8080`. `npm run dev`
serves an empty `public/config.js`, so it keeps using `.env.local`. In stage and prod-like the app is
at https://localhost:5443 ([ENVIRONMENTS.md](ENVIRONMENTS.md)).

Sign in with the seed users ([`docs/SEED_USERS.md`](SEED_USERS.md), password `Password123!`).
**Never lock or change a seed user** (no wrong-password loops, no role or status changes on them):
register a throwaway user for that.

## 2. Mock switches

One switch per module, in `frontend/.env.local` (copy [`frontend/.env.example`](../frontend/.env.example)):

| Variable | Default | Owner | Service file(s) that read it |
| --- | --- | --- | --- |
| `VITE_MOCK_IDENTITY` | `false` (real) | Albert (M1) | `services/identityService.ts` |
| `VITE_MOCK_COURSE` | `false` (real) | Tushar (M2) | `services/liveCourseService.ts` callers, `pages/course/*` |
| `VITE_MOCK_CONTENT` | `false` (real) | Orestes (M3) | `services/contentService.ts` |
| `VITE_MOCK_ENROLMENT` | `false` (real) | Dennis (M4) | `services/enrollmentService.ts`, `services/assignmentService.ts` |
| `VITE_MOCK_REVIEW` | `false` (real) | Vera (M5) | `services/reviewService.ts` |
| `VITE_MOCK_NOTIFICATION` | `false` (real) | Mike (M6) | `services/api.ts` (`notificationApi`, `reportApi`) |
| `VITE_MOCK_ASSISTANT` | `false` (real, needs P4) | Albert (P4 M5) | `services/assistantService.ts` |
| `VITE_USE_MOCK_API` | `false` | — | `true` = every module mocked (offline demo, P2's switch) |

- **When you wire your module, set your switch to `false` in your `.env.local`.** When your pages
  work on the real API, change its default in `src/services/env.ts` in your PR (one line), so
  everybody gets the real API.
- Dev builds show **Mock: course, content, …** in the top bar: the modules still on mocks.
- `vite --mode test` (the Cypress mock run) and Jest mock everything.
- Mocks run in the browser's memory: a full page reload resets them.
- Mock user IDs are the seed UUIDs, so mock data and real data line up.
- With the identity mock on (`VITE_MOCK_IDENTITY=true`) you get the **Dev role** switcher in the
  top bar. With the real identity service it is hidden: an admin changes roles, then the user
  signs in again.

## 3. The shared layer (don't edit)

These files are M1's. Other modules **use** them; changes go through Albert, because every page
depends on them.

| File | What it does |
| --- | --- |
| `src/api/client.ts` | `apiClient` (axios): base URL `${VITE_API_BASE_URL}/api/v1`, `Authorization: Bearer`, errors as `ApiError`, refresh on 401 `INVALID_TOKEN` and retry once, session end on `TOKEN_REVOKED` |
| `src/api/errors.ts` | `toApiError`, `createApiError`, `isApiError`, friendly 429/503 messages, `fieldErrors` list → map |
| `src/api/types/*.ts` | Generated from `contracts/openapi/` (`npm run gen:api`); never edit by hand |
| `src/auth/tokenStorage.ts` | Access token in memory only; refresh token in `sessionStorage` (`lms.refresh`) |
| `src/auth/roles.ts` | `userHasRole(user, ...roles)`, `isAllowed`, `primaryRole`, `sortRoles` |
| `src/context/AuthContext.tsx` | `useAuth()`: `user`, `isAuthenticated`, `hasRole(...)`, `logout()`, … |
| `src/types/auth.ts`, `src/types/api.ts` | `User`, `Role`, `ApiError`, `PageResponse` |
| `src/services/env.ts` | The only file that reads `import.meta.env` (your PR may flip your own default, nothing else) |
| `src/routes/ProtectedRoute.tsx`, `routeRegistry.ts` | Route guards and the sidebar |

What changed from P2, so your code compiles:

- **IDs are strings (UUIDs).** `user.id`, `learnerId`, `trainerId` are strings now. Your own
  entity IDs (course, module, lesson, enrolment, assessment, review) are still `number` in the P2
  types and mocks: **change them to `string` when you wire**, P3 uses UUIDs everywhere.
- **`user.roles` is an array** (`['LEARNER', 'TRAINER']`), `user.status` is `'ACTIVE' | 'INACTIVE'`.
  Never read `user.role`. Use `hasRole('TRAINER', 'ADMIN')` from `useAuth()` in components and
  `userHasRole(user, 'ADMIN')` elsewhere. A user may be both trainer and learner.
- `src/services/apiClient.ts`, `apiError.ts` and `tokenStorage.ts` moved to `src/api/client.ts`,
  `src/api/errors.ts` and `src/auth/tokenStorage.ts`.

## 4. Calling the API

Pages never call axios directly: they call their module's service, which picks the mock or the
real API (see `services/reviewService.ts` for the pattern). Inside the real implementation:

```ts
import { apiClient } from '../api/client';
import type { components } from '../api/types/course-service';

type Course = components['schemas']['Course'];
type CoursePage = components['schemas']['CoursePage'];

export const courseApi = {
  async search(params: { q?: string; page: number; size: number }): Promise<CoursePage> {
    const { data } = await apiClient.get<CoursePage>('/courses', { params });
    return data;
  },
  async get(id: string): Promise<Course> {
    const { data } = await apiClient.get<Course>(`/courses/${encodeURIComponent(id)}`);
    return data;
  },
};
```

- Paths are **relative to `/api/v1`** (`'/courses'`, not `'/api/v1/courses'`).
- Use the generated types for request and response bodies (open the file under
  `src/api/types/` and look for your schema names). If your page needs a different shape, map it
  in the service, not in the page.
- Lists in P3 are usually pages: `{ content, page, size, totalElements, totalPages }`.
- Don't add tokens, headers or retries yourself: `apiClient` does it. Don't catch 401s: the
  session logic handles them (refresh and retry, or sign-out with the right message).
- `POST /courses/{id}/enrolments` is **asynchronous**: see Dennis's section.

## 5. Errors

Every failure rejects with an `ApiError` (`src/types/api.ts`):

| Field | Meaning |
| --- | --- |
| `status` | HTTP status, `0` when the server couldn't be reached |
| `code` | The service's code (`VALIDATION_FAILED`, `NOT_FOUND`, `REVIEW_EXISTS`, …) or `NETWORK_ERROR`, `RATE_LIMITED`, `SERVICE_UNAVAILABLE`, `UNKNOWN_ERROR` |
| `message` | Safe to show the user |
| `fieldErrors` | `{ field: message }` (P3 sends a list; the client turns it into a map, first message per field) |
| `traceId` | The request's trace ID (body, else `X-Request-Id`): show it as "Reference: …" (`ErrorReference` component) |
| `retryAfterSeconds` | From `Retry-After` (429, 423, 503) |
| `rejectedBy` | `'api-gateway'` when the gateway refused the request (`X-Rejected-By`) |

How pages show them:

- **400 `VALIDATION_FAILED` / `MALFORMED_REQUEST`** with `fieldErrors`: put each message on its
  field (`formFieldErrors(error, fields)` in `pages/identity/authMessages.ts`); otherwise an
  `Alert` with the message.
- **403**: show the message ("You don't have access…"); don't sign out.
- **404**: an empty state or "not found" message.
- **409** (your conflict codes): the message, next to the thing that conflicted.
- **429 `RATE_LIMITED`** and **503 `SERVICE_UNAVAILABLE`**: the client already wrote a friendly
  message ("Too many requests. Please wait N seconds…", "This service is temporarily
  unavailable…"): show `error.message` with a Retry button.
- **401**: never handle it in a page. `INVALID_TOKEN` → the client refreshes once and retries;
  `TOKEN_REVOKED` or a refused refresh → the user lands on `/login` with the reason.

## 6. Testing and the coverage gate

- `npm test`, `npm run lint`, `npm run build` (type-checks the tests too), and
  `npm run test:coverage`: **95% statements/functions/lines, 90% branches**, global. The `frontend`
  job in CI runs lint, `check:api`, the tests with the gate, the build, the bundle check and the
  Cypress mock run on every PR that touches `frontend/` or `contracts/openapi/` ([`CI.md`](CI.md)). Don't lower the gate; don't exclude your own code.
  Excluded on purpose: `src/mocks/**` (mock data), `src/api/types/**` (generated),
  `src/services/env.ts`, `src/main.tsx`.
- Jest replaces `src/services/env.ts` with `src/__mocks__/envMock.ts` (everything mocked). To test
  your real API path, mock `env` in the test with your switch off and fake the HTTP layer; see
  `pages/course/courseLearningJourney.test.tsx` (switch off + axios adapter) and
  `src/api/client.refresh.test.ts` (a fake gateway adapter).
- Sign-in helpers: `src/test-utils/session.ts` (`signInAs('TRAINER')`, `clearSession()`,
  `makeUser({ roles: [...] })`).
- **Bundle check:** `npm run check:bundle` after `npm run build` fails if `dist/` contains the demo
  password, a seed email, a mock refresh token, the mock session code or a private key. Mock data
  must only be imported when its switch is on (see how `identityService.ts` picks its
  implementation). CI and the web image build run it.
- Cypress: `npm run test:e2e` runs every spec against the mocks (no stack needed; it starts its own
  Vite server on 5173, so stop the web container first). `npm run test:e2e:api` runs the identity
  specs against the running stack through whatever serves 5173 (normally the web container). The
  specs sign in more often than the gateway's 20 sign-ins per minute per IP, so in API mode each
  test first empties the rate-limit buckets in the dev Redis (`cypress.config.ts`, like
  `tests/api/reset-rate-limits.ps1`; the limits themselves are unchanged). Write role, status and
  lockout tests with throwaway users (`full-stack.cy.ts` shows how), and remember the gateway's
  revocation compares whole seconds: a token issued in the same second as a role change stays
  valid.

## 7. Wiring checklist

For each page of your module:

1. `frontend/.env.local`: your `VITE_MOCK_<MODULE>=false`; restart `npm run dev`.
2. In your service file, write the real implementation with `apiClient` and the generated types
   (section 4). Keep the mock with the **same signatures**, so the page doesn't care.
3. Change your IDs to `string` (UUIDs) in your types, mocks and routes (`/courses/:id`).
4. Map the P3 response into what the page needs; handle 202/async flows where noted below.
5. Tests: keep the mock tests, add tests for the real path (switch off, faked HTTP). Run lint,
   tests with coverage and build.
6. Try it in the browser against the stack, as each role that uses the page.
7. In your PR, flip your default in `src/services/env.ts` once everything works.

If a P3 endpoint you need doesn't exist (marked **missing** below), keep that part on the mock,
say so in your PR, and raise it with the service owner. Don't change another team's service, the
gateway or `contracts/` from a frontend PR.

## 8. Per module: P2 calls → P3 endpoints

All paths are under `/api/v1` and go through the gateway. "Missing" = no controller for it in the
service today (checked against the code and the HLD's endpoint table).

### Tushar — M2 course (`VITE_MOCK_COURSE`)

P2 files: `services/liveCourseService.ts`, `services/courseCatalogue.ts`, `services/courseStorage.ts`
(mock), `pages/course/**` (catalogue, details, create, edit, trainer courses, categories form),
`pages/course/useCourseCategories.ts`, `useActiveTrainers.ts`, `mocks/mockCourses.ts`,
`mocks/courseCategories.ts`, `mocks/mockTrainers.ts`. Contract: `contracts/openapi/course-service.yaml`.

| P2 call | P3 endpoint | Notes |
| --- | --- | --- |
| `GET /courses` | `GET /courses?q&categoryId&level&page&size&sort` | Published catalogue, **paged** (P2 returned an array) |
| `GET /courses/{id}` | `GET /courses/{id}` | UUID |
| `GET /courses/managed` | `GET /courses/manage` | Renamed |
| `POST /courses` | `POST /courses` | 201 |
| `PUT /courses/{id}` | `PUT /courses/{id}` | |
| `PATCH /courses/{id}/publish` | `PATCH /courses/{id}/publish` | 409 on an invalid transition |
| `POST /courses/{id}/archive` | `PATCH /courses/{id}/archive` | **PATCH** now |
| `GET /courses/categories` | **missing** | Categories are a filter (`categoryId`) only; keep the category list on the mock |
| `POST /courses/categories` | **missing** | |
| Trainer picker (`useActiveTrainers` → identity `listUsers`) | `GET /admin/users?role=TRAINER&status=ACTIVE` | **ADMIN only**: a trainer creating a course can't list trainers; default the trainer to the caller |

### Orestes — M3 content (`VITE_MOCK_CONTENT`)

P2 files: `services/contentService.ts`, `services/content/contentApi.ts`, `contentMock.ts`,
`contentTypes.ts`, `pages/content/**` (`LearnerCoursePage`, `LearnPage`, `TrainerContentPage`),
`components/organisms/CourseCurriculum`, `mocks/contentMocks.ts`, `mocks/learningData.ts`.
Contract: `contracts/openapi/content-service.yaml`.

| P2 call | P3 endpoint | Notes |
| --- | --- | --- |
| `GET /courses/{id}/modules` | `GET /courses/{courseId}/modules` | (The HLD's `GET /courses/{id}/content` was built as this) |
| `POST /courses/{id}/modules` | `POST /courses/{courseId}/modules` | |
| `POST /modules/{id}/lessons` | `POST /modules/{moduleId}/lessons` | |
| `PUT /modules/{id}/lessons/order` | `PUT /modules/{moduleId}/lessons/order` | |
| `PUT /courses/{id}/modules/order` | `PUT /courses/{courseId}/modules/order` | (HLD's `PATCH /modules/{id}/order` was built as this) |
| `GET /courses/{id}/progress` | `GET /courses/{courseId}/progress` | |
| `PUT /lessons/{id}/progress` | `PUT /lessons/{lessonId}/progress` | |
| `GET /courses/{id}`, `GET /courses/managed` | course-service: `GET /courses/{id}`, `GET /courses/manage` | Owned by M2 |
| `GET /enrollments` (the learner's courses; is the learner enrolled?) | `GET /content/my-courses` (list) · `GET /courses/{courseId}/enrolments/me` (one course) | List: content-service's own copy of the learner's CONFIRMED and COMPLETED enrolments, with progress; titles still come from course-service. One course: M4 returns the caller's current status. IDs are UUID strings |
| — | `PUT/DELETE /modules/{id}`, `GET/PUT/DELETE /lessons/{id}` | New in P3, if the editor needs them |

### Dennis — M4 enrolment and assessment (`VITE_MOCK_ENROLMENT`)

P2 files: `services/enrollmentService.ts`, `services/assignmentService.ts`,
`pages/enrollments/**` (`EnrollmentsPage`, `CourseEnrollmentAction`), `pages/assignments/**`,
`pages/content/CourseAssessments.tsx`. Contract: `contracts/openapi/enrolment-assessment-service.yaml`.
Note the spelling: P3 paths say **enrolments**.

| P2 call | P3 endpoint | Notes |
| --- | --- | --- |
| `POST /courses/{id}/enrollments` | `POST /courses/{courseId}/enrolments` | **202 Accepted** with `{ id, status: 'PENDING' }` (saga). Poll `GET /enrolments/{id}` (e.g. every 1 s, up to ~15 s) until `CONFIRMED` or `REJECTED` (`rejectionReason`); show "Enrolment requested…" meanwhile, and "still processing, check back later" on timeout |
| `GET /enrollments` | `GET /enrolments/me` | Returns the caller's backend enrolments; the frontend maps UUID course IDs through course summaries |
| — | `GET /courses/{courseId}/enrolments/me` | Current learner status for one course; 404 means no enrolment |
| `DELETE /enrollments/{id}` | `DELETE /enrolments/{id}` | Withdraws the caller's enrolment and publishes `EnrolmentWithdrawn` |
| `GET /courses/{id}/assessments` | `GET /courses/{courseId}/assessments` | |
| `POST /courses/{id}/assessments` | `POST /courses/{courseId}/assessments` | 201 |
| `GET /assessments/{id}` | `GET /assessments/{id}` | |
| `PATCH /assessments/{id}/publish` | `PATCH /assessments/{id}/publish` | |
| `POST /assessments/{id}/attempts` | `POST /assessments/{id}/attempts` | 201; 403/409 when not allowed |
| `GET /assessments/{id}/attempts` | `GET /assessments/{id}/attempts` | |
| `GET/POST /courses/{id}/question-bank`, `/batch`, `DELETE /question-bank/{id}` | `GET/POST /courses/{courseId}/question-bank`, `POST /courses/{courseId}/question-bank/batch`, `DELETE /question-bank/{questionId}` | Shared course question bank; creating an assessment links selected questions to its draft |
| — | `POST /assessments/{id}/questions/ai-draft` | Spring AI drafts. **503 `AI_UNAVAILABLE`** when the model or its breaker is down: show "AI drafting is unavailable right now. Add questions by hand." and keep the manual form usable; drafts need approval |
| — | `GET /assessments/{id}/review-questions` | Owner-only response supplies persisted AI-draft review metadata and answer keys after refresh |
| `POST /assessments/{id}/archive`, `DELETE /assessments/{id}` | `PATCH /assessments/{id}/archive`, `DELETE /assessments/{id}` | Archive published assessments; delete drafts and return bank questions |
| `GET /assessments/{id}/results` (trainer) | `GET /assessments/{id}/results` | Owner-scoped learner attempts and scores |

The mock's trainer views show learners as "Learner <UUID>": names need identity's admin list
(ADMIN only) or a name in your own API's response.

### Vera — M5 review (`VITE_MOCK_REVIEW`)

P2 files: `services/reviewService.ts` (`reviewApi` real, `reviewService` switch),
`services/review/reviewMock.ts`, `pages/review/ReviewsPage.tsx`, `ReviewModerationPage.tsx`,
`mocks/review.ts`. **No OpenAPI contract yet** (`contracts/openapi/review-service.yaml` missing).

| P2 call | P3 endpoint | Notes |
| --- | --- | --- |
| `POST /enrolments/{id}/reviews` | `POST /enrolments/{id}/reviews` | LEARNER, completed enrolment; 201 |
| `GET /courses/{id}/reviews` (paged) | `GET /review/courses/{id}/reviews` | Note the `/review` prefix; a **list**, not a page |
| `GET /courses/{id}/reviews/summary` | `GET /courses/{id}/rating` | |
| `DELETE /reviews/{id}` (hide) | `PATCH /admin/reviews/{id}/moderation` `{ status }` | ADMIN; can also show it again |
| — | `GET /admin/reviews?courseId=` | ADMIN moderation list (hidden ones too) |
| `GET /enrolments` (my completed enrolments) | `GET /review/eligible-enrolments` | review-service's own list of completed enrolments, filled by `EnrolmentCompleted` events (and the dev/stage seed) |
| `GET /courses/{id}` (title) | course-service `GET /courses/{id}` | |

### Mike — M6 notification and reporting (`VITE_MOCK_NOTIFICATION`)

P2 files: `services/api.ts` (`notificationHttpApi`, `reportHttpApi`; `notificationApi`/`reportApi`
switch), `services/notification/notificationMock.ts`, `pages/notification/**`
(`NotificationsPage`, `ReportsDashboardPage`), `pages/ReportsPage.tsx`. OpenAPI contract:
`contracts/openapi/notification-reporting-service.yaml`.

| P2 call | P3 endpoint | Notes |
| --- | --- | --- |
| `GET /notifications` | `GET /notifications` | Real; caller's notifications, newest first |
| `PATCH /notifications/{id}/read` | `PATCH /notifications/{id}/read` | Real; 404 if not the caller's |
| `GET /admin/reports/summary` | `GET /admin/reports/summary` | Real; ADMIN. Course/content totals are `null` until M2/M3 provide metrics |

P3 notifications are addressed by the JWT's subject (the caller). The frontend still sends a
`recipientId` parameter; the service accepts and ignores it.

### Albert — M1 identity (done, real API)

`services/identityService.ts`, `services/identity/*`, `pages/identity/*`, `context/AuthContext.tsx`.
`POST /auth/register|login|refresh|logout`, `GET|PATCH /users/me`, `PUT /users/me/password`,
`GET /admin/users`, `PATCH /admin/users/{id}/roles|status`. Contract:
`contracts/openapi/identity-service.yaml` (ME7). `types/auth.ts` (`User`, `Role`, `UserStatus`) and the
request/response types in `services/identity/identityTypes.ts` are aliases of the generated
`api/types/identity-service.ts`; only `ListUsersParams` and `IdentityImplementation` are the app's own.

### Albert — Knowledge Assistant (P4, `VITE_MOCK_ASSISTANT`)

`pages/assistant/*`, `services/assistantService.ts`, `services/assistant/assistantMock.ts`,
`routes/assistantRoutes.tsx`. One call: `POST /ask` with `question` and `session_id`. Decisions: ASSUMPTIONS
**D-25**.

- **To see real responses**, start P4 with its `compose.p3.yml` (see the P4 README). Without P4 the page says
  "The assistant isn't available right now." and offers Retry.
- **The conversation is only in React state.** Never put questions or answers in `localStorage`,
  `sessionStorage`, a log or an analytics call. A reload or "New conversation" clears it.
- **Answers are plain text.** They can repeat text from an uploaded document, so don't render them as HTML or
  Markdown.
- **The page waits up to 65 s**, a little longer than the gateway (60 s), and never resends a question by itself.
- The contract, `contracts/openapi/rag-assistant.yaml`, is generated in the P4 repo
  (`python -m scripts.export_openapi --yaml ...`). Don't edit it here.

## 9. API contracts and generated types

- `npm run gen:api` turns each `contracts/openapi/<service>.yaml` into
  `src/api/types/<service>.ts` (openapi-typescript). The generated files are committed; never edit
  them. Run it after a contract changes and commit the result with your change.
- `npm run check:api` fails when a generated file is out of date (or missing, or left over from a
  deleted contract). CI runs it.
- `npm run compare:api` (with the stack up) compares each contract with what the running service
  publishes at `http://localhost:8080/v3/api-docs/<service>` and lists the endpoints that differ.
  It changes nothing; tell the service owner.
- If your service has no contract yet, write one in `contracts/openapi/` (owner's job, in your
  service PR), then `npm run gen:api`.

`compare:api` on 2026-12-18 (dev stack, ME7):

| Service | Owner | Contract | Differences with the running service |
| --- | --- | --- | --- |
| identity-service | Albert (M1) | present (ME7) | only `GET /api/v1/identity/info` is not in the contract |
| course-service | Tushar (M2) | present | only `GET /api/v1/course/info` is not in the contract |
| content-service | Orestes (M3) | present | only `GET /api/v1/content/info` is not in the contract |
| enrolment-assessment-service | Dennis (M4) | present | only `GET /api/v1/enrolment/info` is not in the contract |
| review-service | Vera (M5) | **missing** | 6 endpoints published, no contract |
| notification-reporting-service | Mike (M6) | present | notifications, mark-read, admin summary and `/info` |

## 10. Known limits

- **Duplicated tabs:** "Duplicate tab" copies `sessionStorage`, so both tabs hold the same refresh
  token. The first to refresh rotates it; the other one's refresh is then refused (refresh tokens
  are single use, reuse revokes the family) and it shows "Your session expired". Open a new tab
  and sign in instead (a normal new tab starts signed out).
- The access token is lost on reload by design (memory only); the refresh token gets a new one.
- Mocks reset on a full page reload; registrations and changes made on a mock are gone.
- Course, content, enrolment and review IDs are still numbers in the P2 types: fine on the mocks,
  but must become strings when wired.
