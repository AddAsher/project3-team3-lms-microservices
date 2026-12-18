import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createApiError } from '../../services/apiError';
import { reviewService } from '../../services/reviewService';
import ReviewModerationPage from './ReviewModerationPage';

jest.mock('../../services/reviewService', () => ({
  reviewService: {
    listForCourse: jest.fn(),
    hide: jest.fn(),
  },
}));

beforeEach(() => {
  jest.resetAllMocks();
  jest.mocked(reviewService.hide).mockResolvedValue(undefined);
  jest.mocked(reviewService.listForCourse).mockResolvedValue({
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
  });
});

async function loadReviews() {
  const user = userEvent.setup();
  await user.type(screen.getByRole('spinbutton', { name: 'Course ID' }), '101');
  await user.click(screen.getByRole('button', { name: 'Load reviews' }));
  await screen.findByText('Helpful examples.');
  return user;
}

test('loads course reviews', async () => {
  render(<ReviewModerationPage />);
  await loadReviews();

  expect(reviewService.listForCourse).toHaveBeenCalledWith(101, 0);
  expect(screen.getByText('4/5 Stars')).toBeInTheDocument();
});

test('confirms before hiding and reloads the list', async () => {
  render(<ReviewModerationPage />);
  const user = await loadReviews();

  await user.click(screen.getByRole('button', { name: 'Hide review 7' }));
  expect(reviewService.hide).not.toHaveBeenCalled();

  jest.mocked(reviewService.listForCourse).mockResolvedValue({
    content: [],
    page: 0,
    size: 5,
    totalElements: 0,
    totalPages: 0,
  });

  await user.click(screen.getByRole('button', { name: 'Confirm hide' }));

  expect(await screen.findByText('No active reviews for this course.')).toBeInTheDocument();
  expect(reviewService.hide).toHaveBeenCalledWith(7);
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
  jest.mocked(reviewService.listForCourse).mockResolvedValue({
    content: [
      {
        id: 7,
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
  await user.type(screen.getByRole('spinbutton', { name: 'Course ID' }), '101');
  await user.click(screen.getByRole('button', { name: 'Load reviews' }));
  expect(await screen.findByText('The labs were useful.')).toBeInTheDocument();
  expect(screen.getByText('More worked examples.')).toBeInTheDocument();
  expect(screen.getByText('Verified Completion')).toBeInTheDocument();
  expect(screen.queryByText('Legacy fallback')).not.toBeInTheDocument();
});
