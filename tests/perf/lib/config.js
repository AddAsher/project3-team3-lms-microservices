// Shared settings for the k6 tests (P3-TST-005, ASSUMPTIONS D-21): base URL, seed data, pacing, thresholds.
// Seed IDs come from docs/SEED_USERS.md, course-service's R__seed_catalogue.sql and content-service's
// R__seed_content.sql (README "Sample data"). Every read uses these seed rows as they are; nothing here
// changes a seed user (no lock, no edit, no deactivation).

// Inside lms-net (run.ps1 attaches the k6 container to it) the gateway is api-gateway:8080; in HA mode the
// edge is edge:8080 on lms-edge-net. From the host it would be http://localhost:8080.
export const BASE_URL = (__ENV.BASE_URL || 'http://api-gateway:8080').replace(/\/+$/, '');
export const API = `${BASE_URL}/api/v1`;

export const SEED_PASSWORD = 'Password123!';

// One request timeout for every call: a request that takes longer counts as a timeout ("hang", NFR-005).
export const REQUEST_TIMEOUT = __ENV.REQUEST_TIMEOUT || '10s';

// Think time between iterations, in seconds. NFR-004 asks for 200 req/s from 100 virtual users, so one
// iteration (a request plus the pause) may take at most 0.5 s on average. 0.25-0.5 s (mean 0.375 s) leaves
// the rest for the response itself: if the system slows down, throughput drops and the test shows it.
export const THINK_MIN = 0.25;
export const THINK_MAX = 0.5;

const two = (n) => String(n).padStart(2, '0');
const uuid = (prefix, n) => `00000000-0000-4000-${prefix}-${String(n).padStart(12, '0')}`;
// courses 00000000-0000-4000-8100-0000000000CC, lessons 00000000-0000-4000-8300-000000CCMMLL
const courseId = (cc) => uuid('8100', cc);
const lessonId = (cc, mm, ll) => `00000000-0000-4000-8300-000000${two(cc)}${two(mm)}${two(ll)}`;

// The 11 published courses (01-11). 12 (Advanced Spring Boot) is a draft: not in the learner catalogue.
export const PUBLISHED_COURSES = Array.from({ length: 11 }, (_, i) => courseId(i + 1));
export const DRAFT_COURSE = courseId(12);

// Read accounts: every active seed user (learner1-18, trainer1-5, admin1-2). Catalogue and /users/me reads
// spread over all of them, so no single account carries the whole load (the gateway limits per user).
export const READ_ACCOUNTS = [
  ...Array.from({ length: 18 }, (_, i) => `learner${i + 1}@lms.test`),
  ...Array.from({ length: 5 }, (_, i) => `trainer${i + 1}@lms.test`),
  'admin1@lms.test',
  'admin2@lms.test',
];

// Content reads and progress writes: learner1-3, the seed learners with CONFIRMED enrolments in
// content-service. learner4's only enrolment is PENDING, so content-service answers 403 for it on purpose;
// it is left out (it still reads the catalogue and /users/me through READ_ACCOUNTS).
// progress: rows that exist in the seed, with their seeded status. Sending the same status again changes
// nothing (ProgressService: "Setting the same status again writes nothing"), so the PUT is idempotent and the
// demo data stays as it was.
export const CONTENT_LEARNERS = [
  {
    email: 'learner1@lms.test',
    courses: [
      { id: courseId(1), lessons: [lessonId(1, 1, 1), lessonId(1, 1, 2), lessonId(1, 2, 1), lessonId(1, 3, 2)] },
      { id: courseId(2), lessons: [lessonId(2, 1, 1), lessonId(2, 2, 2), lessonId(2, 3, 1)] },
    ],
    progress: [
      { lesson: lessonId(1, 1, 1), status: 'COMPLETED' },
      { lesson: lessonId(1, 1, 2), status: 'COMPLETED' },
      { lesson: lessonId(1, 2, 1), status: 'IN_PROGRESS' },
      { lesson: lessonId(2, 1, 1), status: 'COMPLETED' },
    ],
  },
  {
    email: 'learner2@lms.test',
    courses: [
      { id: courseId(1), lessons: [lessonId(1, 1, 1), lessonId(1, 2, 2), lessonId(1, 3, 1)] },
      { id: courseId(4), lessons: [lessonId(4, 1, 1), lessonId(4, 2, 1), lessonId(4, 3, 2)] },
    ],
    progress: [
      { lesson: lessonId(1, 1, 1), status: 'COMPLETED' },
      { lesson: lessonId(4, 1, 1), status: 'IN_PROGRESS' },
    ],
  },
  {
    email: 'learner3@lms.test',
    courses: [
      { id: courseId(5), lessons: [lessonId(5, 1, 1), lessonId(5, 1, 2), lessonId(5, 2, 1)] },
      { id: courseId(6), lessons: [lessonId(6, 1, 1), lessonId(6, 2, 2), lessonId(6, 3, 1)] },
    ],
    progress: [
      { lesson: lessonId(5, 1, 1), status: 'COMPLETED' },
      { lesson: lessonId(5, 1, 2), status: 'COMPLETED' },
    ],
  },
];

