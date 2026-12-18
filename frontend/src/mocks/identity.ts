/*
 * M1 identity mock data: the 27 seed users of identity-service (docs/SEED_USERS.md), with the same
 * fixed UUIDs, names, emails, roles and status, so mock and real data line up.
 *   01–02 ADMIN    admin1@lms.test, admin2@lms.test
 *   03–07 TRAINER  trainer1@lms.test … trainer5@lms.test
 *   08–27 LEARNER  learner1@lms.test … learner20@lms.test (26–27 are inactive)
 * All names are fictional. Every account uses DEMO_PASSWORD (demo data only, never a real password).
 * Only the identity mock, the dev-only login panel and tests import this file, so a build with
 * identity on the real API drops it (checked by the bundle check, docs/FRONTEND.md).
 */
import type { Role, User } from '../types/auth';
import { seedUserId } from './seedUsers';

export const DEMO_PASSWORD = 'Password123!';

const names: [string, string][] = [
  ['Priya', 'Sharma'],
  ['Daniel', 'Brooks'],
  ['Marcus', 'Okafor'],
  ['Hannah', 'Lee'],
  ['Tomas', 'Ruiz'],
  ['Aisha', 'Bello'],
  ['Liam', 'Walsh'],
  ['Elena', 'Novak'],
  ['Noah', 'Kim'],
  ['Sofia', 'Rossi'],
  ['Ethan', 'Clarke'],
  ['Maya', 'Patel'],
  ['Lucas', 'Moreau'],
  ['Zara', 'Ahmed'],
  ['Owen', 'Fischer'],
  ['Chloe', 'Dubois'],
  ['Mateo', 'Silva'],
  ['Grace', 'Nakamura'],
  ['Leo', 'Andersen'],
  ['Amara', 'Mensah'],
  ['Isaac', 'Cohen'],
  ['Nina', 'Petrova'],
  ['Ryan', 'Doyle'],
  ['Leila', 'Haddad'],
  ['Jonas', 'Berg'],
  ['Ivy', 'Turner'],
  ['Samuel', 'Ortiz'],
];

const INACTIVE = new Set([26, 27]);

function roleFor(n: number): { role: Role; email: string } {
  if (n <= 2) return { role: 'ADMIN', email: `admin${n}@lms.test` };
  if (n <= 7) return { role: 'TRAINER', email: `trainer${n - 2}@lms.test` };
  return { role: 'LEARNER', email: `learner${n - 7}@lms.test` };
}

function seedUsers(): User[] {
  return names.map(([firstName, lastName], index) => {
    const n = index + 1;
    const { role, email } = roleFor(n);
    return {
      id: seedUserId(n),
      email,
      firstName,
      lastName,
      roles: [role],
      status: INACTIVE.has(n) ? 'INACTIVE' : 'ACTIVE',
      // Spread across autumn 2026 so "member since" differs per user (as in the real seed).
      createdAt: new Date(Date.UTC(2026, 8, 1 + n, 9, 0, 0)).toISOString(),
      lastLoginAt: null,
    };
  });
}

/**
 * The 27 seeded users (no passwords: those live only inside the identity mock). #__PURE__ tells the
 * bundler this call has no side effects, so the list is dropped when nothing uses it.
 */
export const identityUsers: readonly User[] = /* #__PURE__ */ seedUsers();

export interface DemoAccount {
  role: Role;
  label: string;
  email: string;
  password: string;
}

/** One demo login per role, for the login page's dev-only panel and DevRoleSwitcher. */
export const DEMO_ACCOUNTS: readonly DemoAccount[] = [
  { role: 'ADMIN', label: 'Admin', email: 'admin1@lms.test', password: DEMO_PASSWORD },
  { role: 'TRAINER', label: 'Trainer', email: 'trainer1@lms.test', password: DEMO_PASSWORD },
  { role: 'LEARNER', label: 'Learner', email: 'learner1@lms.test', password: DEMO_PASSWORD },
];

/** An inactive learner, for demoing "inactive users can't log in". */
export const INACTIVE_DEMO_EMAIL = 'learner19@lms.test';
