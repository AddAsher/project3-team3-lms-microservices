jest.mock('./env', () => ({
  MOCK_IDENTITY: true,
  MOCK_COURSE: false,
  MOCK_CONTENT: false,
  MOCK_ENROLMENT: false,
  MOCK_REVIEW: false,
  MOCK_NOTIFICATION: false,
}));

import { apiClient } from '../api/client';
import { enrollmentService } from './enrollmentService';
import type { Enrollment } from '../types/enrollment';

describe('enrollmentService API mode', () => {
  afterEach(() => jest.restoreAllMocks());

  test('lists, creates, and ends enrollments through the API', async () => {
    const enrollment: Enrollment = {
      id: 5,
      learnerId: '00000000-0000-4000-8000-000000000008',
      courseId: 2,
      status: 'ENROLLED',
      lastEnrolledAt: '2026-11-24T10:00:00.000Z',
    };
    const get = jest.spyOn(apiClient, 'get').mockResolvedValue({ data: [enrollment] });
    const post = jest.spyOn(apiClient, 'post').mockResolvedValue({ data: enrollment });
    const remove = jest.spyOn(apiClient, 'delete').mockResolvedValue({ data: enrollment });

    await expect(
      enrollmentService.listMyEnrollments('00000000-0000-4000-8000-000000000008'),
    ).resolves.toEqual([enrollment]);
    await expect(
      enrollmentService.enroll(2, '00000000-0000-4000-8000-000000000008'),
    ).resolves.toEqual(enrollment);
    await expect(
      enrollmentService.unenroll(5, '00000000-0000-4000-8000-000000000008'),
    ).resolves.toEqual(enrollment);

    expect(get).toHaveBeenCalledWith('/enrollments');
    expect(post).toHaveBeenCalledWith('/courses/2/enrollments');
    expect(remove).toHaveBeenCalledWith('/enrollments/5');
  });
});
