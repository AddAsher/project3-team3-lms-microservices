export type EnrollmentStatus = 'ENROLLED' | 'UNENROLLED' | 'COMPLETED';

export interface Enrollment {
  id: number;
  learnerId: number;
  courseId: number;
  status: EnrollmentStatus;
  lastEnrolledAt: string;
}
