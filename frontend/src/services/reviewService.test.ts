import { apiClient } from '../api/client';
import { reviewApi as reviewService } from './reviewService';

jest.mock('../api/client', () => ({
  apiClient: { get: jest.fn(), post: jest.fn(), patch: jest.fn() },
}));

const courseId = '00000000-0000-4000-8000-000000000101';
const enrolmentId = '00000000-0000-4000-8000-000000000001';
const reviewId = '00000000-0000-4000-8000-000000000007';

beforeEach(() => {
  jest.resetAllMocks();
});

test('loads eligible enrolments and their actual course titles', async () => {
  jest.mocked(apiClient.get)
    .mockResolvedValueOnce({ data: [{ id: enrolmentId, courseId }] })
    .mockResolvedValueOnce({ data: { title: 'Data Analytics' } });
  await expect(reviewService.getCompletedEnrolments()).resolves.toEqual([
    { id: enrolmentId, courseId, status: 'COMPLETED', courseTitle: 'Data Analytics' },
  ]);
  expect(apiClient.get).toHaveBeenCalledWith('/review/eligible-enrolments');
  expect(apiClient.get).toHaveBeenCalledWith(`/courses/${courseId}`);
});

test.each([{}, null])('keeps eligible enrolment when course title is unavailable (%p)', async (result) => {
  const get = jest.mocked(apiClient.get).mockResolvedValueOnce({ data: [{ id: enrolmentId, courseId }] });
  if (result === null) get.mockRejectedValueOnce(new Error('Course unavailable'));
  else get.mockResolvedValueOnce({ data: result });
  await expect(reviewService.getCompletedEnrolments()).resolves.toEqual([
    { id: enrolmentId, courseId, status: 'COMPLETED' },
  ]);
});

test('submits comment payload with a UUID and preserves both answers', async () => {
  await reviewService.create(enrolmentId, { rating: 4, reviewText: 'Helpful',
    whatHelpedMost: 'Labs', whatCouldImprove: 'Examples' });
  expect(apiClient.post).toHaveBeenCalledWith(`/enrolments/${enrolmentId}/reviews`, {
    rating: 4, comment: 'What helped most: Labs\n\nWhat could improve: Examples',
  });
  await reviewService.create(enrolmentId, { rating: 5, reviewText: 'Helpful' });
  expect(apiClient.post).toHaveBeenLastCalledWith(`/enrolments/${enrolmentId}/reviews`, {
    rating: 5, comment: 'Helpful',
  });
});

test('maps and paginates the real visible review list', async () => {
  const data = [{ id: reviewId, courseId, rating: 4, comment: 'Helpful',
    createdAt: '2026-12-05T01:00:00Z', moderationStatus: 'VISIBLE' }];
  jest.mocked(apiClient.get).mockResolvedValue({ data });
  await expect(reviewService.listForCourse(courseId)).resolves.toMatchObject({
    content: [{ id: reviewId, rating: 4, reviewText: 'Helpful', completionVerified: true }],
    page: 0, totalElements: 1, totalPages: 1,
  });
  await expect(reviewService.listForCourse(courseId, 1)).resolves.toMatchObject({ content: [] });
  expect(apiClient.get).toHaveBeenCalledWith(`/review/courses/${courseId}/reviews`);
});

test('loads hidden reviews as admin and gets the real summary', async () => {
  jest.mocked(apiClient.get)
    .mockResolvedValueOnce({ data: [{ id: reviewId, courseId, rating: 4, comment: 'Helpful',
      createdAt: '2026-12-05T01:00:00Z', moderationStatus: 'HIDDEN' }] })
    .mockResolvedValueOnce({ data: { courseId, reviewCount: 0, averageRating: null } });
  await expect(reviewService.listForModeration(courseId)).resolves.toMatchObject({
    content: [{ moderationStatus: 'HIDDEN' }],
  });
  expect(apiClient.get).toHaveBeenCalledWith('/admin/reviews', { params: { courseId } });
  await expect(reviewService.getSummary(courseId)).resolves.toEqual({ courseId, reviewCount: 0, averageRating: null });
  expect(apiClient.get).toHaveBeenCalledWith(`/courses/${courseId}/rating`);
});

test('loads only reviewed courses, resolves names and retains unavailable courses', async () => {
  const secondCourse = '00000000-0000-4000-8000-000000000102';
  const thirdCourse = '00000000-0000-4000-8000-000000000103';
  jest.mocked(apiClient.get)
    .mockResolvedValueOnce({ data: [
      { courseId, reviewCount: 2 },
      { courseId: secondCourse, reviewCount: 1 },
      { courseId: thirdCourse, reviewCount: 1 },
    ] })
    .mockResolvedValueOnce({ data: { title: 'Java Fundamentals' } })
    .mockRejectedValueOnce(new Error('Course unavailable'))
    .mockResolvedValueOnce({ data: { title: '' } });
  await expect(reviewService.listReviewedCourses()).resolves.toEqual([
    { courseId: secondCourse, courseTitle: 'Course ' + secondCourse, reviewCount: 1 },
    { courseId: thirdCourse, courseTitle: 'Course ' + thirdCourse, reviewCount: 1 },
    { courseId, courseTitle: 'Java Fundamentals', reviewCount: 2 },
  ]);
  expect(apiClient.get).toHaveBeenCalledWith('/admin/reviews/courses');
  expect(apiClient.get).toHaveBeenCalledWith('/courses/' + courseId);
});

test('moderates by PATCH rather than DELETE', async () => {
  await reviewService.hide(reviewId);
  expect(apiClient.patch).toHaveBeenCalledWith(`/admin/reviews/${reviewId}/moderation`, { status: 'HIDDEN' });
  await reviewService.restore(reviewId);
  expect(apiClient.patch).toHaveBeenLastCalledWith(`/admin/reviews/${reviewId}/moderation`, { status: 'VISIBLE' });
});
