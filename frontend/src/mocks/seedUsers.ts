/*
 * The seed users' fixed UUIDs (docs/SEED_USERS.md): 00000000-0000-4000-8000-0000000000NN, where NN
 * is the P2 id. Every module's mock data uses these, so mock and real data line up (a mock course
 * owned by trainer1 is owned by the real trainer1 too). No emails or passwords here: this file is
 * safe in a production build.
 *   01–02 ADMIN, 03–07 TRAINER, 08–25 LEARNER (active), 26–27 LEARNER (inactive)
 */

/** The seed UUID for P2 id `n` (1–27). */
export function seedUserId(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

export const ADMIN1_ID = seedUserId(1);
export const ADMIN2_ID = seedUserId(2);
export const TRAINER1_ID = seedUserId(3);
export const TRAINER2_ID = seedUserId(4);
export const TRAINER3_ID = seedUserId(5);
export const LEARNER1_ID = seedUserId(8);
export const LEARNER2_ID = seedUserId(9);
