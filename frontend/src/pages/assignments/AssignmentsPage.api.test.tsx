jest.mock('../../services/env', () => ({
  MOCK_IDENTITY: true,
  MOCK_COURSE: false,
  MOCK_CONTENT: false,
  MOCK_ENROLMENT: false,
  MOCK_REVIEW: false,
  MOCK_NOTIFICATION: false,
}));
jest.mock('../../context/AuthContext', () => ({ useAuth: jest.fn() }));

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useAuth } from '../../context/AuthContext';
import { assignmentService } from '../../services/assignmentService';
import { enrollmentService } from '../../services/enrollmentService';
import AssignmentsPage from './AssignmentsPage';

describe('AssignmentsPage with live course loading', () => {
  const trainerId = '00000000-0000-4000-8000-000000000003';
  const learnerId = '00000000-0000-4000-8000-000000000008';

  beforeEach(() => {
    signIn('TRAINER', trainerId);
    jest.spyOn(assignmentService, 'listAIDraftLessons').mockResolvedValue([]);
  });

  afterEach(() => jest.restoreAllMocks());

  test('loads trainer-managed courses and assessment data from services', async () => {
    const managedCourse = {
      id: 'c8c0b21c-c7bc-4b67-8f5c-b93d432aef61',
      title: 'Java Fundamentals',
      trainerId,
    };
    const foreignCourse = {
      id: 'd8f81a38-6948-4cf5-b85f-188cb0b0c1a6',
      title: 'Other trainer course',
      trainerId: learnerId,
    };
    jest.spyOn(assignmentService, 'listManagedCourses').mockResolvedValue([
      managedCourse,
      foreignCourse,
    ]);
    jest.spyOn(assignmentService, 'listQuestionBank').mockResolvedValue([]);
    jest.spyOn(assignmentService, 'listAssessments').mockResolvedValue([]);

    render(<AssignmentsPage />);

    const courseSelect = await screen.findByLabelText('Course');
    expect(courseSelect).toHaveValue(managedCourse.id);
    expect(courseSelect.querySelectorAll('option')).toHaveLength(1);
    expect(assignmentService.listQuestionBank).toHaveBeenCalledWith(managedCourse.id);
    expect(assignmentService.listAssessments).toHaveBeenCalledWith(managedCourse.id, managedCourse.title);
  });

  test('shows an error when trainer-managed courses cannot be loaded', async () => {
    jest.spyOn(assignmentService, 'listManagedCourses').mockRejectedValue(new Error('offline'));

    render(<AssignmentsPage />);

    expect(await screen.findByRole('alert')).toHaveTextContent('Your courses could not be loaded.');
    expect(screen.getByText('You do not have a course to manage yet.')).toBeInTheDocument();
  });

  test('allows administrators to see the full managed course list', async () => {
    jest.mocked(useAuth).mockReturnValue({
      user: { id: trainerId, roles: ['TRAINER', 'ADMIN'] },
    } as ReturnType<typeof useAuth>);
    jest.spyOn(assignmentService, 'listManagedCourses').mockResolvedValue([
      {
        id: 'c8c0b21c-c7bc-4b67-8f5c-b93d432aef61',
        title: 'Owned course',
        trainerId,
      },
      {
        id: 'd8f81a38-6948-4cf5-b85f-188cb0b0c1a6',
        title: 'Another trainer course',
        trainerId: learnerId,
      },
    ]);
    jest.spyOn(assignmentService, 'listQuestionBank').mockResolvedValue([]);
    jest.spyOn(assignmentService, 'listAssessments').mockResolvedValue([]);

    render(<AssignmentsPage />);

    expect((await screen.findByLabelText('Course')).querySelectorAll('option')).toHaveLength(2);
  });

  test('shows newly created courses to learners who have a confirmed enrolment', async () => {
    const courseId = 'c8c0b21c-c7bc-4b67-8f5c-b93d432aef61';
    jest.mocked(useAuth).mockReturnValue({
      user: { id: learnerId, roles: ['LEARNER'] },
    } as ReturnType<typeof useAuth>);
    jest.spyOn(enrollmentService, 'listMyEnrollments').mockResolvedValue([
      {
        id: 'e8b71a38-6948-4cf5-b85f-188cb0b0c1a7',
        learnerId,
        courseId,
        status: 'CONFIRMED',
        lastEnrolledAt: '2026-12-20T00:00:00.000Z',
      },
    ]);
    jest.spyOn(enrollmentService, 'getCourseSummary').mockResolvedValue({
      id: courseId,
      title: 'New published course',
    });
    jest.spyOn(assignmentService, 'listAssessments').mockResolvedValue([
      {
        id: 'd8f81a38-6948-4cf5-b85f-188cb0b0c1a6',
        courseId,
        title: 'First assessment',
        description: null,
        status: 'PUBLISHED',
        attemptLimit: 1,
      },
    ]);
    jest.spyOn(assignmentService, 'listMyAttempts').mockResolvedValue([]);

    render(<AssignmentsPage />);

    expect(await screen.findByRole('tab', { name: 'New published course' })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'First assessment' })).toBeInTheDocument();
  });

  test('does not expose an answer key when an attempt omits it', async () => {
    const courseId = 'c8c0b21c-c7bc-4b67-8f5c-b93d432aef61';
    const assessmentId = 'd8f81a38-6948-4cf5-b85f-188cb0b0c1a6';
    const questionId = 'e8b71a38-6948-4cf5-b85f-188cb0b0c1a7';
    signIn('LEARNER', learnerId);
    jest.spyOn(enrollmentService, 'listMyEnrollments').mockResolvedValue([
      {
        id: 'f8a71a38-6948-4cf5-b85f-188cb0b0c1a8',
        learnerId,
        courseId,
        status: 'CONFIRMED',
        lastEnrolledAt: '2026-12-20T00:00:00.000Z',
      },
    ]);
    jest.spyOn(enrollmentService, 'getCourseSummary').mockResolvedValue({
      id: courseId,
      title: 'Enrolled course',
    });
    jest.spyOn(assignmentService, 'listAssessments').mockResolvedValue([
      {
        id: assessmentId,
        courseId,
        title: 'Published quiz',
        description: null,
        status: 'PUBLISHED',
        attemptLimit: 2,
      },
    ]);
    jest.spyOn(assignmentService, 'listMyAttempts').mockResolvedValue([
      {
        id: 'a8b71a38-6948-4cf5-b85f-188cb0b0c1a9',
        assessmentId,
        attemptNumber: 1,
        scorePoints: 0,
        maximumPoints: 1,
        scorePercent: 0,
        submittedAt: '2026-12-20T00:00:00.000Z',
        answers: [{ questionId, selectedOption: 'B', correct: false, pointsAwarded: 0 }],
      },
    ]);
    jest.spyOn(assignmentService, 'getAssessment').mockResolvedValue({
      id: assessmentId,
      courseId,
      title: 'Published quiz',
      description: null,
      status: 'PUBLISHED',
      attemptLimit: 2,
      questions: [
        {
          id: questionId,
          courseId,
          prompt: 'Question without an answer key',
          optionA: 'First',
          optionB: 'Second',
          optionC: 'Third',
          optionD: 'Fourth',
          points: 1,
        },
      ],
    });

    const user = userEvent.setup();
    render(<AssignmentsPage />);

    await user.click(await screen.findByRole('button', { name: 'Review past attempts' }));
    expect(
      await screen.findByText('Correct answer information is unavailable for this attempt.'),
    ).toBeInTheDocument();
  });

  test('reports when an enrolled learner cannot open an assessment', async () => {
    const courseId = 'c8c0b21c-c7bc-4b67-8f5c-b93d432aef61';
    signIn('LEARNER', learnerId);
    jest.spyOn(enrollmentService, 'listMyEnrollments').mockResolvedValue([
      {
        id: 'f8a71a38-6948-4cf5-b85f-188cb0b0c1a8',
        learnerId,
        courseId,
        status: 'CONFIRMED',
        lastEnrolledAt: '2026-12-20T00:00:00.000Z',
      },
    ]);
    jest.spyOn(enrollmentService, 'getCourseSummary').mockResolvedValue({
      id: courseId,
      title: 'Enrolled course',
    });
    jest.spyOn(assignmentService, 'listAssessments').mockResolvedValue([
      {
        id: 'd8f81a38-6948-4cf5-b85f-188cb0b0c1a6',
        courseId,
        title: 'Published quiz',
        description: null,
        status: 'PUBLISHED',
        attemptLimit: 1,
      },
    ]);
    jest.spyOn(assignmentService, 'listMyAttempts').mockResolvedValue([]);
    jest.spyOn(assignmentService, 'getAssessment').mockRejectedValue(new Error('offline'));

    const user = userEvent.setup();
    render(<AssignmentsPage />);

    await user.click(await screen.findByRole('button', { name: 'Start assessment' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This assessment could not be opened.',
    );
  });
});

function signIn(role: 'TRAINER' | 'LEARNER', id: string) {
  jest.mocked(useAuth).mockReturnValue({
    user: { id, roles: [role] },
  } as ReturnType<typeof useAuth>);
}
