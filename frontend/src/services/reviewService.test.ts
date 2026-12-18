import { apiClient } from '../api/client';
import { reviewApi as reviewService } from './reviewService';

jest.mock('../api/client', () => ({
  apiClient: {
    get: jest.fn(),
    post: jest.fn(),
    delete: jest.fn(),
  },
}));

beforeEach(() => {
  jest.resetAllMocks();
});

test('loads completed enrollments', async () => {
  jest.mocked(apiClient.get).mockResolvedValue({
    data: [
      { id: 1, courseId: 101, status: 'COMPLETED' },
      { id: 2, courseId: 102, status: 'ENROLLED' },
    ],
  });

  await expect(reviewService.getCompletedEnrolments()).resolves.toEqual([
    { id: 1, courseId: 101, status: 'COMPLETED' },
  ]);

  expect(apiClient.get).toHaveBeenCalledWith('/enrolments');
});

test('submits a review using its enrollment ID', async () => {
  const request = {
    rating: 4,
    reviewText: 'Helpful examples.',
  };

  jest.mocked(apiClient.post).mockResolvedValue({ data: { id: 1 } });

  await reviewService.create(1, request);

  expect(apiClient.post).toHaveBeenCalledWith('/enrolments/1/reviews', request);
});

test('loads a page of course reviews', async () => {
  const page = {
    content: [
      {
        id: 7,
        rating: 4,
        reviewText: 'Helpful examples.',
        createdAt: '2026-12-05T01:00:00',
      },
    ],
    page: 0,
    size: 5,
    totalElements: 1,
    totalPages: 1,
  };

  jest.mocked(apiClient.get).mockResolvedValue({ data: page });

  await expect(reviewService.listForCourse(101, 0)).resolves.toEqual(page);

  expect(apiClient.get).toHaveBeenCalledWith('/courses/101/reviews', {
    params: { page: 0, size: 5 },
  });
});

test('loads the course rating summary', async () => {
  const summary = {
    courseId: 101,
    reviewCount: 2,
    averageRating: 4.5,
  };

  jest.mocked(apiClient.get).mockResolvedValue({ data: summary });

  await expect(reviewService.getSummary(101)).resolves.toEqual(summary);

  expect(apiClient.get).toHaveBeenCalledWith('/courses/101/reviews/summary');
});

test('hides a review', async () => {
  jest.mocked(apiClient.delete).mockResolvedValue({ data: undefined });

  await reviewService.hide(7);

  expect(apiClient.delete).toHaveBeenCalledWith('/reviews/7');
});
test('loads the actual title of each completed course', async () => {
  jest
    .mocked(apiClient.get)
    .mockResolvedValueOnce({ data: [{ id: 7, courseId: 13, status: 'COMPLETED' }] })
    .mockResolvedValueOnce({ data: { id: 13, title: 'Data Analytics' } });
  await expect(reviewService.getCompletedEnrolments()).resolves.toEqual([
    { id: 7, courseId: 13, status: 'COMPLETED', courseTitle: 'Data Analytics' },
  ]);
  expect(apiClient.get).toHaveBeenCalledWith('/courses/13');
});

test('keeps a completed enrollment when its course title cannot be loaded', async () => {
  jest
    .mocked(apiClient.get)
    .mockResolvedValueOnce({ data: [{ id: 7, courseId: 13, status: 'COMPLETED' }] })
    .mockRejectedValueOnce(new Error('Course unavailable'));
  await expect(reviewService.getCompletedEnrolments()).resolves.toEqual([
    { id: 7, courseId: 13, status: 'COMPLETED' },
  ]);
});
