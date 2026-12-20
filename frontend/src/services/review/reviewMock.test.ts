// The in-memory review-service and the VITE_MOCK_REVIEW switch.
import { reviewApi, reviewService } from '../reviewService';
import { resetReviewMock, reviewMock } from './reviewMock';

let mockReview = true;
jest.mock('../env', () => ({
  __esModule: true,
  API_BASE_URL: 'http://localhost:8080',
  get MOCK_REVIEW() {
    return mockReview;
  },
}));

const request = { rating: 4, reviewText: 'Good course with clear examples.' };

describe('reviewMock', () => {
  beforeEach(() => resetReviewMock());
  afterEach(() => {
    jest.restoreAllMocks();
    mockReview = true;
  });

  test('lists the completed enrolments (copies)', async () => {
    const enrolments = await reviewMock.getCompletedEnrolments();
    expect(enrolments.map((item) => item.id)).toEqual(['101', '102']);
    enrolments[0].courseTitle = 'changed';
    expect((await reviewMock.getCompletedEnrolments())[0].courseTitle).toBe('Java Fundamentals');
  });

  test('creates a review that shows up first in the list and in the summary', async () => {
    await reviewMock.create('101', { ...request, whatHelpedMost: 'Labs' });
    const page = await reviewMock.listForCourse('1');
    expect(page).toMatchObject({ page: 0, size: 5, totalElements: 3, totalPages: 1 });
    expect(page.content[0]).toMatchObject({
      rating: 4,
      whatHelpedMost: 'Labs',
      whatCouldImprove: null,
    });
    expect(page.content[0]).not.toHaveProperty('hidden');
    await expect(reviewMock.getSummary('1')).resolves.toEqual({
      courseId: '1',
      reviewCount: 3,
      averageRating: 4.3,
    });
  });

  test('one review per enrolment: 409 REVIEW_EXISTS', async () => {
    await reviewMock.create('102', request);
    await expect(reviewMock.create('102', request)).rejects.toMatchObject({
      status: 409,
      code: 'REVIEW_EXISTS',
    });
  });

  test.each([0, 6, 2.5])('rating %p is a 400 on the rating field', async (rating) => {
    await expect(reviewMock.create('101', { ...request, rating })).rejects.toMatchObject({
      status: 400,
      fieldErrors: { rating: 'Rating must be between 1 and 5' },
    });
  });

  test('404 for an unknown enrolment or review', async () => {
    await expect(reviewMock.create('999', request)).rejects.toMatchObject({ status: 404 });
    await expect(reviewMock.hide('999')).rejects.toMatchObject({
      status: 404,
      path: '/api/v1/reviews/999',
    });
  });

  test('hidden reviews leave the list and the summary; no reviews = no average', async () => {
    await reviewMock.hide('3');
    await expect(reviewMock.listForCourse('2')).resolves.toMatchObject({ totalElements: 0 });
    await expect(reviewMock.getSummary('2')).resolves.toEqual({
      courseId: '2',
      reviewCount: 0,
      averageRating: null,
    });
  });

  test('moderation course list includes hidden reviews and updated counts', async () => {
    await reviewMock.hide('3');
    await reviewMock.create('101', request);
    await expect(reviewMock.listReviewedCourses()).resolves.toEqual([
      { courseId: '1', courseTitle: 'Java Fundamentals', reviewCount: 3 },
      { courseId: '2', courseTitle: 'React Development', reviewCount: 1 },
    ]);
  });

  test('admin lists and restores hidden reviews', async () => {
    await reviewMock.hide('3');
    expect((await reviewMock.listForModeration('2')).content[0].moderationStatus).toBe('HIDDEN');
    await reviewMock.restore('3');
    expect((await reviewMock.listForCourse('2')).content[0].moderationStatus).toBe('VISIBLE');
    await expect(reviewMock.restore('999')).rejects.toMatchObject({ status: 404 });
  });

  test('pages of five, newest first', async () => {
    const second = await reviewMock.listForCourse('1', 1);
    expect(second).toMatchObject({ content: [], page: 1, totalElements: 2 });
    const first = await reviewMock.listForCourse('1');
    expect(first.content.map((review) => review.id)).toEqual(['2', '1']);
  });

  test('reviewService uses the mock when MOCK_REVIEW is true and reviewApi otherwise', async () => {
    const calls = [
      ['getCompletedEnrolments', []],
      ['create', ['101', request]],
      ['listForCourse', ['1', 0]],
      ['getSummary', ['1']],
      ['hide', ['1']],
      ['restore', ['1']],
      ['listReviewedCourses', []],
      ['listForModeration', ['1', 0]],
    ] as const;
    for (const [method, args] of calls) {
      const mock = jest.spyOn(reviewMock, method).mockResolvedValue(undefined as never);
      const api = jest.spyOn(reviewApi, method).mockResolvedValue(undefined as never);
      const call = reviewService[method] as (...params: unknown[]) => Promise<unknown>;

      mockReview = true;
      await call(...args);
      mockReview = false;
      await call(...args);
      expect(mock).toHaveBeenCalledTimes(1);
      expect(api).toHaveBeenCalledTimes(1);
      expect(api).toHaveBeenCalledWith(...args);
    }
  });
});
