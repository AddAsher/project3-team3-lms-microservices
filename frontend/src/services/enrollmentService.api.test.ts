jest.mock('./env', () => ({
  MOCK_IDENTITY: true,
  MOCK_COURSE: false,
  MOCK_CONTENT: false,
  MOCK_ENROLMENT: false,
  MOCK_REVIEW: false,
  MOCK_NOTIFICATION: false,
}));

import { apiClient } from '../api/client';
import { createApiError } from '../api/errors';
import { enrollmentService } from './enrollmentService';
import type { Enrollment } from '../types/enrollment';

describe('enrollmentService API mode', () => {
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  test('lists, checks, requests, and ends enrollments through the M4 API', async () => {
    const courseId = 'c8c0b21c-c7bc-4b67-8f5c-b93d432aef61';
    const learnerId = '00000000-0000-4000-8000-000000000008';
    const apiEnrollment = {
      id: 'd8f81a38-6948-4cf5-b85f-188cb0b0c1a6',
      learnerId,
      courseId,
      status: 'PENDING',
      requestedAt: '2026-11-24T10:00:00.000Z',
    };
    const enrollment: Enrollment = {
      id: apiEnrollment.id,
      learnerId,
      courseId,
      status: 'PENDING',
      lastEnrolledAt: apiEnrollment.requestedAt,
    };
    const get = jest.spyOn(apiClient, 'get').mockResolvedValue({ data: [apiEnrollment] });
    get
      .mockResolvedValueOnce({ data: [apiEnrollment] })
      .mockResolvedValueOnce({ data: apiEnrollment })
      .mockResolvedValueOnce({ data: apiEnrollment });
    const post = jest.spyOn(apiClient, 'post').mockResolvedValue({ data: apiEnrollment });
    const remove = jest.spyOn(apiClient, 'delete').mockResolvedValue({ data: apiEnrollment });

    await expect(enrollmentService.listMyEnrollments(learnerId)).resolves.toEqual([enrollment]);
    await expect(enrollmentService.getCurrentEnrollment(courseId, learnerId)).resolves.toEqual(enrollment);
    await expect(enrollmentService.getEnrollment(apiEnrollment.id, learnerId)).resolves.toEqual(enrollment);
    await expect(enrollmentService.enroll(courseId, learnerId)).resolves.toEqual(enrollment);
    await expect(enrollmentService.unenroll(apiEnrollment.id, learnerId)).resolves.toEqual(enrollment);

    expect(get.mock.calls.map(([url]) => url)).toEqual([
      '/enrolments/me',
      `/courses/${courseId}/enrolments/me`,
      `/enrolments/${apiEnrollment.id}`,
    ]);
    expect(post).toHaveBeenCalledWith(`/courses/${courseId}/enrolments`);
    expect(remove).toHaveBeenCalledWith(`/enrolments/${apiEnrollment.id}`);
  });

  test('polls pending enrollment state until the backend confirms it', async () => {
    jest.useFakeTimers();
    const courseId = 'c8c0b21c-c7bc-4b67-8f5c-b93d432aef61';
    const learnerId = '00000000-0000-4000-8000-000000000008';
    jest.spyOn(apiClient, 'get').mockResolvedValue({
      data: {
        id: 'd8f81a38-6948-4cf5-b85f-188cb0b0c1a6',
        learnerId,
        courseId,
        status: 'CONFIRMED',
        requestedAt: '2026-11-24T10:00:00.000Z',
      },
    });
    const pending: Enrollment = {
      id: 'd8f81a38-6948-4cf5-b85f-188cb0b0c1a6',
      learnerId,
      courseId,
      status: 'PENDING',
      lastEnrolledAt: '2026-11-24T10:00:00.000Z',
    };
    const onStatus = jest.fn();

    const polling = enrollmentService.pollPendingEnrollment(pending, onStatus);
    await jest.advanceTimersByTimeAsync(1500);

    await expect(polling).resolves.toMatchObject({ status: 'CONFIRMED' });
    expect(onStatus).toHaveBeenCalledWith(expect.objectContaining({ status: 'CONFIRMED' }));
    expect(apiClient.get).toHaveBeenCalledWith(`/enrolments/${pending.id}`);
    jest.useRealTimers();
  });

  test('treats a 404 current-course enrollment as no enrollment', async () => {
    const courseId = 'c8c0b21c-c7bc-4b67-8f5c-b93d432aef61';
    jest.spyOn(apiClient, 'get').mockRejectedValue(
      createApiError(404, 'NOT_FOUND', 'No enrollment exists for this course.', `/courses/${courseId}/enrolments/me`),
    );

    await expect(
      enrollmentService.getCurrentEnrollment(courseId, '00000000-0000-4000-8000-000000000008'),
    ).resolves.toBeUndefined();
  });

  test('resolves a demo course to its published backend UUID before requesting enrollment', async () => {
    const courseId = 'c8c0b21c-c7bc-4b67-8f5c-b93d432aef61';
    const learnerId = '00000000-0000-4000-8000-000000000008';
    const get = jest.spyOn(apiClient, 'get').mockResolvedValue({
      data: { content: [{ id: courseId, title: 'Java Fundamentals' }] },
    });
    const post = jest.spyOn(apiClient, 'post').mockResolvedValue({
      data: {
        id: 'd8f81a38-6948-4cf5-b85f-188cb0b0c1a6',
        learnerId,
        courseId,
        status: 'PENDING',
        requestedAt: '2026-11-24T10:00:00.000Z',
      },
    });

    await expect(enrollmentService.enroll(1, learnerId)).resolves.toMatchObject({
      courseId,
      status: 'PENDING',
    });

    expect(get).toHaveBeenCalledWith('/courses', {
      params: { q: 'Java Fundamentals', page: 0, size: 100 },
    });
    expect(post).toHaveBeenCalledWith(`/courses/${courseId}/enrolments`);
  });
});
