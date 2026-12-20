jest.mock('../../services/env', () => ({
  MOCK_IDENTITY: true,
  MOCK_COURSE: false,
  MOCK_CONTENT: false,
  MOCK_ENROLMENT: false,
  MOCK_REVIEW: false,
  MOCK_NOTIFICATION: false,
}));
jest.mock('../../context/AuthContext', () => ({
  useAuth: () => ({ user: { id: '00000000-0000-4000-8000-000000000003', roles: ['TRAINER'] } }),
}));

import { render, screen } from '@testing-library/react';
import { assignmentService } from '../../services/assignmentService';
import { liveCourseService } from '../../services/liveCourseService';
import type { CourseDraft } from '../../services/courseStorage';
import AssignmentsPage from './AssignmentsPage';

describe('AssignmentsPage with live course loading', () => {
  afterEach(() => jest.restoreAllMocks());

  test('loads trainer-managed courses and assessment data from services', async () => {
    const managedCourse: CourseDraft = {
      id: 1,
      title: 'Java Fundamentals',
      category: 'Programming',
      summary: 'Learn Java.',
      description: '',
      objectives: '',
      prerequisites: '',
      status: 'PUBLISHED',
      trainerId: '00000000-0000-4000-8000-000000000008',
      trainerName: 'Trainer',
    };
    jest.spyOn(liveCourseService, 'managed').mockResolvedValue([managedCourse]);
    jest.spyOn(assignmentService, 'listQuestionBank').mockResolvedValue([]);
    jest.spyOn(assignmentService, 'listAssessments').mockResolvedValue([]);

    render(<AssignmentsPage />);

    expect(await screen.findByLabelText('Course')).toHaveValue('1');
    expect(assignmentService.listQuestionBank).toHaveBeenCalledWith(1);
    expect(assignmentService.listAssessments).toHaveBeenCalledWith(1);
  });

  test('shows an error when trainer-managed courses cannot be loaded', async () => {
    jest.spyOn(liveCourseService, 'managed').mockRejectedValue(new Error('offline'));

    render(<AssignmentsPage />);

    expect(await screen.findByRole('alert')).toHaveTextContent('Your courses could not be loaded.');
    expect(screen.getByText('You do not have a course to manage yet.')).toBeInTheDocument();
  });
});
