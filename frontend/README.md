# LMS Frontend (Team 3)

The web app for our Learning Management System: learners browse and take courses, trainers run
them, admins manage users. It started as the P2 frontend and now talks to the P3 microservices
through the API gateway (`http://localhost:8080/api/v1/...`). Six modules (M1–M6) share one React
app; each module owns its pages, its service file and its route file.

**Wiring your module's pages to the real API?** Read [`docs/FRONTEND.md`](../docs/FRONTEND.md)
first: mock switches, the shared layer you must not change, how to call the API with the generated
types, and a section per owner with the P2 → P3 endpoint map.

## Tech stack

- **React 19 + TypeScript + Vite**
- **Tailwind CSS v4** with our theme tokens (`primary-*`, `bg-page`, `bg-surface`, `rounded-card`,
  `shadow-card`), defined and commented in [`src/index.css`](src/index.css)
- **React Router 7** (one route file per module), **Axios** (`apiClient`)
- **lucide-react** icons
- **Jest + React Testing Library** (unit/component), **Cypress** (E2E)

## Setup

1. **Node 22 or later** and npm 10 or later (CI and the web image use Node 22).
2. Install exactly what's in the lockfile:
   ```powershell
   npm ci
   ```
3. Start the P3 stack from the repo root (`.\scripts\lms.ps1 up`), then the dev server:
   `npm run dev` → <http://localhost:5173>. Don't run `npm run dev` and the `web` container at the
   same time: both want port 5173, and the gateway's CORS only allows that origin.
4. Environment: the defaults need no file. To change something, copy
   [`.env.example`](.env.example) to `.env.local` (git-ignored) and restart `npm run dev`. Only
   `src/services/env.ts` may read `import.meta.env`.

## Mock switches

| Variable                 | Default | `true` means                                     |
| ------------------------ | ------- | ------------------------------------------------ |
| `VITE_MOCK_IDENTITY`     | `false` | identity (login, profile, admin users) in memory |
| `VITE_MOCK_COURSE`       | `false` | course pages on mock data                        |
| `VITE_MOCK_CONTENT`      | `true`  | content pages on mock data                       |
| `VITE_MOCK_ENROLMENT`    | `false` | enrolment and assessment pages on mock data      |
| `VITE_MOCK_REVIEW`       | `false` | review pages on mock data                        |
| `VITE_MOCK_NOTIFICATION` | `false` | notifications and reports on mock data           |
| `VITE_MOCK_ASSISTANT`    | `false` | Knowledge Assistant on sample answers (no P4)    |
| `VITE_USE_MOCK_API`      | `false` | every module mocked (offline demo, the P2 switch) |

Dev builds show a **Mock: …** badge in the top bar listing the mocked modules, so nobody demos a
mock by mistake. `vite --mode test` (the Cypress mock run) mocks everything.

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
| `npm run test:e2e`         | Starts Vite with every module mocked (`--mode test`), runs every Cypress spec |
| `npm run test:e2e:api`     | Identity specs + `full-stack.cy.ts` against the running stack (web on 5173)  |
| `npm run cy:open`          | Cypress interactive runner                                                   |

## Folder structure (Atomic Design)

```
src/
  api/            SHARED (M1): client.ts (apiClient, refresh, session end), errors.ts
  auth/           SHARED (M1): tokenStorage.ts, roles.ts (userHasRole, primaryRole)
  components/
    atoms/        Button, Input, Select, Label, Card, Badge, RoleBadge, Avatar, Alert, Spinner
    molecules/    FormField, PasswordField, StatCard
    organisms/    Sidebar, Topbar, DevRoleSwitcher, ConfirmDialog, ...
    templates/    MainLayout (sidebar shell), AuthLayout (centred card), PlaceholderPage
  context/        SHARED (M1): AuthContext (useAuth)
  hooks/          useForm, useFocusTrap
  mocks/          <module>.ts mock data (identity.ts = the 27 seed users with their UUIDs)
  pages/<module>/ the only place that fetches data
  routes/         <module>Routes.tsx, routeRegistry, AppRoutes, ProtectedRoute
  services/       env.ts, one service per module (each picks its mock or real API)
    identity/     identityApi (real calls), identityMock (in-memory), identityTypes
  types/          SHARED (M1): auth.ts (User, Role), api.ts (ApiError, PageResponse)
```

