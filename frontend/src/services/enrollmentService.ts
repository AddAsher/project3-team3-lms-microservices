import { getPublishedCourseById } from './courseCatalogue';
import { apiClient } from '../api/client';
import { isApiError } from '../api/errors';
import { isBackendCourseUuid, resolveBackendCourseId } from './courseIdResolver';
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
    (typeof enrollment.id === 'number' || typeof enrollment.id === 'string') &&
    typeof enrollment.learnerId === 'string' &&
    (typeof enrollment.courseId === 'number' || typeof enrollment.courseId === 'string') &&
    typeof enrollment.lastEnrolledAt === 'string' &&
    ['PENDING', 'CONFIRMED', 'REJECTED', 'WITHDRAWN', 'ENROLLED', 'UNENROLLED', 'COMPLETED'].includes(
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
    id: enrollments.reduce((maximum, enrollment) => Math.max(maximum, Number(enrollment.id)), 0) + 1,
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
      try {
        const { data } = await apiClient.get<ApiEnrolment[]>('/enrolments/me');
        return data.map(fromApiEnrolment);
      } catch (error) {
        if (isApiError(error) && error.status !== 0 && error.status !== 404) throw error;
        const { data } = await apiClient.get<Enrollment[]>('/enrollments');
        return data.filter((enrollment) => enrollment.learnerId === learnerId);
      }
    }
    return readMockEnrollments().filter((enrollment) => enrollment.learnerId === learnerId);
  },

  async getCourseSummary(courseId: string): Promise<{ id: string; title: string }> {
    return (
      await apiClient.get<{ id: string; title: string }>(
        `/courses/${encodeURIComponent(courseId)}`,
      )
    ).data;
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
    const backendCourseId = await resolveBackendCourseId(courseId, courseTitle);
    if (!isBackendCourseUuid(backendCourseId)) {
      const enrollments = await this.listMyEnrollments(learnerId);
      return enrollments.find((enrollment) => String(enrollment.courseId) === backendCourseId);
    }
    try {
      const { data } = await apiClient.get<ApiEnrolment>(
        `/courses/${encodeURIComponent(backendCourseId)}/enrolments/me`,
      );
      return fromApiEnrolment(data);
    } catch (error) {
      if (isApiError(error) && error.status === 404) return undefined;
      throw error;
    }
  },

  async getEnrollment(enrollmentId: number | string, learnerId: string): Promise<Enrollment> {
    if (MOCK_ENROLMENT) {
      const current = (await this.listMyEnrollments(learnerId)).find(
        (enrollment) => String(enrollment.id) === String(enrollmentId),
      );
      if (!current) throw new EnrollmentServiceError('Enrollment was not found.', 404, 'NOT_FOUND');
      return current;
    }
    if (!isBackendCourseUuid(enrollmentId)) {
      const { data } = await apiClient.get<Enrollment>(`/enrollments/${encodeURIComponent(String(enrollmentId))}`);
      return data;
    }
    const { data } = await apiClient.get<ApiEnrolment>(
      `/enrolments/${encodeURIComponent(String(enrollmentId))}`,
    );
    return fromApiEnrolment(data);
  },

  async enroll(courseId: number | string, learnerId: string, courseTitle?: string): Promise<Enrollment> {
    if (!MOCK_ENROLMENT) {
      const backendCourseId = await resolveBackendCourseId(courseId, courseTitle);
      if (!isBackendCourseUuid(backendCourseId)) {
        return (await apiClient.post<Enrollment>(`/courses/${encodeURIComponent(backendCourseId)}/enrollments`)).data;
      }
      const { data } = await apiClient.post<ApiEnrolment>(`/courses/${backendCourseId}/enrolments`);
      return fromApiEnrolment(data);
    }
    return mockEnroll(learnerId, Number(courseId));
  },

  async pollPendingEnrollment(
    enrollment: Enrollment,
    onStatus?: (updated: Enrollment) => void,
  ): Promise<Enrollment> {
    let current = enrollment;
    for (let attempt = 0; attempt < 10 && current.status === 'PENDING'; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      try {
        const updated = await this.getEnrollment(current.id, current.learnerId);
        current = updated;
        onStatus?.(current);
      } catch {
        return current;
      }
    }
    return current;
  },

  async unenroll(enrollmentId: number | string, learnerId: string): Promise<Enrollment> {
    if (!MOCK_ENROLMENT) {
      if (!isBackendCourseUuid(enrollmentId)) {
        return (await apiClient.delete<Enrollment>(`/enrollments/${encodeURIComponent(String(enrollmentId))}`)).data;
      }
      const { data } = await apiClient.delete<ApiEnrolment>(`/enrolments/${encodeURIComponent(String(enrollmentId))}`);
      return fromApiEnrolment(data);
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

  async hasActiveEnrollment(learnerId: string, courseId: number): Promise<boolean> {
    const enrollments = await this.listMyEnrollments(learnerId);
    return enrollments.some(
      (enrollment) =>
        String(enrollment.courseId) === String(courseId) &&
        ['ENROLLED', 'CONFIRMED'].includes(enrollment.status),
    );
  },

  async hasCourseAccess(learnerId: string, courseId: number): Promise<boolean> {
    const enrollments = await this.listMyEnrollments(learnerId);
    return enrollments.some(
      (enrollment) =>
        String(enrollment.courseId) === String(courseId) &&
        ['ENROLLED', 'CONFIRMED', 'COMPLETED'].includes(enrollment.status),
    );
  },
};

type ApiEnrolment = {
  id: string;
  learnerId: string;
  courseId: string;
  status: 'PENDING' | 'CONFIRMED' | 'REJECTED' | 'COMPLETED' | 'WITHDRAWN';
  rejectionReason?: string | null;
  requestedAt?: string;
  lastEnrolledAt?: string;
  decidedAt?: string | null;
  completedAt?: string | null;
};

function fromApiEnrolment(enrolment: ApiEnrolment): Enrollment {
  return {
    id: enrolment.id,
    learnerId: enrolment.learnerId,
    courseId: enrolment.courseId,
    status: enrolment.status === 'WITHDRAWN' ? 'UNENROLLED' : enrolment.status,
    lastEnrolledAt: enrolment.requestedAt ?? enrolment.lastEnrolledAt ?? '',
  };
}
