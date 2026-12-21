export type EnrollmentStatus =
  | 'PENDING'
  | 'CONFIRMED'
  | 'REJECTED'
  | 'WITHDRAWN'
  | 'ENROLLED'
  | 'UNENROLLED'
  | 'COMPLETED';

export interface Enrollment {
  id: number | string;
  learnerId: string;
  courseId: number | string;
  status: EnrollmentStatus;
  lastEnrolledAt: string;
}