Module code goes in `src/pages/<module>/`, `src/services/`, `src/mocks/<module>.ts` and
`src/routes/<module>Routes.tsx`. Changes to the shared layer go through Albert (M1).

## Routing

Each module adds routes only in its own file, e.g. `src/routes/courseRoutes.tsx`:

```tsx
export const courseRoutes: AppRoute[] = [
  {
    path: '/courses',
    element: <CoursesPage />,
    roles: ['ADMIN', 'TRAINER', 'LEARNER'], // omit = any signed-in user
    nav: { label: 'Courses', order: 10, icon: BookOpen }, // omit nav = not in the sidebar
  },
];
```

- `roles`: who may open it. A user may hold several roles; one match is enough.
- `nav`: shows it in the **sidebar**, only for users who may open it.
- `public: true` + `layout: 'auth'` for pages like `/login`.

## Auth

- `useAuth()` gives `user` (`roles: string[]`, `status`), `isAuthenticated`, `hasRole(...)` (true
  when the user has any of the given roles) and `logout()`. Outside React, use
  `userHasRole(user, 'ADMIN')` from `src/auth/roles.ts`; never compare `user.role`.
- **Tokens:** the 15-minute access token lives in memory only; the 7-day refresh token in
  `sessionStorage` (never `localStorage`). A reload swaps the refresh token for a new pair and
  loads `/users/me`. The app refreshes a minute before the access token expires, and once on a
  401 `INVALID_TOKEN` (then retries the request once; one refresh at a time).
- **Session end:** 401 `TOKEN_REVOKED` (an admin changed your roles or status) → signed out,
  login says "Your access was changed. Please sign in again." A refused refresh → "Your session
  expired. Please sign in again." Logout sends the refresh token to `/auth/logout`.
- **DevRoleSwitcher** (top bar): only in dev with `VITE_MOCK_IDENTITY=true`. With the real
  identity service, roles change when an admin changes them; you then sign in again.

## Demo accounts

All use the password **`Password123!`**; the same 27 users (same UUIDs, names and emails) exist in
the identity mock and in identity-service's dev seed data
([`docs/SEED_USERS.md`](../docs/SEED_USERS.md)). Never lock or change the seed users when testing:
register a throwaway user instead.

| Role             | Email                | Notes                                                    |
| ---------------- | -------------------- | -------------------------------------------------------- |
| Admin            | `admin1@lms.test`    | also `admin2`                                            |
| Trainer          | `trainer1@lms.test`  | `trainer1`–`trainer5`                                    |
| Learner          | `learner1@lms.test`  | `learner1`–`learner20`                                   |
| Inactive learner | `learner19@lms.test` | also `learner20`; login shows "This account is inactive" |

## Troubleshooting

- **"Can't reach the server. Check that the backend is running and try again."** No response at
  all: the stack isn't up, or **CORS** refused the request (use exactly `http://localhost:5173`).
  Check `.\scripts\lms.ps1 ps` and the browser console.
- **"This service is temporarily unavailable"**: the gateway answered 503 (the service is down or
  its circuit breaker is open). **"Too many requests. Please wait N seconds"**: gateway rate limit.
- **A failed request shows "Reference: …"** under the error: that's the request's trace ID
  (`X-Request-Id`). Search for it in the service logs.

## Testing

- **Unit/component:** a `Name.test.tsx` next to every component, hook, context and service. Query
  by role/label. Sign-in helpers: `src/test-utils/session.ts` (`signInAs('ADMIN')`,
  `clearSession()`, `makeUser()`).
- **Coverage:** `npm run test:coverage` (gate 95/90/95/95), then open
  `coverage/lcov-report/index.html`. Mock data (`src/mocks/**`) and generated API types are
  excluded.
- **E2E:** `npm run test:e2e` (everything mocked; starts its own Vite server, so port 5173 must be
  free: stop the web container first) or `npm run test:e2e:api` (runs against the stack's web
  container on 5173). Specs are in `cypress/e2e/<module>/`.

Team rules (branching, reviews, CI) are in the root [`README.md`](../README.md) and
[`docs/CI.md`](../docs/CI.md).