export const TRAINER1 = { email: 'trainer1@lms.test', id: uuid('8000', 3) };

// Catalogue queries: paging, sorting and filters as the frontend sends them.
export const CATALOGUE_QUERIES = [
  'page=0&size=20&sort=title,asc',
  'page=0&size=10&sort=publishedAt,desc',
  'page=1&size=5&sort=title,asc',
  'level=BEGINNER&page=0&size=20&sort=title,asc',
  'level=INTERMEDIATE&page=0&size=10&sort=level,asc',
  'q=java&page=0&size=10&sort=title,asc',
  'q=data&page=0&size=10&sort=publishedAt,desc',
];

// Throwaway learners for the enrol scenario (never seed users): k6-<run>-<vu>-<n>@lms.test.
export const THROWAWAY_PASSWORD = 'K6-load-test-1';

// The saga (NFR-011): poll GET /enrolments/{id} this often, give up after this long.
export const SAGA_POLL_SECONDS = 0.2;
export const SAGA_TIMEOUT_MS = 15000;

// Per-endpoint names (the `name` tag): grouped paths, so the summary has one row per endpoint.
export const ENDPOINTS = [
  'GET /courses',
  'GET /courses/{id}',
  'GET /courses/{id}/modules',
  'GET /lessons/{id}',
  'GET /courses/{id}/progress',
  'GET /users/me',
  'POST /courses/{id}/enrolments',
  'GET /enrolments/{id}',
  'PUT /lessons/{id}/progress',
  'POST /auth/login',
  'POST /auth/register',
];

// Thresholds (HLD §2.2). Never lowered to make a run pass (milestone hard rule 3).
export const READ_P95_MS = 500; // NFR-003
export const WRITE_P95_MS = 800; // NFR-003
export const ERROR_RATE = 0.01; // NFR-004
export const MIN_RPS = 200; // NFR-004
export const SAGA_P95_MS = 5000; // NFR-011
export const STRESS_P95_MS = 1000; // NFR-005

// Statuses counted one by one in the summary (0 = no answer: timeout or connection error).
export const STATUSES = [200, 201, 202, 400, 401, 403, 404, 409, 423, 429, 500, 502, 503, 504, 0];

// Sub-metrics that only make the summary show a breakdown (k6 lists a tagged sub-metric only when a
// threshold names it). They always pass ("max>=0", "count>=0", "rate>=0"): the real gates are the
// thresholds above. extra: more sub-metric names, e.g. 'http_reqs{phase:steady}'.
const ALWAYS_TRUE = {
  http_req_duration: 'max>=0', // trends
  saga_duration: 'max>=0',
  saga_server_duration: 'max>=0',
  http_reqs: 'count>=0', // counters
  timeouts: 'count>=0',
  saga_outcome: 'count>=0',
}; // anything else is a rate

export function breakdownThresholds(extra = []) {
  const t = {};
  for (const name of ENDPOINTS) {
    t[`http_req_duration{name:${name}}`] = ['max>=0'];
    t[`http_reqs{name:${name}}`] = ['count>=0'];
  }
  for (const status of STATUSES) {
    t[`http_reqs{status:${status}}`] = ['count>=0'];
  }
  for (const metric of extra) {
    const always = ALWAYS_TRUE[metric.split('{')[0]] || 'rate>=0';
    t[metric] = t[metric] || [always];
  }
  return t;
}

export const SUMMARY_TREND_STATS = ['avg', 'min', 'med', 'max', 'p(90)', 'p(95)', 'p(99)'];
