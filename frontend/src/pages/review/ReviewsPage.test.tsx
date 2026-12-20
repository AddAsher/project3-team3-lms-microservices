import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { reviewService } from '../../services/reviewService';
import { createApiError } from '../../api/errors';
import ReviewsPage from './ReviewsPage';

jest.mock('../../services/reviewService', () => ({
  reviewService: {
    getCompletedEnrolments: jest.fn(),
    create: jest.fn(),
    listForCourse: jest.fn(),
    getSummary: jest.fn(),
  },
}));

beforeEach(() => {
  jest.resetAllMocks();

  jest
    .mocked(reviewService.getCompletedEnrolments)
    .mockResolvedValue([{ id: '1', courseId: '101', status: 'COMPLETED' }]);
  jest.mocked(reviewService.create).mockResolvedValue(undefined);
  jest.mocked(reviewService.listForCourse).mockResolvedValue({
    content: [],
    page: 0,
    size: 5,
    totalElements: 0,
    totalPages: 0,
  });
  jest.mocked(reviewService.getSummary).mockResolvedValue({
    courseId: '101',
    reviewCount: 0,
    averageRating: null,
  });
});

async function fillForm(text = 'Helpful examples.') {
  const user = userEvent.setup();

  await screen.findByRole('option', { name: 'Course 101' });

  await user.selectOptions(screen.getByRole('combobox', { name: 'Select Course' }), '1');
  await user.click(screen.getByRole('radio', { name: '4 stars' }));
  await user.type(screen.getByRole('textbox', { name: 'What helped you most?' }), text);

  await user.type(
    screen.getByRole('textbox', { name: 'What could be improved?' }),
    'More worked examples.',
  );

  return user;
}

test('loads completed enrolments into the form', async () => {
  render(<ReviewsPage />);

  expect(screen.getByRole('heading', { level: 1, name: 'Reviews' })).toBeInTheDocument();

  expect(await screen.findByRole('option', { name: 'Course 101' })).toHaveValue('1');

  expect(screen.getByRole('combobox', { name: 'Select Course' })).toBeRequired();

  expect(screen.getByRole('textbox', { name: 'What helped you most?' })).toBeRequired();
});

test('saves a review and clears its text and rating', async () => {
  render(<ReviewsPage />);
  const user = await fillForm('  Helpful examples.  ');

  await user.click(screen.getByRole('button', { name: 'Submit Review' }));

  await waitFor(() => {
    expect(reviewService.create).toHaveBeenCalledWith('1', {
      rating: 4,
      reviewText: 'Helpful examples.',
      whatHelpedMost: 'Helpful examples.',
      whatCouldImprove: 'More worked examples.',
    });
  });

  expect(await screen.findByRole('status')).toHaveTextContent(
    'Your review was saved successfully.',
  );
  expect(screen.getByRole('textbox', { name: 'What helped you most?' })).toHaveValue('');
  expect(screen.getByRole('radio', { name: '4 stars' })).not.toBeChecked();
  expect(screen.getByRole('button', { name: 'Submit Review' })).toBeEnabled();
});

test('rejects whitespace-only feedback without calling the API', async () => {
  render(<ReviewsPage />);
  const user = await fillForm('   ');

  await user.click(screen.getByRole('button', { name: 'Submit Review' }));

  expect(screen.getByRole('alert')).toHaveTextContent(
    'Please select a course, choose a rating, and write a review.',
  );
  expect(reviewService.create).not.toHaveBeenCalled();
});

test.each([
  [409, 'DUPLICATE_REVIEW', 'You have already reviewed this enrolment.'],
  [403, 'REVIEW_INELIGIBLE', 'You can only review a course you have completed.'],
])('shows the backend message for HTTP %s', async (status, code, message) => {
  jest
    .mocked(reviewService.create)
    .mockRejectedValue(createApiError(status, code, message, '/api/v1/enrolments/1/reviews'));

  render(<ReviewsPage />);
  const user = await fillForm();

  await user.click(screen.getByRole('button', { name: 'Submit Review' }));

  expect(await screen.findByRole('alert')).toHaveTextContent(message);
  expect(screen.getByRole('textbox', { name: 'What helped you most?' })).toHaveValue(
    'Helpful examples.',
  );
  expect(screen.getByRole('button', { name: 'Submit Review' })).toBeEnabled();
});

