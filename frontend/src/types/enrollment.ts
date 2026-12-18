export type EnrollmentStatus =
  'PENDING' | 'CONFIRMED' | 'REJECTED' | 'COMPLETED' | 'ENROLLED' | 'UNENROLLED';

export interface Enrollment {
  id: number | string;
  learnerId: string;
  courseId: number | string;
  status: EnrollmentStatus;
  lastEnrolledAt?: string;
  rejectionReason?: string | null;
}
