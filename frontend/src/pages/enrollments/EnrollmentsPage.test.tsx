import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { AuthProvider } from '../../context/AuthContext';
import * as courseCatalogue from '../../services/courseCatalogue';
import { enrollmentService } from '../../services/enrollmentService';
import { clearSession, signInAs } from '../../test-utils/session';
import type { Enrollment } from '../../types/enrollment';
import EnrollmentsPage from './EnrollmentsPage';

describe('EnrollmentsPage', () => {
  afterEach(clearSession);
  afterEach(() => jest.restoreAllMocks());

  test('shows enrolled courses with a link to their learning content', async () => {
    signInAs('LEARNER');
    render(
      <AuthProvider>
        <MemoryRouter>
          <EnrollmentsPage />
        </MemoryRouter>
      </AuthProvider>,
    );

    expect(await screen.findByRole('heading', { name: 'Java Fundamentals' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Access Java Fundamentals' })).toHaveAttribute(
      'href',
      '/courses/1/learn',
    );
  });

  test('resolves UUID-backed enrolments when the course catalogue is mocked and filters them as enrolled', async () => {
    const user = userEvent.setup();
    const courseId = 'c8c0b21c-c7bc-4b67-8f5c-b93d432aef61';
    signInAs('LEARNER');
    jest.spyOn(enrollmentService, 'listMyEnrollments').mockResolvedValue([
      {
        id: 'e8b71a38-6948-4cf5-b85f-188cb0b0c1a7',
        learnerId: '00000000-0000-4000-8000-000000000008',
        courseId,
        status: 'CONFIRMED',
        lastEnrolledAt: '2026-12-20T00:00:00.000Z',
      },
    ]);
    jest.spyOn(enrollmentService, 'getCourseSummary').mockResolvedValue({
      id: courseId,
      title: 'New backend course',
    });

    render(
      <AuthProvider>
        <MemoryRouter>
          <EnrollmentsPage />
        </MemoryRouter>
      </AuthProvider>,
    );

    expect(await screen.findByRole('heading', { name: 'New backend course' })).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Filter by status'), 'ENROLLED');
    expect(screen.getByRole('link', { name: 'Access New backend course' })).toHaveAttribute(
      'href',
      `/courses/${courseId}/learn`,
    );
    expect(screen.getByRole('button', { name: 'Unenroll' })).toBeInTheDocument();
  });

  test('links learners with no enrollments to the catalogue', async () => {
    signInAs('LEARNER');
    localStorage.setItem('lms-enrollments', '[]');
    render(
      <AuthProvider>
        <MemoryRouter>
          <EnrollmentsPage />
        </MemoryRouter>
      </AuthProvider>,
    );

    expect(await screen.findByText('You are not enrolled in any courses yet.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Browse course catalogue' })).toHaveAttribute(
      'href',
      '/courses',
    );
  });

  test('lets learners unenroll and shows the retained enrollment record', async () => {
    const user = userEvent.setup();
    signInAs('LEARNER');
    render(
      <AuthProvider>
        <MemoryRouter>
          <EnrollmentsPage />
        </MemoryRouter>
      </AuthProvider>,
    );

    await screen.findByRole('heading', { name: 'Java Fundamentals' });
    await user.click(screen.getByRole('button', { name: 'Unenroll' }));

    expect(await screen.findByText('You have unenrolled from the course.')).toBeInTheDocument();
    expect(screen.getByText('Unenrolled', { selector: 'span' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Enroll again' })).toHaveAttribute(
      'href',
      '/courses/1',
    );
    expect(
      screen.queryByRole('link', { name: 'Access Java Fundamentals' }),
    ).not.toBeInTheDocument();
  });

  test('shows the loading state and then handles a learner with no active enrollments', async () => {
    let resolveEnrollments!: (enrollments: Enrollment[]) => void;
    jest.spyOn(enrollmentService, 'listMyEnrollments').mockReturnValue(
      new Promise((resolve) => {
        resolveEnrollments = resolve;
      }),
    );
    signInAs('LEARNER');
    render(
      <AuthProvider>
        <MemoryRouter>
          <EnrollmentsPage />
        </MemoryRouter>
      </AuthProvider>,
    );

    await waitFor(() => expect(enrollmentService.listMyEnrollments).toHaveBeenCalled());
    expect(await screen.findByRole('status')).toHaveTextContent('Loading your enrollments');
    expect(screen.getAllByText('—')).toHaveLength(2);
    resolveEnrollments([]);

    expect(await screen.findByText('You are not enrolled in any courses yet.')).toBeInTheDocument();
  });

  test('shows signed-out and service error states', async () => {
    const signedOut = render(
      <AuthProvider>
        <MemoryRouter>
          <EnrollmentsPage />
        </MemoryRouter>
      </AuthProvider>,
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Sign in to view your enrolled courses.',
    );
    signedOut.unmount();

    signInAs('LEARNER');
    jest.spyOn(enrollmentService, 'listMyEnrollments').mockRejectedValueOnce(new Error('offline'));
    render(
      <AuthProvider>
        <MemoryRouter>
          <EnrollmentsPage />
        </MemoryRouter>
      </AuthProvider>,
    );
    expect(
      await screen.findByText('Your enrolled courses could not be loaded. Please try again.'),
    ).toBeInTheDocument();
  });

  test('filters available and unavailable courses by search and enrollment status', async () => {
    const user = userEvent.setup();
    signInAs('LEARNER');
    localStorage.setItem(
      'lms-enrollments',
      JSON.stringify([
        {
          id: 21,
          learnerId: '00000000-0000-4000-8000-000000000008',
          courseId: 999,
          status: 'UNENROLLED',
          lastEnrolledAt: '2026-11-24',
        },
        {
          id: 22,
          learnerId: '00000000-0000-4000-8000-000000000008',
          courseId: 1,
          status: 'COMPLETED',
          lastEnrolledAt: '2026-11-24',
        },
      ]),
    );
    render(
      <AuthProvider>
        <MemoryRouter>
          <EnrollmentsPage />
        </MemoryRouter>
      </AuthProvider>,
    );

    expect(await screen.findByRole('heading', { name: 'Course 999' })).toBeInTheDocument();
    expect(screen.getByText('Course unavailable')).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Filter by status'), 'COMPLETED');
    expect(await screen.findByRole('heading', { name: 'Java Fundamentals' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Course 999' })).not.toBeInTheDocument();

    await user.type(screen.getByLabelText('Search courses'), 'no matching course');
    expect(screen.getByText('No enrollments match these filters.')).toBeInTheDocument();
    await user.clear(screen.getByLabelText('Search courses'));
    await user.selectOptions(screen.getByLabelText('Filter by status'), 'UNENROLLED');
    expect(await screen.findByRole('heading', { name: 'Course 999' })).toBeInTheDocument();
    expect(screen.getByText('Course unavailable')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Enroll again' })).not.toBeInTheDocument();
  });

  test('shows the pending and failed unenrollment states', async () => {
    const user = userEvent.setup();
    let rejectUnenroll!: (error: Error) => void;
    signInAs('LEARNER');
    jest.spyOn(enrollmentService, 'unenroll').mockReturnValue(
      new Promise((_, reject) => {
        rejectUnenroll = reject;
      }),
    );
    render(
      <AuthProvider>
        <MemoryRouter>
          <EnrollmentsPage />
        </MemoryRouter>
      </AuthProvider>,
    );

    await screen.findByRole('heading', { name: 'Java Fundamentals' });
    await user.click(screen.getByRole('button', { name: 'Unenroll' }));
    expect(screen.getByRole('button', { name: 'Unenrolling…' })).toBeDisabled();
    rejectUnenroll(new Error('offline'));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'You could not be unenrolled. Please try again.',
    );
  });

  test('shows an unavailable course when course details fail to load', async () => {
    signInAs('LEARNER');
    localStorage.setItem(
      'lms-enrollments',
      JSON.stringify([
        {
          id: 21,
          learnerId: '00000000-0000-4000-8000-000000000008',
          courseId: 1,
          status: 'ENROLLED',
          lastEnrolledAt: '2026-11-24',
        },
      ]),
    );
    jest.spyOn(courseCatalogue, 'getPublishedCourseById').mockImplementation(() => {
      throw new Error('offline');
    });
    render(
      <AuthProvider>
        <MemoryRouter>
          <EnrollmentsPage />
        </MemoryRouter>
      </AuthProvider>,
    );

    expect(await screen.findByText('Course unavailable')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Course 1' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Access course' })).not.toBeInTheDocument();
  });
});