test('disables submission when no completed enrolments exist', async () => {
  jest.mocked(reviewService.getCompletedEnrolments).mockResolvedValue([]);

  render(<ReviewsPage />);

  expect(
    await screen.findByText('No completed courses are available to review.'),
  ).toBeInTheDocument();

  expect(screen.getByRole('button', { name: 'Submit Review' })).toBeDisabled();
});

test('displays saved review text and its rating', async () => {
  jest.mocked(reviewService.listForCourse).mockResolvedValue({
    content: [
      {
        id: '7',
        rating: 4,
        reviewText: 'Clear explanations and useful exercises.',
        createdAt: '2026-12-05T01:00:00',
      },
    ],
    page: 0,
    size: 5,
    totalElements: 1,
    totalPages: 1,
  });

  render(<ReviewsPage />);
  await fillForm();

  expect(await screen.findByText('Clear explanations and useful exercises.')).toBeInTheDocument();
  expect(screen.getByText('4/5 Stars')).toBeInTheDocument();
});

test('refreshes saved reviews after submitting', async () => {
  jest
    .mocked(reviewService.listForCourse)
    .mockResolvedValueOnce({
      content: [],
      page: 0,
      size: 5,
      totalElements: 0,
      totalPages: 0,
    })
    .mockResolvedValueOnce({
      content: [
        {
          id: '8',
          rating: 4,
          reviewText: 'My newly saved review.',
          createdAt: '2026-12-05T01:00:00',
        },
      ],
      page: 0,
      size: 5,
      totalElements: 1,
      totalPages: 1,
    });

  render(<ReviewsPage />);
  const user = await fillForm('My newly saved review.');

  await screen.findByText('No reviews for this course yet.');
  await user.click(screen.getByRole('button', { name: 'Submit Review' }));

  expect(await screen.findByText('My newly saved review.')).toBeInTheDocument();
  expect(reviewService.listForCourse).toHaveBeenCalledTimes(2);
  expect(reviewService.listForCourse).toHaveBeenLastCalledWith('101', 0);
});

test('loads the next and previous pages', async () => {
  jest.mocked(reviewService.listForCourse).mockImplementation(async (_courseId, page = 0) => ({
    content: [
      {
        id: String(page + 1),
        rating: 5,
        reviewText: page === 0 ? 'First page review.' : 'Second page review.',
        createdAt: '2026-12-05T01:00:00',
      },
    ],
    page,
    size: 5,
    totalElements: 6,
    totalPages: 2,
  }));

  render(<ReviewsPage />);
  const user = await fillForm();

  await screen.findByText('First page review.');
  expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();

  await user.click(screen.getByRole('button', { name: 'Next' }));

  expect(await screen.findByText('Second page review.')).toBeInTheDocument();
  expect(screen.getByText('Page 2 of 2')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
  expect(reviewService.listForCourse).toHaveBeenLastCalledWith('101', 1);

  await user.click(screen.getByRole('button', { name: 'Previous' }));

  expect(await screen.findByText('First page review.')).toBeInTheDocument();
  expect(screen.getByText('Page 1 of 2')).toBeInTheDocument();
  expect(reviewService.listForCourse).toHaveBeenLastCalledWith('101', 0);
});

test('shows a loading state while reviews are requested', async () => {
  let resolveReviews!: (result: Awaited<ReturnType<typeof reviewService.listForCourse>>) => void;

  jest.mocked(reviewService.listForCourse).mockReturnValue(
    new Promise((resolve) => {
      resolveReviews = resolve;
    }),
  );

  const user = userEvent.setup();
  render(<ReviewsPage />);

  await screen.findByRole('option', { name: 'Course 101' });
  await user.selectOptions(screen.getByRole('combobox', { name: 'Select Course' }), '1');

  expect(screen.getByText('Loading reviews…')).toBeInTheDocument();

  await act(async () => {
    resolveReviews({
      content: [],
      page: 0,
      size: 5,
      totalElements: 0,
      totalPages: 0,
    });
  });

  expect(await screen.findByText('No reviews for this course yet.')).toBeInTheDocument();
});

test('retries after a review-list failure', async () => {
  jest
    .mocked(reviewService.listForCourse)
    .mockRejectedValueOnce(
      createApiError(
        500,
        'INTERNAL_ERROR',
        'Reviews could not be loaded.',
        '/api/v1/courses/101/reviews',
      ),
    )
    .mockResolvedValueOnce({
      content: [],
      page: 0,
      size: 5,
      totalElements: 0,
      totalPages: 0,
    });

  render(<ReviewsPage />);
  const user = await fillForm();

  expect(await screen.findByText('Reviews could not be loaded.')).toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: 'Retry loading reviews' }));

  expect(await screen.findByText('No reviews for this course yet.')).toBeInTheDocument();
  expect(screen.queryByText('Reviews could not be loaded.')).not.toBeInTheDocument();
});

