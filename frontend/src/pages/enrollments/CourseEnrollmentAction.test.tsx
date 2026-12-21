import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { enrollmentService } from '../../services/enrollmentService';
import type { Enrollment } from '../../types/enrollment';
import CourseEnrollmentAction from './CourseEnrollmentAction';

const activeEnrollment: Enrollment = {
  id: 1,
  learnerId: '00000000-0000-4000-8000-000000000008',
  courseId: 2,
  status: 'ENROLLED',
  lastEnrolledAt: '2026-11-24T10:00:00.000Z',
};

function renderAction(learnerId?: string) {
  return render(
    <MemoryRouter>
      <CourseEnrollmentAction courseId={2} courseTitle="React Development" learnerId={learnerId} />
    </MemoryRouter>,
  );
}

describe('CourseEnrollmentAction', () => {
  afterEach(() => jest.restoreAllMocks());

  test('renders nothing for a signed-out learner', () => {
    const { container } = renderAction();
    expect(container).toBeEmptyDOMElement();
  });

  test('shows loading and then the active enrollment actions', async () => {
    let resolveEnrollments!: (enrollments: Enrollment[]) => void;
    jest.spyOn(enrollmentService, 'listMyEnrollments').mockReturnValue(
      new Promise((resolve) => {
        resolveEnrollments = resolve;
      }),
    );
    renderAction('00000000-0000-4000-8000-000000000008');

    expect(screen.getByRole('status')).toHaveTextContent('Loading enrollment status');
    resolveEnrollments([activeEnrollment]);

    expect(await screen.findByText('You are enrolled in this course.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Access course' })).toHaveAttribute(
      'href',
      '/courses/2/learn',
    );
  });

  test('uses the live enrolment course UUID for learning navigation', async () => {
    const courseId = 'c8c0b21c-c7bc-4b67-8f5c-b93d432aef61';
    jest.spyOn(enrollmentService, 'getCurrentEnrollment').mockResolvedValue({
      ...activeEnrollment,
      courseId,
      status: 'CONFIRMED',
    });

    renderAction('00000000-0000-4000-8000-000000000008');

    expect(await screen.findByRole('link', { name: 'Access course' })).toHaveAttribute(
      'href',
      `/courses/${courseId}/learn`,
    );
  });

  test('shows completed and unavailable statuses, and allows cancelling enrollment confirmation', async () => {
    const user = userEvent.setup();
    const list = jest
      .spyOn(enrollmentService, 'listMyEnrollments')
      .mockResolvedValueOnce([{ ...activeEnrollment, status: 'COMPLETED' }])
      .mockResolvedValueOnce([]);

    const completed = renderAction('00000000-0000-4000-8000-000000000008');
    expect(await screen.findByText('You have completed this course.')).toBeInTheDocument();
    completed.unmount();

    renderAction('00000000-0000-4000-8000-000000000008');
    expect(
      await screen.findByText('Enroll to add this course to your learning.'),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Enroll in course' }));
    expect(screen.getByText('Enroll in React Development?')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByText('Enroll in React Development?')).not.toBeInTheDocument();

    list.mockResolvedValueOnce([{ ...activeEnrollment, status: 'UNENROLLED' }]);
    renderAction('00000000-0000-4000-8000-000000000008');
    expect(await screen.findByText('You may enroll in this course again.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Enroll again' })).toBeInTheDocument();
  });

  test('reports status loading failures and enrollment failures, then completes an enrollment', async () => {
    const user = userEvent.setup();
    jest
      .spyOn(enrollmentService, 'listMyEnrollments')
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce([]);
    const enroll = jest
      .spyOn(enrollmentService, 'enroll')
      .mockRejectedValueOnce(new Error('Enrollment is unavailable.'))
      .mockRejectedValueOnce('unexpected')
      .mockResolvedValueOnce(activeEnrollment);

    const failedLoad = renderAction('00000000-0000-4000-8000-000000000008');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Enrollment status could not be loaded. offline',
    );
    failedLoad.unmount();

    renderAction('00000000-0000-4000-8000-000000000008');
    await screen.findByRole('button', { name: 'Enroll in course' });
    await user.click(screen.getByRole('button', { name: 'Enroll in course' }));
    await user.click(screen.getByRole('button', { name: 'Confirm enrollment' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Enrollment is unavailable.');

    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(screen.getByRole('button', { name: 'Enroll in course' }));
    await user.click(screen.getByRole('button', { name: 'Confirm enrollment' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Enrollment failed. Please try again.',
    );

    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(screen.getByRole('button', { name: 'Enroll in course' }));
    await user.click(screen.getByRole('button', { name: 'Confirm enrollment' }));
    expect(await screen.findByRole('status')).toHaveTextContent(
      'You are enrolled in React Development.',
    );
    expect(enroll).toHaveBeenCalledTimes(3);
  });

  test('explains when a locally-created course has no backend course to enrol in', async () => {
    const courseId = 'c8c0b21c-c7bc-4b67-8f5c-b93d432aef61';
    jest.spyOn(enrollmentService, 'getCurrentEnrollment').mockRejectedValue(
      new Error('The course Java Fundamentals was not found in the backend.'),
    );

    render(
      <MemoryRouter>
        <CourseEnrollmentAction
          courseId={courseId}
          courseTitle="Java Fundamentals"
          learnerId="00000000-0000-4000-8000-000000000008"
        />
      </MemoryRouter>,
    );

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Enrollment status could not be loaded. The course Java Fundamentals was not found in the backend.',
    );
    expect(screen.queryByRole('button', { name: 'Enroll in course' })).not.toBeInTheDocument();
  });

  test('disables confirmation buttons while an enrollment request is pending', async () => {
    const user = userEvent.setup();
    jest.spyOn(enrollmentService, 'listMyEnrollments').mockResolvedValue([]);
    let resolveEnrollment!: (enrollment: Enrollment) => void;
    jest.spyOn(enrollmentService, 'enroll').mockReturnValue(
      new Promise((resolve) => {
        resolveEnrollment = resolve;
      }),
    );
    renderAction('00000000-0000-4000-8000-000000000008');
    await user.click(await screen.findByRole('button', { name: 'Enroll in course' }));
    await user.click(screen.getByRole('button', { name: 'Confirm enrollment' }));

    expect(screen.getByRole('button', { name: 'Enrolling…' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    resolveEnrollment(activeEnrollment);
    expect(await screen.findByRole('status')).toHaveTextContent('You are enrolled');
  });
});
