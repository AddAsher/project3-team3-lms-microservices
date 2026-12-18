export type Role = 'ADMIN' | 'TRAINER' | 'LEARNER';

export const ROLES: readonly Role[] = ['ADMIN', 'TRAINER', 'LEARNER'];

export interface User {
  id: number;
  firstName: string;
  lastName: string;
  email: string;
  role: Role;
  isActive: boolean;
  /** ISO-8601 timestamp, shown as "member since". Optional: not every module needs it. */
  createdAt?: string;
}
