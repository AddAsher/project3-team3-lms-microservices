/*
 * M1 identity mock data. Fixed IDs match the planned backend seed so other modules can reference
 * the same users (e.g. trainer id 3 owns a course, learner id 8 is enrolled).
 *   1–2   ADMIN    admin1@lms.test,   admin2@lms.test
 *   3–7   TRAINER  trainer1@lms.test … trainer5@lms.test
 *   8–27  LEARNER  learner1@lms.test … learner20@lms.test (26–27 are inactive)
 * All names are fictional. Every account uses DEMO_PASSWORD (mock only — never a real password).
 */
import type { Role, User } from '../types/auth';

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

const INACTIVE_IDS = new Set([26, 27]);

function roleFor(id: number): { role: Role; email: string } {
  if (id <= 2) return { role: 'ADMIN', email: `admin${id}@lms.test` };
  if (id <= 7) return { role: 'TRAINER', email: `trainer${id - 2}@lms.test` };
  return { role: 'LEARNER', email: `learner${id - 7}@lms.test` };
}

function seedUsers(): User[] {
  return names.map(([firstName, lastName], index) => {
    const id = index + 1;
    return {
      id,
      firstName,
      lastName,
      ...roleFor(id),
      isActive: !INACTIVE_IDS.has(id),
      // Spread across autumn 2026 so "member since" differs per user.
      createdAt: new Date(Date.UTC(2026, 8, 1 + id, 9, 0, 0)).toISOString(),
    };
  });
}

/**
 * The 27 seeded users (no passwords — those live only inside the mock identityService).
 * The #__PURE__ mark tells the bundler this call has no side effects, so when nothing in the
 * build uses this list (production with VITE_USE_MOCK_API=false) the whole file is dropped.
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
