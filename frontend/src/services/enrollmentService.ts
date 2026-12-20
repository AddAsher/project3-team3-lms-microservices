import { getPublishedCourseById } from './courseCatalogue';
import { apiClient } from '../api/client';
import { MOCK_ENROLMENT } from './env';
import type { Enrollment } from '../types/enrollment';

const STORAGE_KEY = 'lms-enrollments';
const DEMO_ENROLLMENTS: Enrollment[] = [
  {
    id: 1,
    learnerId: '00000000-0000-4000-8000-000000000008',
    courseId: 1,
    status: 'ENROLLED',
    lastEnrolledAt: '2026-11-24T10:00:00.000Z',
  },
];

export class EnrollmentServiceError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status: number, code: string) {
    super(message);
    this.name = 'EnrollmentServiceError';
    this.status = status;
    this.code = code;
  }
}

function readMockEnrollments(): Enrollment[] {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved === null) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(DEMO_ENROLLMENTS));
    return [...DEMO_ENROLLMENTS];
  }

  const parsed: unknown = JSON.parse(saved);
  if (!Array.isArray(parsed) || !parsed.every(isEnrollment)) {
    throw new Error('Saved enrollment data is invalid.');
  }
  return parsed;
}

function isEnrollment(value: unknown): value is Enrollment {
  if (typeof value !== 'object' || value === null) return false;
  const enrollment = value as Partial<Enrollment>;
  return (
    typeof enrollment.id === 'number' &&
    typeof enrollment.learnerId === 'string' &&
    typeof enrollment.courseId === 'number' &&
    typeof enrollment.lastEnrolledAt === 'string' &&
    ['ENROLLED', 'UNENROLLED', 'COMPLETED'].includes(enrollment.status ?? '')
  );
}

function saveMockEnrollments(enrollments: Enrollment[]): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(enrollments));
}

function mockEnroll(learnerId: string, courseId: number): Enrollment {
  const course = getPublishedCourseById(courseId);
  if (!course) {
    throw new EnrollmentServiceError(
      'Enrollment is only available for published courses.',
      400,
      'COURSE_NOT_PUBLISHED',
    );
  }

  const enrollments = readMockEnrollments();
  const current = enrollments.find(
    (enrollment) => enrollment.learnerId === learnerId && enrollment.courseId === courseId,
  );
  if (current?.status === 'ENROLLED' || current?.status === 'COMPLETED') {
    throw new EnrollmentServiceError(
      'You are already enrolled in this course.',
      409,
      'DUPLICATE_ENROLLMENT',
    );
  }

  const now = new Date().toISOString();
  if (current) {
    current.status = 'ENROLLED';
    current.lastEnrolledAt = now;
    saveMockEnrollments(enrollments);
    return current;
  }

  const created: Enrollment = {
    id: enrollments.reduce((maximum, enrollment) => Math.max(maximum, enrollment.id), 0) + 1,
    learnerId,
    courseId,
    status: 'ENROLLED',
    lastEnrolledAt: now,
  };
  enrollments.push(created);
  saveMockEnrollments(enrollments);
  return created;
}

export const enrollmentService = {
  async listMyEnrollments(learnerId: string): Promise<Enrollment[]> {
    if (!MOCK_ENROLMENT) {
      return (await apiClient.get<Enrollment[]>('/enrollments')).data;
    }
    return readMockEnrollments().filter((enrollment) => enrollment.learnerId === learnerId);
  },

  async enroll(courseId: number, learnerId: string): Promise<Enrollment> {
    if (!MOCK_ENROLMENT) {
      return (await apiClient.post<Enrollment>(`/courses/${courseId}/enrollments`)).data;
    }
    return mockEnroll(learnerId, courseId);
  },

  async unenroll(enrollmentId: number, learnerId: string): Promise<Enrollment> {
    if (!MOCK_ENROLMENT) {
      return (await apiClient.delete<Enrollment>(`/enrollments/${enrollmentId}`)).data;
    }

    const enrollments = readMockEnrollments();
    const enrollment = enrollments.find(
      (item) => item.id === enrollmentId && item.learnerId === learnerId,
    );
    if (!enrollment) {
      throw new EnrollmentServiceError('Enrollment was not found.', 404, 'ENROLLMENT_NOT_FOUND');
    }
    if (enrollment.status !== 'ENROLLED') {
      throw new EnrollmentServiceError(
        'Only an active enrollment can be ended.',
        409,
        'INVALID_ENROLLMENT_STATE',
      );
    }

    enrollment.status = 'UNENROLLED';
    saveMockEnrollments(enrollments);
    return enrollment;
  },

  async hasActiveEnrollment(learnerId: string, courseId: number): Promise<boolean> {
    const enrollments = await this.listMyEnrollments(learnerId);
    return enrollments.some(
      (enrollment) => enrollment.courseId === courseId && enrollment.status === 'ENROLLED',
    );
  },

  async hasCourseAccess(learnerId: string, courseId: number): Promise<boolean> {
    const enrollments = await this.listMyEnrollments(learnerId);
    return enrollments.some(
      (enrollment) =>
        enrollment.courseId === courseId &&
        (enrollment.status === 'ENROLLED' || enrollment.status === 'COMPLETED'),
    );
  },
};
