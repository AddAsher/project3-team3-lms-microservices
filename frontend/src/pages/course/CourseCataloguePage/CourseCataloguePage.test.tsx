import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { enrollmentService } from '../../../services/enrollmentService';
import CourseCataloguePage from './CourseCataloguePage';

describe('CourseCataloguePage', () => {
  afterEach(() => localStorage.clear());

  test('searches description, objectives, and prerequisites', async () => {
    const user = userEvent.setup();
    render(<CourseCataloguePage onViewDetails={jest.fn()} />);

    await user.type(
      await screen.findByRole('searchbox', { name: 'Search Courses' }),
      'stock adjustments',
    );

    expect(screen.getByRole('heading', { name: 'Java Fundamentals' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'React Development' })).not.toBeInTheDocument();
  });

  test('filters by category and paginates published courses', async () => {
    const user = userEvent.setup();
    localStorage.setItem(
      'lms-m2-demo-drafts',
      JSON.stringify(
        [1, 2, 3].map((id) => ({
          id: 100 + id,
          title: `Published Course ${id}`,
          category: 'Programming',
          summary: 'A published course.',
          description: 'Description',
          objectives: 'Objectives',
          prerequisites: 'Prerequisites',
          status: 'PUBLISHED',
          trainerId: 1,
          trainerName: 'Marcus Okafor',
        })),
      ),
    );

    render(<CourseCataloguePage onViewDetails={jest.fn()} />);

    await user.selectOptions(
      await screen.findByRole('combobox', { name: 'Category' }),
      'Programming',
    );
    await user.selectOptions(
      await screen.findByRole('combobox', { name: 'Courses per page:' }),
      '3',
    );

    expect(screen.getByRole('heading', { name: 'Java Fundamentals' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'React Development' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next' })).not.toBeDisabled();

    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByRole('heading', { name: 'Published Course 3' })).toBeInTheDocument();
    expect(screen.getByText('Page 2 of 2')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Previous' }));
    expect(screen.getByText('Page 1 of 2')).toBeInTheDocument();
  });

  test('shows a retry action when the catalogue cannot load', async () => {
    const storage = jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('Storage unavailable');
    });
    try {
      render(<CourseCataloguePage onViewDetails={jest.fn()} />);
      expect(await screen.findByRole('alert')).toHaveTextContent('Courses could not be loaded');
      expect(screen.getByRole('button', { name: 'Try Again' })).toBeEnabled();
    } finally {
      storage.mockRestore();
    }
  });

  test('shows enrollment status but requires opening course details to enroll', async () => {
    const user = userEvent.setup();
    render(
      <CourseCataloguePage
        onViewDetails={jest.fn()}
        learnerId={'00000000-0000-4000-8000-000000000008'}
      />,
    );

    const courseTitle = await screen.findByRole('heading', { name: 'React Development' });
    const courseCard = courseTitle.closest('article');
    expect(courseCard).not.toBeNull();
    expect(within(courseCard!).getByRole('button', { name: 'View Details' })).toBeEnabled();
    expect(within(courseCard!).queryByRole('button', { name: 'Enroll' })).not.toBeInTheDocument();
    await user.click(within(courseCard!).getByRole('button', { name: 'View Details' }));
  });
});

test('recovers when retrying enrollment status after two failures', async () => {
  const list = jest
    .spyOn(enrollmentService, 'listMyEnrollments')
    .mockRejectedValueOnce(new Error('Offline'))
    .mockRejectedValueOnce(new Error('Still offline'))
    .mockResolvedValueOnce([]);
  try {
    render(<CourseCataloguePage learnerId="learner" onViewDetails={jest.fn()} />);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Enrollment status could not be loaded.',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(screen.getByRole('alert')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(list).toHaveBeenCalledTimes(3);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await userEvent.type(screen.getByRole('searchbox'), 'no-course-matches-this');
    expect(screen.getByText(/No courses found/)).toBeInTheDocument();
  } finally {
    list.mockRestore();
  }
});

test.each([true, false])(
  'ignores a stale learner enrollment response (success %s)',
  async (success) => {
    let resolve!: (value: []) => void;
    let reject!: (error: Error) => void;
    const stale = new Promise<[]>((yes, no) => {
      resolve = yes;
      reject = no;
    });
    const list = jest
      .spyOn(enrollmentService, 'listMyEnrollments')
      .mockReturnValueOnce(stale)
      .mockResolvedValueOnce([]);
    try {
      const view = render(<CourseCataloguePage learnerId="previous" onViewDetails={jest.fn()} />);
      await screen.findByRole('heading', { name: 'Explore Courses' });
      view.rerender(<CourseCataloguePage learnerId="current" onViewDetails={jest.fn()} />);
      await act(async () => {
        if (success) resolve([]);
        else reject(new Error('Old request failed'));
      });
      expect(list).toHaveBeenLastCalledWith('current');
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    } finally {
      list.mockRestore();
    }
  },
);