test('displays average rating and total review count', async () => {
  jest.mocked(reviewService.getSummary).mockResolvedValue({
    courseId: '101',
    reviewCount: 12,
    averageRating: 4.25,
  });

  render(<ReviewsPage />);
  await fillForm();

  expect(await screen.findByText('4.3/5 Stars')).toBeInTheDocument();
  expect(screen.getByText('12 reviews')).toBeInTheDocument();
});

test('shows no ratings when the course has no reviews', async () => {
  render(<ReviewsPage />);
  await fillForm();

  expect(await screen.findByText('No ratings yet')).toBeInTheDocument();
});

test('refreshes the summary after submission', async () => {
  jest
    .mocked(reviewService.getSummary)
    .mockResolvedValueOnce({
      courseId: '101',
      reviewCount: 0,
      averageRating: null,
    })
    .mockResolvedValueOnce({
      courseId: '101',
      reviewCount: 1,
      averageRating: 4,
    });

  render(<ReviewsPage />);
  const user = await fillForm();

  await screen.findByText('No ratings yet');
  await user.click(screen.getByRole('button', { name: 'Submit Review' }));

  expect(await screen.findByText('4.0/5 Stars')).toBeInTheDocument();
  expect(screen.getByText('1 review')).toBeInTheDocument();
});
test('displays verified completion and both structured answers', async () => {
  jest.mocked(reviewService.listForCourse).mockResolvedValue({
    content: [
      {
        id: '99',
        rating: 5,
        reviewText: 'Fallback',
        createdAt: '2026-12-06T12:00:00',
        completionVerified: true,
        whatHelpedMost: 'Hands-on labs made it clear.',
        whatCouldImprove: 'Add more worked examples.',
      },
    ],
    page: 0,
    size: 5,
    totalElements: 1,
    totalPages: 1,
  });
  render(<ReviewsPage />);
  await fillForm();
  expect(await screen.findByText('Verified Completion')).toBeInTheDocument();
  expect(screen.getByText('Hands-on labs made it clear.')).toBeInTheDocument();
  expect(screen.getByText('Add more worked examples.')).toBeInTheDocument();
  expect(screen.queryByText('Fallback')).not.toBeInTheDocument();
});

test('keeps older feedback readable without a verified badge', async () => {
  jest.mocked(reviewService.listForCourse).mockResolvedValue({
    content: [
      {
        id: '98',
        rating: 4,
        reviewText: 'Older unverified feedback.',
        createdAt: '2026-12-01T12:00:00',
      },
    ],
    page: 0,
    size: 5,
    totalElements: 1,
    totalPages: 1,
  });
  render(<ReviewsPage />);
  await fillForm();
  expect(await screen.findByText('Older unverified feedback.')).toBeInTheDocument();
  expect(screen.queryByText('Verified Completion')).not.toBeInTheDocument();
});

test('rejects whitespace-only improvement feedback and preserves both answers', async () => {
  render(<ReviewsPage />);
  const user = await fillForm('Useful labs.');
  const improvement = screen.getByRole('textbox', { name: 'What could be improved?' });
  await user.clear(improvement);
  await user.type(improvement, '   ');
  await user.click(screen.getByRole('button', { name: 'Submit Review' }));
  expect(reviewService.create).not.toHaveBeenCalled();
  expect(screen.getByRole('alert')).toHaveTextContent('Please select a course');
  expect(screen.getByRole('textbox', { name: 'What helped you most?' })).toHaveValue(
    'Useful labs.',
  );
});

test('displays the course title in the dropdown', async () => {
  jest
    .mocked(reviewService.getCompletedEnrolments)
    .mockResolvedValue([
      { id: '7', courseId: '13', status: 'COMPLETED', courseTitle: 'Data Analytics' },
    ]);
  render(<ReviewsPage />);
  expect(await screen.findByRole('option', { name: 'Data Analytics' })).toHaveValue('7');
  expect(screen.queryByRole('option', { name: 'Course 13' })).not.toBeInTheDocument();
});
