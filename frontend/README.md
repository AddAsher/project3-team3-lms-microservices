# LMS Frontend (Team 3)

The web app for our Learning Management System: learners browse and take courses, trainers run
them, admins manage users. Six modules (M1–M6) share one React app; each module owns its pages and
its route file.

> **Identity talks to the real backend.** `npm run dev` calls the Spring Boot API at
> `VITE_API_BASE_URL` (start the backend first: see [Running with the backend](#running-with-the-backend)).
> Set `VITE_USE_MOCK_API=true` to use the in-memory mock instead (no backend needed).

## Tech stack

- **React 19 + TypeScript + Vite**
- **Tailwind CSS v4** with our theme tokens (`primary-*`, `bg-page`, `bg-surface`, `rounded-card`,
  `shadow-card`), defined and commented in [`src/index.css`](src/index.css)
- **React Router 7** (one route file per module), **Axios** (`apiClient`)
- **lucide-react** icons
- **Jest + React Testing Library** (unit/component), **Cypress** (E2E)

## Setup

1. **Node 24** (we use v24.13) and npm 11.
2. Install exactly what's in the lockfile:
   ```powershell
   npm ci
   ```
3. Environment: `VITE_API_BASE_URL` and `VITE_USE_MOCK_API` are set per mode in
   `.env.development`, `.env.test`, `.env.staging` and `.env.production`. Put personal
   overrides in `.env.local` (git-ignored). Only `src/services/env.ts` may read `import.meta.env`.
4. Start the backend (see [Running with the backend](#running-with-the-backend)), then the dev
   server: `npm run dev` → <http://localhost:5173>

## Scripts

| Script                     | What it does                                                                 |
| -------------------------- | ---------------------------------------------------------------------------- |
| `npm run dev`              | Vite dev server on port 5173 (hot reload, dev-only tools visible)            |
| `npm run build`            | Type-check (`tsc -b`) and build the production bundle into `dist/`           |
| `npm test`                 | All Jest unit/component tests                                                |
| `npm run test:coverage`    | Jest with coverage; fails below 95% lines/statements/functions, 90% branches |
| `npm run lint`             | ESLint over the project                                                      |
| `npm run format -- <file>` | Prettier on the files you touched (never the whole project)                  |
| `npm run e2e`              | Cypress headless against an already running dev server                       |
| `npm run test:e2e`         | Starts Vite with the mock API (`--mode test`), runs every Cypress spec       |
| `npm run test:e2e:api`     | Identity specs + `full-stack.cy.ts` against the real backend (start it first) |
| `npm run cy:open`          | Cypress interactive runner                                                   |

## Folder structure (Atomic Design)

```
src/
  components/
    atoms/        Button, Input, Select, Label, Card, Badge, RoleBadge, Avatar, Alert, Spinner
    molecules/    FormField, PasswordField, StatCard
    organisms/    Sidebar, Topbar, DevRoleSwitcher, ConfirmDialog
    templates/    MainLayout (sidebar shell), AuthLayout (centred card), PlaceholderPage
  context/        AuthContext (useAuth)
  hooks/          useForm, useFocusTrap
  mocks/          <module>.ts mock data (identity.ts = the 27 seeded users)
  pages/<module>/ the only place that fetches data
  routes/         <module>Routes.tsx, routeRegistry, AppRoutes, ProtectedRoute
  services/       apiClient, tokenStorage, env, identityService, apiError
    identity/     identityApi (real calls), identityMock (in-memory), identityTypes
  types/          shared types (auth.ts, api.ts)
```

Module code goes in `src/pages/<module>/`, `src/mocks/<module>.ts` and
`src/routes/<module>Routes.tsx`. Shared components go through review with the integration lead (M1).

## Routing

Each module adds routes only in its own file, e.g. `src/routes/courseRoutes.tsx`:

```tsx
import { BookOpen } from 'lucide-react';

export const courseRoutes: AppRoute[] = [
  {
    path: '/courses',
    element: <CoursesPage />,
    roles: ['ADMIN', 'TRAINER', 'LEARNER'], // omit = any logged-in user
    nav: { label: 'Courses', order: 10, icon: BookOpen }, // omit nav = not in the sidebar
  },
];
```

- `roles`: who may open it (others are sent to `/unauthorized`).
- `nav`: shows it in the **sidebar** (`label`, `order`, optional lucide `icon`; default icon is
  `LayoutGrid`). The sidebar only lists links the current role may open.
- `public: true` + `layout: 'auth'` for pages like `/login`.

## Auth

- `useAuth()` from `src/context/AuthContext` gives `user`, `isAuthenticated`, `hasRole(...)` and
  `logout()` (unchanged since M0). M1 also uses `login(email, password)`, `updateUser(user)`,
  `isInitializing`, `sessionExpired` and `sessionEndReason` (`'expired'` or `'role_changed'`).
- **Switching roles = log out and log in as another demo account.** Roles are only applied through
  login (instructor rule: a new JWT for each login). If an admin changes your role while you're
  logged in, your next request gets 401 `ROLE_CHANGED`: you're logged out and the login page says
  "Your role was changed. Please log in again."
- `ProtectedRoute` sends logged-out users to `/login` and users without the role to
  `/unauthorized`. After login you go back to the page you wanted only if your role may open it
  (otherwise `/`); this also applies after an expired session or a role change. A normal logout
  remembers no page: the next login starts at `/`. This is UX only: the backend must return
  **401** (no/expired token) and **403** (wrong role) itself.
- **Token storage:** memory + `sessionStorage` (not `localStorage`), 30-minute expiry with
  automatic logout; a refresh keeps you logged in, a new tab doesn't. Why and the trade-offs:
  [`docs/security/token-storage.md`](../docs/security/token-storage.md).
- **DevRoleSwitcher** (top bar): only in dev **with the mock API** (`VITE_USE_MOCK_API=true`, for
  working offline). It logs in as the demo account of another role. With the real API it isn't
  shown: log out and log in instead. The login page's "Demo accounts" panel stays in every dev
  build (it only fills the form; you still press Sign in). Neither is in production builds
  (`IS_DEV` is false).

## Demo accounts

All use the password **`Password123!`**. The same 27 users (same IDs, names and emails) exist in
the mock (`src/mocks/identity.ts`) and in the backend's seed data (`test`, `dev` and `stage`
profiles; never `prod`).

| Role             | Email                | Notes                                                    |
| ---------------- | -------------------- | -------------------------------------------------------- |
| Admin            | `admin1@lms.test`    | also `admin2` (IDs 1–2)                                  |
| Trainer          | `trainer1@lms.test`  | `trainer1`–`trainer5` (IDs 3–7)                          |
| Learner          | `learner1@lms.test`  | `learner1`–`learner20` (IDs 8–27)                        |
| Inactive learner | `learner19@lms.test` | also `learner20`; login shows "This account is inactive" |

With the mock, data lives in browser memory: a full page reload restores the seeded users (your
session survives, but registrations, renames and role changes are reset). With the backend's `test`
profile, data lives in H2 until the backend restarts.

## Running with the backend

`npm run dev` talks to the real Spring Boot API (`.env.development`: `VITE_USE_MOCK_API=false`),
so start the backend first.

1. **Backend** (from `backend/`, needs JDK 25; details in [`backend/README.md`](../backend/README.md)):

   ```powershell
   .\mvnw.cmd spring-boot:run
   ```

   or in STS: right-click the project → _Run As_ → _Spring Boot App_. Wait for
   `Started LmsApplication`. It listens on <http://localhost:8080> with the `test` profile:
   in-memory H2 with the seeded demo users, nothing to install.

2. **Frontend** (from `frontend/`, in a second terminal):

   ```powershell
   npm run dev
   ```

   Open <http://localhost:5173> and log in as `admin1@lms.test` / `Password123!`. The browser's
   Network tab shows the calls to `http://localhost:8080/api/v1/...`.

### Mock or real API: `VITE_USE_MOCK_API`

| Value   | identityService uses                                              | Set in                                         |
| ------- | ----------------------------------------------------------------- | ---------------------------------------------- |
| `false` | `identity/identityApi.ts`: real calls through `apiClient`         | `.env.development`, `.env.staging`, `.env.production` |
| `true`  | `identity/identityMock.ts`: in memory, no backend needed          | `.env.test` (and Jest, via `envMock.ts`)       |

- To demo offline, create `frontend/.env.development.local` (git-ignored) with
  `VITE_USE_MOCK_API=true`. Dev builds then show an amber **Mock API** badge in the top bar, so
  nobody demos the mock by mistake, and the **Dev role** switcher.
- **Vite reads env files only at startup: restart `npm run dev` after changing it.**
- Pages never know which one answers: both throw the same `ApiError` codes and messages.

### E2E tests

| Command                | Backend needed?                           | Runs                                               |
| ---------------------- | ----------------------------------------- | -------------------------------------------------- |
| `npm run test:e2e`     | No (Vite `--mode test` → mock)            | Every spec; `full-stack.cy.ts` is skipped          |
| `npm run test:e2e:api` | **Yes, already running on :8080**         | `cypress/e2e/identity/**` incl. `full-stack.cy.ts` |

`test:e2e:api` first checks `http://localhost:8080/actuator/health` and stops with instructions if
the backend isn't up (npm never starts Maven). The specs are re-runnable without restarting the
backend: registrations use a new email each run, and role/status changes are undone.

### Troubleshooting

- **"Can't reach the server. Check that the backend is running and try again."** No response at
  all: the backend isn't running (or still starting), it's on another port, or **CORS** refused the
  request (a CORS refusal looks like a network error to the page). Check
  <http://localhost:8080/actuator/health> and the browser console.
- **CORS error in the console:** the backend only allows the origins in `LMS_CORS_ALLOWED_ORIGINS`
  (default `http://localhost:5173` and `http://localhost:5174`). Use the exact `localhost` hostname;
  `127.0.0.1` is not included by default. Port 5174 is allowed for local development when Vite falls
  back because 5173 is occupied. Cypress E2E scripts still require port 5173, so stop the other dev
  server when running those tests.
- **Port already in use:** 8080 → stop the backend running in STS (or the other terminal);
  5173 → stop the forgotten `npm run dev` (Cypress needs 5173 free; the E2E scripts use
  `--strictPort` and fail instead of moving to another port).
- **Logged out with "Your session expired" right after starting:** a tab still held a token from an
  earlier backend run (e.g. the backend restarted with a different JWT key). The backend answered
  401 and the app logged out cleanly: just log in again.
- **To test session expiry by hand:** in DevTools → Application → Session Storage, edit `lms.session`
  and set `expiresAt` to a time a few seconds ahead (`Date.now() + 5000` in the console), then
  reload; or restart the backend with a short lifetime:
  `.\mvnw.cmd spring-boot:run "-Dspring-boot.run.arguments=--app.jwt.expiration-minutes=1"`.
- **A failed request shows "Reference: …"** under the error: that's the backend's trace ID. Search
  for it in the backend log (`[traceId=…]`) to find what happened.

## Theme

Colours, card radius and shadow live in one place, [`src/index.css`](src/index.css), with a
comment on every token. Use `primary-*` for brand colour (never `blue-*`/`indigo-*`/`purple-*`
or hex values), status colours green/amber/red/sky, and the shared atoms. Rules:
[`docs/CONVENTIONS.md`](../docs/CONVENTIONS.md).

## Testing

- **Unit/component:** a `Name.test.tsx` next to every component, hook, context and service. Query
  by role/label. Test helpers for signing in: `src/test-utils/session.ts` (`signInAs('ADMIN')`,
  `clearSession()`).
- **Coverage:** `npm run test:coverage`, then open `coverage/lcov-report/index.html`.
- **E2E:** `npm run test:e2e` (mock) or `npm run test:e2e:api` (real backend), both need port
  5173 free. Specs are in `cypress/e2e/<module>/`;
  failure screenshots go to `cypress/screenshots/` (git-ignored). Use `npm run cy:open` to watch
  them run.

See [`docs/CONVENTIONS.md`](../docs/CONVENTIONS.md) for team rules (branching, packages, folders,
testing, formatting).
