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

describe('enrollmentService API mode', () => {
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
    localStorage.clear();
  });

  test('requests an enrolment and polls its UUID until a terminal status', async () => {
    jest.useFakeTimers();
    const courseId = 'c8c0b21c-c7bc-4b67-8f5c-b93d432aef61';
    const enrolmentId = 'd8f81a38-6948-4cf5-b85f-188cb0b0c1a6';
    const learnerId = '00000000-0000-4000-8000-000000000008';
    const pending = {
      id: enrolmentId,
      learnerId,
      courseId,
      status: 'PENDING',
      requestedAt: '2026-11-24T10:00:00.000Z',
    };
    const confirmed = { ...pending, status: 'CONFIRMED' };
    const post = jest.spyOn(apiClient, 'post').mockResolvedValue({ data: pending });
    const get = jest
      .spyOn(apiClient, 'get')
      .mockResolvedValueOnce({ data: pending })
      .mockResolvedValueOnce({ data: confirmed });
    const onStatus = jest.fn();

    const result = enrollmentService.enroll(courseId, learnerId, onStatus);
    await jest.advanceTimersByTimeAsync(2000);

    await expect(result).resolves.toMatchObject({
      id: enrolmentId,
      courseId,
      status: 'CONFIRMED',
    });
    expect(post).toHaveBeenCalledWith(`/courses/${courseId}/enrolments`);
    expect(get).toHaveBeenCalledWith(`/enrolments/${enrolmentId}`);
    expect(get).toHaveBeenCalledTimes(2);
    expect(onStatus.mock.calls.map(([row]) => row.status)).toEqual([
      'PENDING',
      'PENDING',
      'CONFIRMED',
    ]);
  });

  test('returns PENDING after the documented polling window expires', async () => {
    jest.useFakeTimers();
    const pending = {
      id: 'd8f81a38-6948-4cf5-b85f-188cb0b0c1a6',
      learnerId: '00000000-0000-4000-8000-000000000008',
      courseId: 'c8c0b21c-c7bc-4b67-8f5c-b93d432aef61',
      status: 'PENDING',
      requestedAt: '2026-11-24T10:00:00.000Z',
    };
    const get = jest.spyOn(apiClient, 'get').mockResolvedValue({ data: pending });
    jest.spyOn(apiClient, 'post').mockResolvedValue({ data: pending });

    const result = enrollmentService.enroll(pending.courseId, pending.learnerId);
    await jest.advanceTimersByTimeAsync(15_000);

    await expect(result).resolves.toMatchObject({ status: 'PENDING' });
    expect(get).toHaveBeenCalledTimes(15);
  });

  test('resumes polling from the current course enrolment after a timeout', async () => {
    jest.useFakeTimers();
    const courseId = 'c8c0b21c-c7bc-4b67-8f5c-b93d432aef61';
    const pending = {
      id: 'd8f81a38-6948-4cf5-b85f-188cb0b0c1a6',
      learnerId: '00000000-0000-4000-8000-000000000008',
      courseId,
      status: 'PENDING',
      requestedAt: '2026-11-24T10:00:00.000Z',
    };
    const confirmed = { ...pending, status: 'CONFIRMED' };
    const get = jest
      .spyOn(apiClient, 'get')
      .mockResolvedValueOnce({ data: pending })
      .mockResolvedValueOnce({ data: confirmed });
    const onStatus = jest.fn();

    const result = enrollmentService.pollCurrentEnrollment(courseId, pending.learnerId, onStatus);
    await jest.advanceTimersByTimeAsync(1000);

    await expect(result).resolves.toMatchObject({ status: 'CONFIRMED' });
    expect(get).toHaveBeenNthCalledWith(1, `/courses/${courseId}/enrolments/me`);
    expect(get).toHaveBeenNthCalledWith(2, `/enrolments/${pending.id}`);
    expect(onStatus.mock.calls.map(([row]) => row.status)).toEqual(['PENDING', 'CONFIRMED']);
  });

  test('keeps the aggregate enrolment list mock-only because the API has no list endpoint', async () => {
    const get = jest.spyOn(apiClient, 'get').mockResolvedValue({ data: [] });
    const list = await enrollmentService.listMyEnrollments('00000000-0000-4000-8000-000000000008');

    expect(list).toHaveLength(1);
    expect(get).not.toHaveBeenCalled();
  });

  test('loads the current learner enrolment for a course and treats 404 as no enrolment', async () => {
    const courseId = 'c8c0b21c-c7bc-4b67-8f5c-b93d432aef61';
    const enrolmentId = 'd8f81a38-6948-4cf5-b85f-188cb0b0c1a6';
    const get = jest
      .spyOn(apiClient, 'get')
      .mockResolvedValueOnce({
        data: {
          id: enrolmentId,
          learnerId: '00000000-0000-4000-8000-000000000008',
          courseId,
          status: 'CONFIRMED',
          requestedAt: '2026-11-24T10:00:00.000Z',
        },
      })
      .mockRejectedValueOnce(
        createApiError(404, 'NOT_FOUND', 'No enrolment exists for this course', ''),
      );

    await expect(
      enrollmentService.getCurrentEnrollment(courseId, '00000000-0000-4000-8000-000000000008'),
    ).resolves.toMatchObject({ id: enrolmentId, courseId, status: 'CONFIRMED' });
    await expect(
      enrollmentService.getCurrentEnrollment(courseId, 'learner'),
    ).resolves.toBeUndefined();
    expect(get).toHaveBeenNthCalledWith(1, `/courses/${courseId}/enrolments/me`);
    expect(get).toHaveBeenNthCalledWith(2, `/courses/${courseId}/enrolments/me`);
  });

  test('does not call an unsupported unenrolment endpoint', async () => {
    const remove = jest.spyOn(apiClient, 'delete');
    await expect(
      enrollmentService.unenroll('d8f81a38-6948-4cf5-b85f-188cb0b0c1a6', 'learner'),
    ).rejects.toThrow('Unenrolment is not available');
    expect(remove).not.toHaveBeenCalled();
  });
});
