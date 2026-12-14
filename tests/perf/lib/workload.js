// The mixed workload shared by load.js, stress.js and perf-smoke.js (P3-TST-005).
//
//   60% catalogue reads   GET /courses (page, sort, filters), GET /courses/{id}
//   20% content reads     learner1-3: GET /courses/{id}/modules, GET /lessons/{id}, GET /courses/{id}/progress
//   10% identity          GET /users/me
//   10% writes            half: enrol a throwaway learner (POST .../enrolments -> 202, then poll
//                         GET /enrolments/{id} until CONFIRMED or REJECTED: saga_duration);
//                         half: PUT /lessons/{id}/progress for learner1-3 with the status the lesson already has
//
// Shares are per iteration; one iteration is one action and a pause (THINK_MIN-THINK_MAX). The enrol action
// also polls, so in requests the poll GETs (kind "poll") come on top of the 10%.
import { sleep } from 'k6';
import exec from 'k6/execution';
import { Trend, Counter } from 'k6/metrics';
import { call, json } from './http.js';
import { tokenFor, login } from './auth.js';
import {
  SEED_PASSWORD, THINK_MIN, THINK_MAX, PUBLISHED_COURSES, READ_ACCOUNTS, CONTENT_LEARNERS, CATALOGUE_QUERIES,
  THROWAWAY_PASSWORD, SAGA_POLL_SECONDS, SAGA_TIMEOUT_MS,
} from './config.js';

// NFR-011. Client view: from sending the POST to the first poll that shows CONFIRMED or REJECTED (so it
// includes up to one poll interval, 200 ms, of waiting). A saga still PENDING after SAGA_TIMEOUT_MS is
// recorded with that time, so a stuck saga raises the p95 instead of disappearing.
export const sagaDuration = new Trend('saga_duration', true);
// Server view of the same saga: decidedAt - requestedAt from the enrolment itself (no polling error).
export const sagaServerDuration = new Trend('saga_server_duration', true);
// One count per saga, tagged outcome: CONFIRMED, REJECTED, timeout, rate_limited (stress: a poll got 429).
export const sagaOutcome = new Counter('saga_outcome');

const pick = (list) => list[Math.floor(Math.random() * list.length)];

// ---- Reads ------------------------------------------------------------------------------------

export function catalogueRead(token) {
  if (Math.random() < 0.5) {
    call('GET', `/courses?${pick(CATALOGUE_QUERIES)}`, { token, name: 'GET /courses', kind: 'read' });
  } else {
    call('GET', `/courses/${pick(PUBLISHED_COURSES)}`, { token, name: 'GET /courses/{id}', kind: 'read' });
  }
}

export function contentRead(learner, token) {
  const course = pick(learner.courses);
  const r = Math.random();
  if (r < 1 / 3) {
    call('GET', `/courses/${course.id}/modules`, { token, name: 'GET /courses/{id}/modules', kind: 'read' });
  } else if (r < 2 / 3) {
    call('GET', `/lessons/${pick(course.lessons)}`, { token, name: 'GET /lessons/{id}', kind: 'read' });
  } else {
    call('GET', `/courses/${course.id}/progress`, { token, name: 'GET /courses/{id}/progress', kind: 'read' });
  }
}

export function identityRead(token) {
  call('GET', '/users/me', { token, name: 'GET /users/me', kind: 'read' });
}

// ---- Writes -----------------------------------------------------------------------------------

export function progressWrite(learner, token) {
  const row = pick(learner.progress);
  call('PUT', `/lessons/${row.lesson}/progress`, {
    token,
    body: { status: row.status },
    name: 'PUT /lessons/{id}/progress',
    kind: 'write',
  });
}

// This VU's current throwaway learner: { email, token, expiresAt, courses (shuffled), next }. A learner can
// enrol once per course, so after the 11 published courses the VU registers the next one.
let throwaway = null;
let throwawayCount = 0;

