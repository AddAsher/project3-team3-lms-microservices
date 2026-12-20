import { getPublishedCourseById } from './courseCatalogue';
import { apiClient } from '../api/client';
import { toApiError } from '../api/errors';
import { getBackendCourseSummary, resolveBackendCourseId } from './courseIdResolver';
import { MOCK_ENROLMENT } from './env';
import type { components } from '../api/types/enrolment-assessment-service';
import type { Enrollment } from '../types/enrollment';

type ApiEnrolment = components['schemas']['Enrolment'];

const ENROLMENT_POLL_INTERVAL_MS = 1000;
const ENROLMENT_POLL_ATTEMPTS = 15;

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
    (typeof enrollment.id === 'number' || typeof enrollment.id === 'string') &&
    typeof enrollment.learnerId === 'string' &&
    (typeof enrollment.courseId === 'number' || typeof enrollment.courseId === 'string') &&
    ['PENDING', 'CONFIRMED', 'REJECTED', 'COMPLETED', 'ENROLLED', 'UNENROLLED'].includes(
      enrollment.status ?? '',
    )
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
    id:
      enrollments.reduce(
        (maximum, enrollment) =>
          typeof enrollment.id === 'number' ? Math.max(maximum, enrollment.id) : maximum,
        0,
      ) + 1,
    learnerId,
    courseId,
    status: 'ENROLLED',
    lastEnrolledAt: now,
  };
  enrollments.push(created);
  saveMockEnrollments(enrollments);
  return created;
}

function fromApiEnrolment(enrolment: ApiEnrolment): Enrollment {
  return {
    id: enrolment.id,
    learnerId: enrolment.learnerId,
    courseId: enrolment.courseId,
    status: enrolment.status,
    lastEnrolledAt: enrolment.requestedAt,
    rejectionReason: enrolment.rejectionReason,
  };
}

function waitForNextEnrolmentPoll(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ENROLMENT_POLL_INTERVAL_MS));
}

async function pollPendingEnrolment(
  initial: Enrollment,
  onStatus?: (enrollment: Enrollment) => void,
): Promise<Enrollment> {
  let enrollment = initial;
  for (
    let attempt = 0;
    enrollment.status === 'PENDING' && attempt < ENROLMENT_POLL_ATTEMPTS;
    attempt++
  ) {
    await waitForNextEnrolmentPoll();
    const latest = await apiClient.get<ApiEnrolment>(
      `/enrolments/${encodeURIComponent(String(enrollment.id))}`,
    );
    enrollment = fromApiEnrolment(latest.data);
    onStatus?.(enrollment);
  }
  return enrollment;
}

export const enrollmentService = {
  async listMyEnrollments(learnerId: string): Promise<Enrollment[]> {
    if (!MOCK_ENROLMENT) {
      const { data } = await apiClient.get<ApiEnrolment[]>('/enrolments/me');
      return data.map(fromApiEnrolment);
    }
    return readMockEnrollments().filter((enrollment) => enrollment.learnerId === learnerId);
  },

  async getCourseSummary(courseId: string) {
    return getBackendCourseSummary(courseId);
  },

  async getCurrentEnrollment(
    courseId: number | string,
    learnerId: string,
    courseTitle?: string,
  ): Promise<Enrollment | undefined> {
    if (MOCK_ENROLMENT) {
      const enrollments = await this.listMyEnrollments(learnerId);
      return enrollments.find((enrollment) => String(enrollment.courseId) === String(courseId));
    }
    try {
      const backendCourseId = await resolveBackendCourseId(courseId, courseTitle);
      const { data } = await apiClient.get<ApiEnrolment>(
        `/courses/${encodeURIComponent(backendCourseId)}/enrolments/me`,
      );
      return fromApiEnrolment(data);
    } catch (error) {
      if (toApiError(error).status === 404) return undefined;
      throw error;
    }
  },

  async enroll(
    courseId: number | string,
    learnerId: string,
    onStatus?: (enrollment: Enrollment) => void,
    courseTitle?: string,
  ): Promise<Enrollment> {
    if (!MOCK_ENROLMENT) {
      const backendCourseId = await resolveBackendCourseId(courseId, courseTitle);
      const { data } = await apiClient.post<ApiEnrolment>(
        `/courses/${encodeURIComponent(backendCourseId)}/enrolments`,
      );
      const enrollment = fromApiEnrolment(data);
      onStatus?.(enrollment);
      return pollPendingEnrolment(enrollment, onStatus);
    }
    return mockEnroll(learnerId, Number(courseId));
  },

  async pollCurrentEnrollment(
    courseId: number | string,
    learnerId: string,
    onStatus?: (enrollment: Enrollment) => void,
    courseTitle?: string,
  ): Promise<Enrollment | undefined> {
    const enrollment = await this.getCurrentEnrollment(courseId, learnerId, courseTitle);
    if (!enrollment) return undefined;
    onStatus?.(enrollment);
    return MOCK_ENROLMENT ? enrollment : pollPendingEnrolment(enrollment, onStatus);
  },

  async unenroll(enrollmentId: number | string, learnerId: string): Promise<Enrollment> {
    if (!MOCK_ENROLMENT) {
      throw new EnrollmentServiceError(
        'Unenrolment is not available in the backend yet.',
        501,
        'UNENROLMENT_UNAVAILABLE',
      );
    }

    const enrollments = readMockEnrollments();
    const enrollment = enrollments.find(
      (item) => String(item.id) === String(enrollmentId) && item.learnerId === learnerId,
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

  async hasActiveEnrollment(learnerId: string, courseId: number | string): Promise<boolean> {
    if (!MOCK_ENROLMENT) {
      const enrollment = await this.getCurrentEnrollment(courseId, learnerId);
      return enrollment?.status === 'CONFIRMED';
    }
    const enrollments = await this.listMyEnrollments(learnerId);
    return enrollments.some(
      (enrollment) =>
        String(enrollment.courseId) === String(courseId) &&
        (enrollment.status === 'ENROLLED' || enrollment.status === 'CONFIRMED'),
    );
  },

  async hasCourseAccess(learnerId: string, courseId: number | string): Promise<boolean> {
    if (!MOCK_ENROLMENT) {
      const enrollment = await this.getCurrentEnrollment(courseId, learnerId);
      return enrollment?.status === 'CONFIRMED' || enrollment?.status === 'COMPLETED';
    }
    const enrollments = await this.listMyEnrollments(learnerId);
    return enrollments.some(
      (enrollment) =>
        String(enrollment.courseId) === String(courseId) &&
        ['ENROLLED', 'CONFIRMED', 'COMPLETED'].includes(enrollment.status),
    );
  },
};
