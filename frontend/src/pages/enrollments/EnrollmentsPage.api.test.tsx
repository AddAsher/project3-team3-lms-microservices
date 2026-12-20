jest.mock('../../services/env', () => ({
  MOCK_IDENTITY: true,
  MOCK_COURSE: true,
  MOCK_CONTENT: true,
  MOCK_ENROLMENT: false,
  MOCK_REVIEW: true,
  MOCK_NOTIFICATION: true,
}));

import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AuthProvider } from '../../context/AuthContext';
import { enrollmentService } from '../../services/enrollmentService';
import { clearSession, signInAs } from '../../test-utils/session';
import EnrollmentsPage from './EnrollmentsPage';

describe('EnrollmentsPage API mode', () => {
  afterEach(clearSession);
  afterEach(() => jest.restoreAllMocks());

  test('shows backend enrollment status and maps a known course to its learning route', async () => {
    const courseId = 'c8c0b21c-c7bc-4b67-8f5c-b93d432aef61';
    jest.spyOn(enrollmentService, 'listMyEnrollments').mockResolvedValue([
      {
        id: 'd8f81a38-6948-4cf5-b85f-188cb0b0c1a6',
        learnerId: '00000000-0000-4000-8000-000000000008',
        courseId,
        status: 'CONFIRMED',
        lastEnrolledAt: '2026-11-24T10:00:00.000Z',
      },
    ]);
    jest.spyOn(enrollmentService, 'getCourseSummary').mockResolvedValue({
      id: courseId,
      title: 'Java Fundamentals',
      description: 'Learn the Java language.',
      status: 'PUBLISHED',
    });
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
    expect(
      screen.queryByText(/backend does not yet provide a personal enrolment list/i),
    ).not.toBeInTheDocument();
  });
});
