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
import { assignmentService } from '../../services/assignmentService';
import { enrollmentService } from '../../services/enrollmentService';
import LearnerAssessmentsApi from './LearnerAssessmentsApi';

describe('LearnerAssessmentsApi', () => {
  afterEach(() => jest.restoreAllMocks());

  test('shows published assessments and attempt counts for confirmed backend enrollments', async () => {
    const courseId = 'c8c0b21c-c7bc-4b67-8f5c-b93d432aef61';
    const assessmentId = 'd8f81a38-6948-4cf5-b85f-188cb0b0c1a6';
    jest.spyOn(enrollmentService, 'listMyEnrollments').mockResolvedValue([
      {
        id: 'f8a71a38-6948-4cf5-b85f-188cb0b0c1a8',
        learnerId: '00000000-0000-4000-8000-000000000008',
        courseId,
        status: 'CONFIRMED',
        lastEnrolledAt: '2026-11-24T10:00:00.000Z',
      },
    ]);
    jest.spyOn(enrollmentService, 'getCourseSummary').mockResolvedValue({
      id: courseId,
      title: 'Java Fundamentals',
    });
    jest.spyOn(assignmentService, 'listAssessments').mockResolvedValue([
      {
        id: assessmentId,
        courseId,
        title: 'Java Basics Quiz',
        description: null,
        status: 'PUBLISHED',
        attemptLimit: 1,
      },
    ]);
    jest.spyOn(assignmentService, 'listMyAttempts').mockResolvedValue([
      {
        id: 'e8b71a38-6948-4cf5-b85f-188cb0b0c1a7',
        assessmentId,
        attemptNumber: 1,
        scorePoints: 1,
        maximumPoints: 1,
        scorePercent: 100,
        submittedAt: '2026-11-24T10:00:00.000Z',
        answers: [],
      },
    ]);

    render(
      <MemoryRouter>
        <LearnerAssessmentsApi learnerId="00000000-0000-4000-8000-000000000008" />
      </MemoryRouter>,
    );

    expect(await screen.findByRole('heading', { name: 'Java Basics Quiz' })).toBeInTheDocument();
    expect(screen.getByText('1 attempt recorded')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open course assessments' })).toHaveAttribute(
      'href',
      '/courses/1/learn',
    );
  });

  test('directs learners without confirmed enrollments to browse courses', async () => {
    jest.spyOn(enrollmentService, 'listMyEnrollments').mockResolvedValue([]);

    render(
      <MemoryRouter>
        <LearnerAssessmentsApi learnerId="00000000-0000-4000-8000-000000000008" />
      </MemoryRouter>,
    );

    expect(
      await screen.findByText(
        'Assessments are available after your course enrolment is confirmed.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Browse courses' })).toHaveAttribute(
      'href',
      '/courses',
    );
  });
});