function shuffled(list) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function currentThrowaway(runId) {
  const usable = throwaway && throwaway.next < throwaway.courses.length
    && throwaway.expiresAt - Date.now() > 60 * 1000;
  if (usable) return throwaway;
  if (throwaway && throwaway.next < throwaway.courses.length) {
    // Same learner, token about to expire: sign in again.
    const fresh = login(throwaway.email, THROWAWAY_PASSWORD);
    if (!fresh || fresh.limited) return null;
    throwaway.token = fresh.token;
    throwaway.expiresAt = fresh.expiresAt;
    return throwaway;
  }
  const email = `k6-${runId}-${exec.vu.idInTest}-${throwawayCount}@lms.test`;
  const reg = call('POST', '/auth/register', {
    body: { firstName: 'K6', lastName: 'Load', email, password: THROWAWAY_PASSWORD },
    name: 'POST /auth/register',
    kind: 'auth',
    expected: [201, 429],
  });
  if (reg.status !== 201) return null;
  throwawayCount++;
  const session = login(email, THROWAWAY_PASSWORD);
  if (!session || session.limited) return null;
  throwaway = { email, token: session.token, expiresAt: session.expiresAt, courses: shuffled(PUBLISHED_COURSES), next: 0 };
  return throwaway;
}

export function enrolWrite(runId) {
  const learner = currentThrowaway(runId);
  if (!learner) return;
  const courseId = learner.courses[learner.next++];
  const started = Date.now();
  const res = call('POST', `/courses/${courseId}/enrolments`, {
    token: learner.token,
    name: 'POST /courses/{id}/enrolments',
    kind: 'write',
    expected: [202, 409, 429],
  });
  if (res.status !== 202) return;
  const enrolment = json(res);
  if (!enrolment || !enrolment.id) return;

  while (Date.now() - started < SAGA_TIMEOUT_MS) {
    sleep(SAGA_POLL_SECONDS);
    const poll = call('GET', `/enrolments/${enrolment.id}`, {
      token: learner.token,
      name: 'GET /enrolments/{id}',
      kind: 'poll',
    });
    if (poll.status === 429) {
      sagaOutcome.add(1, { outcome: 'rate_limited' });
      return;
    }
    const body = poll.status === 200 ? json(poll) : null;
    if (body && (body.status === 'CONFIRMED' || body.status === 'REJECTED')) {
      sagaDuration.add(Date.now() - started);
      if (body.requestedAt && body.decidedAt) {
        sagaServerDuration.add(Date.parse(body.decidedAt) - Date.parse(body.requestedAt));
      }
      sagaOutcome.add(1, { outcome: body.status });
      return;
    }
  }
  sagaDuration.add(Date.now() - started);
  sagaOutcome.add(1, { outcome: 'timeout' });
}

// ---- One iteration ----------------------------------------------------------------------------

/**
 * One action of the mix, then a pause.
 * @param data   setup() data: { tokens, runId }
 * @param writes false for perf-smoke (reads only: the 10% writes share is left out, the rest keep their
 *               proportions 60:20:10)
 */
export function mixedIteration(data, writes = true) {
  const vu = exec.vu.idInTest;
  const reader = READ_ACCOUNTS[(vu - 1) % READ_ACCOUNTS.length];
  const learner = CONTENT_LEARNERS[(vu - 1) % CONTENT_LEARNERS.length];
  const r = Math.random() * (writes ? 1 : 0.9);

  if (r < 0.6) {
    const token = tokenFor(reader, SEED_PASSWORD, data.tokens);
    if (token) catalogueRead(token);
  } else if (r < 0.8) {
    const token = tokenFor(learner.email, SEED_PASSWORD, data.tokens);
    if (token) contentRead(learner, token);
  } else if (r < 0.9) {
    const token = tokenFor(reader, SEED_PASSWORD, data.tokens);
    if (token) identityRead(token);
  } else if (Math.random() < 0.5) {
    enrolWrite(data.runId);
  } else {
    const token = tokenFor(learner.email, SEED_PASSWORD, data.tokens);
    if (token) progressWrite(learner, token);
  }
  sleep(THINK_MIN + Math.random() * (THINK_MAX - THINK_MIN));
}

/** Every seed account the mix signs in as (for setup()). */
export function seedAccounts() {
  const set = new Set(READ_ACCOUNTS);
  for (const l of CONTENT_LEARNERS) set.add(l.email);
  return Array.from(set);
}

/** Sets a tag on every metric this VU emits from now on (e.g. phase, vus). */
export function tagVu(key, value) {
  exec.vu.metrics.tags[key] = String(value);
}
