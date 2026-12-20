import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createApiError } from '../../api/errors';
import { reviewService } from '../../services/reviewService';
import ReviewModerationPage from './ReviewModerationPage';

jest.mock('../../services/reviewService', () => ({
  reviewService: {
    listReviewedCourses: jest.fn(),
    listForModeration: jest.fn(),
    hide: jest.fn(),
    restore: jest.fn(),
  },
}));

beforeEach(() => {
  jest.resetAllMocks();
  jest.mocked(reviewService.listReviewedCourses).mockResolvedValue([
    { courseId: '101', courseTitle: 'Java Fundamentals', reviewCount: 1 },
  ]);
  jest.mocked(reviewService.hide).mockResolvedValue(undefined);
  jest.mocked(reviewService.listForModeration).mockResolvedValue({
    content: [
      {
        id: '7',
        rating: 4,
        reviewText: 'Helpful examples.',
        createdAt: '2026-12-05T01:00:00',
      },
    ],
    page: 0,
    size: 5,
    totalElements: 1,
    totalPages: 1,
  });
});

async function loadReviews() {
  const user = userEvent.setup();
  await screen.findByRole('option', { name: 'Java Fundamentals' });
  await user.selectOptions(screen.getByRole('combobox', { name: 'Course' }), '101');
  await user.click(screen.getByRole('button', { name: 'Load reviews' }));
  await screen.findByText('Helpful examples.');
  return user;
}

test('loads course reviews', async () => {
  render(<ReviewModerationPage />);
  await loadReviews();

  expect(reviewService.listForModeration).toHaveBeenCalledWith('101', 0);
  expect(screen.getByText('4/5 Stars')).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Java Fundamentals' })).toBeInTheDocument();
});

test('refresh adds a course after its first review', async () => {
  jest.mocked(reviewService.listReviewedCourses).mockResolvedValueOnce([]);
  render(<ReviewModerationPage />);
  const user = userEvent.setup();
  expect(await screen.findByText('No courses have reviews yet.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Load reviews' })).toBeDisabled();
  await user.click(screen.getByRole('button', { name: 'Refresh courses' }));
  expect(await screen.findByRole('option', { name: 'Java Fundamentals' })).toBeInTheDocument();
  expect(screen.queryByText('No courses have reviews yet.')).not.toBeInTheDocument();
});

test('shows an error when the reviewed course list cannot load', async () => {
  jest.mocked(reviewService.listReviewedCourses).mockRejectedValueOnce(new Error('Offline'));
  render(<ReviewModerationPage />);
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not load courses.');
});

test('confirms before hiding and reloads the list', async () => {
  render(<ReviewModerationPage />);
  const user = await loadReviews();

  await user.click(screen.getByRole('button', { name: 'Hide review 7' }));
  expect(reviewService.hide).not.toHaveBeenCalled();

  jest.mocked(reviewService.listForModeration).mockResolvedValue({
    content: [],
    page: 0,
    size: 5,
    totalElements: 0,
    totalPages: 0,
  });

  await user.click(screen.getByRole('button', { name: 'Confirm hide' }));

  expect(await screen.findByText('No reviews for this course.')).toBeInTheDocument();
  expect(reviewService.hide).toHaveBeenCalledWith('7');
});

test('can cancel hiding a review', async () => {
  render(<ReviewModerationPage />);
  const user = await loadReviews();

  await user.click(screen.getByRole('button', { name: 'Hide review 7' }));
  await user.click(screen.getByRole('button', { name: 'Cancel' }));

  expect(reviewService.hide).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: 'Confirm hide' })).not.toBeInTheDocument();
});

test('shows moderation errors and preserves the review', async () => {
  jest
    .mocked(reviewService.hide)
    .mockRejectedValue(
      createApiError(403, 'ADMIN_REQUIRED', 'Only administrators can moderate reviews.', ''),
    );

  render(<ReviewModerationPage />);
  const user = await loadReviews();

  await user.click(screen.getByRole('button', { name: 'Hide review 7' }));
  await user.click(screen.getByRole('button', { name: 'Confirm hide' }));

  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Only administrators can moderate reviews.',
  );
  expect(screen.getByText('Helpful examples.')).toBeInTheDocument();
});
test('shows both structured answers so admins can moderate the whole review', async () => {
  jest.mocked(reviewService.listForModeration).mockResolvedValue({
    content: [
      {
        id: '7',
        rating: 5,
        reviewText: 'Legacy fallback',
        createdAt: '2026-12-06T12:00:00',
        completionVerified: true,
        whatHelpedMost: 'The labs were useful.',
        whatCouldImprove: 'More worked examples.',
      },
    ],
    page: 0,
    size: 5,
    totalElements: 1,
    totalPages: 1,
  });
  render(<ReviewModerationPage />);
  const user = userEvent.setup();
  await screen.findByRole('option', { name: 'Java Fundamentals' });
  await user.selectOptions(screen.getByRole('combobox', { name: 'Course' }), '101');
  await user.click(screen.getByRole('button', { name: 'Load reviews' }));
  expect(await screen.findByText('The labs were useful.')).toBeInTheDocument();
  expect(screen.getByText('More worked examples.')).toBeInTheDocument();
  expect(screen.getByText('Verified Completion')).toBeInTheDocument();
  expect(screen.queryByText('Legacy fallback')).not.toBeInTheDocument();
});

test('restores a hidden review and refreshes the moderation list', async () => {
  const item = { id: '7', rating: 4, reviewText: 'Helpful examples.',
    createdAt: '2026-12-05T01:00:00', moderationStatus: 'HIDDEN' as const };
  const page = { content: [item], page: 0, size: 5, totalElements: 1, totalPages: 1 };
  jest.mocked(reviewService.listForModeration).mockResolvedValue(page);
  jest.mocked(reviewService.restore).mockResolvedValue(undefined);
  render(<ReviewModerationPage />);
  const user = await loadReviews();
  await user.click(screen.getByRole('button', { name: 'Restore review 7' }));
  jest.mocked(reviewService.listForModeration).mockResolvedValue({
    ...page, content: [{ ...item, moderationStatus: 'VISIBLE' }],
  });
  await user.click(screen.getByRole('button', { name: 'Confirm restore' }));
  expect(await screen.findByText('Review restored.')).toBeInTheDocument();
  expect(reviewService.restore).toHaveBeenCalledWith('7');
  expect(screen.getByRole('button', { name: 'Hide review 7' })).toBeInTheDocument();
});