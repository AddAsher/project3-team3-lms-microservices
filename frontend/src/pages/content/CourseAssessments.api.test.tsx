jest.mock('../../services/env', () => ({
  MOCK_IDENTITY: true,
  MOCK_COURSE: false,
  MOCK_CONTENT: false,
  MOCK_ENROLMENT: false,
  MOCK_REVIEW: false,
  MOCK_NOTIFICATION: false,
}));

import { fireEvent, render, screen } from '@testing-library/react';
import { apiClient } from '../../api/client';
import { CourseAssessments } from './CourseAssessments';

describe('CourseAssessments with the M4 API', () => {
  afterEach(() => jest.restoreAllMocks());

  test('loads the learner attempt history and prevents attempts past the limit', async () => {
    const courseId = 'c8c0b21c-c7bc-4b67-8f5c-b93d432aef61';
    const assessmentId = 'd8f81a38-6948-4cf5-b85f-188cb0b0c1a6';
    const get = jest.spyOn(apiClient, 'get').mockImplementation(async (url) => {
      if (url === `/courses/${courseId}/assessments`) {
        return {
          data: [
            {
              id: assessmentId,
              courseId,
              title: 'Quiz',
              status: 'PUBLISHED',
              passMark: 75,
              attemptLimit: 1,
            },
          ],
        };
      }
      if (url === `/assessments/${assessmentId}`) {
        return {
          data: {
            id: assessmentId,
            courseId,
            title: 'Quiz',
            status: 'PUBLISHED',
            passMark: 75,
            attemptLimit: 1,
          },
        };
      }
      if (url === `/assessments/${assessmentId}/questions`) {
        return {
          data: [
            {
              id: 'e8b71a38-6948-4cf5-b85f-188cb0b0c1a7',
              position: 1,
              prompt: 'Question?',
              type: 'SINGLE_CHOICE',
              options: ['A', 'B', 'C', 'D'],
            },
          ],
        };
      }
      if (url === `/assessments/${assessmentId}/attempts`) {
        return {
          data: [
            {
              id: 'f8a71a38-6948-4cf5-b85f-188cb0b0c1a8',
              assessmentId,
              learnerId: 'learner',
              attemptNumber: 1,
              score: 1,
              maximumScore: 1,
              passed: true,
              submittedAt: '2026-11-24T10:00:00.000Z',
            },
          ],
        };
      }
      throw new Error(`Unexpected API request: ${url}`);
    });

    render(<CourseAssessments courseId={courseId} learnerId="learner" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Open assessment: Quiz' }));

    expect(await screen.findByText('Attempts remaining: 0 of 1')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Previous attempts' })).toHaveTextContent(
      'Attempt 1: 1 / 1 — Passed',
    );
    expect(screen.getByRole('status')).toHaveTextContent(
      'You have used all attempts for this assessment.',
    );
    expect(get).toHaveBeenCalledWith(`/assessments/${assessmentId}/attempts`);
  });
});
