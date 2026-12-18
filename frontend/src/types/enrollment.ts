export type EnrollmentStatus = 'ENROLLED' | 'UNENROLLED' | 'COMPLETED';

export interface Enrollment {
  id: number;
  learnerId: string;
  courseId: number;
  status: EnrollmentStatus;
  lastEnrolledAt: string;
}
