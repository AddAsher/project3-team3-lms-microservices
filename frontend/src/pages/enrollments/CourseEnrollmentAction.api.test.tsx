jest.mock('../../services/env', () => ({
  MOCK_ENROLMENT: false,
}));

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { enrollmentService } from '../../services/enrollmentService';
import type { Enrollment } from '../../types/enrollment';
import CourseEnrollmentAction from './CourseEnrollmentAction';

const pendingEnrollment: Enrollment = {
  id: 'd8f81a38-6948-4cf5-b85f-188cb0b0c1a6',
  learnerId: '00000000-0000-4000-8000-000000000008',
  courseId: 'c8c0b21c-c7bc-4b67-8f5c-b93d432aef61',
  status: 'PENDING',
  lastEnrolledAt: '2026-11-24T10:00:00.000Z',
};

function renderAction(onEnrollmentChange?: () => void) {
  return render(
    <MemoryRouter>
      <CourseEnrollmentAction
        courseId={pendingEnrollment.courseId}
        courseTitle="React Development"
        learnerId={pendingEnrollment.learnerId}
        onEnrollmentChange={onEnrollmentChange}
      />
    </MemoryRouter>,
  );
}

describe('CourseEnrollmentAction API mode', () => {
  afterEach(() => jest.restoreAllMocks());

  test('checks pending status until rejected, then shows the rejection reason and retry action', async () => {
    const user = userEvent.setup();
    jest.spyOn(enrollmentService, 'getCurrentEnrollment').mockResolvedValue(pendingEnrollment);
    const poll = jest
      .spyOn(enrollmentService, 'pollCurrentEnrollment')
      .mockResolvedValueOnce(pendingEnrollment)
      .mockResolvedValueOnce({ ...pendingEnrollment, status: 'REJECTED' });

    renderAction();
    expect(
      await screen.findByText('Enrolment requested. Waiting for confirmation…'),
    ).toBeInTheDocument();
    const checkStatus = screen.getByRole('button', { name: 'Check status' });

    await user.click(checkStatus);
    expect(
      await screen.findByText('Enrolment is still processing. Check back later for the result.'),
    ).toBeInTheDocument();
    await user.click(checkStatus);
    expect(await screen.findByText('Enrolment was rejected.')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Enrolment rejected.');
    expect(screen.getByRole('button', { name: 'Enroll again' })).toBeInTheDocument();
    expect(poll).toHaveBeenCalledTimes(2);
  });

  test('shows the confirmed course and notifies the caller after polling', async () => {
    const user = userEvent.setup();
    const onEnrollmentChange = jest.fn();
    jest.spyOn(enrollmentService, 'getCurrentEnrollment').mockResolvedValue(pendingEnrollment);
    jest.spyOn(enrollmentService, 'pollCurrentEnrollment').mockResolvedValue({
      ...pendingEnrollment,
      status: 'CONFIRMED',
    });

    renderAction(onEnrollmentChange);
    await user.click(await screen.findByRole('button', { name: 'Check status' }));

    expect(await screen.findByText('You are enrolled in React Development.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Access course' })).toHaveAttribute(
      'href',
      `/courses/${pendingEnrollment.courseId}/learn`,
    );
    expect(screen.queryByRole('button', { name: 'Unenroll' })).not.toBeInTheDocument();
    expect(onEnrollmentChange).toHaveBeenCalledTimes(1);
  });

  test('shows a fallback error when checking status rejects with a non-Error value', async () => {
    const user = userEvent.setup();
    jest.spyOn(enrollmentService, 'getCurrentEnrollment').mockResolvedValue(pendingEnrollment);
    jest.spyOn(enrollmentService, 'pollCurrentEnrollment').mockRejectedValue('offline');

    renderAction();
    await user.click(await screen.findByRole('button', { name: 'Check status' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Enrollment status could not be loaded. Please try again.',
    );
  });
});
