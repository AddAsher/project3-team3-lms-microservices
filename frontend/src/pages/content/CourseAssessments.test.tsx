import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { assignmentService } from '../../services/assignmentService';
import type { AssessmentSummary, AttemptResult, AssessmentPaper } from '../../services/assignmentService';
import { CourseAssessments } from './CourseAssessments';

describe('CourseAssessments', () => {
  afterEach(() => jest.restoreAllMocks());

  test('submits all selected options for a multi-choice assessment', async () => {
    const courseId = 'c8c0b21c-c7bc-4b67-8f5c-b93d432aef61';
    const assessmentId = 'd8f81a38-6948-4cf5-b85f-188cb0b0c1a6';
    const questionId = 'e8b71a38-6948-4cf5-b85f-188cb0b0c1a7';
    const assessment: AssessmentSummary = {
      id: assessmentId,
      courseId,
      title: 'Multi-choice quiz',
      description: 'Select multiple options.',
      status: 'PUBLISHED',
      attemptLimit: 1,
    };
    const paper: AssessmentPaper = {
      ...assessment,
      description: 'Select multiple options.',
      questions: [{
        id: questionId,
        courseId,
        prompt: 'Select all correct options',
        optionA: 'One',
        optionB: 'Two',
        optionC: 'Three',
        optionD: 'Four',
        options: ['One', 'Two', 'Three', 'Four', 'Five'],
        type: 'MULTI_CHOICE',
        points: 2,
      }],
    };
    const result: AttemptResult = {
      id: 'a8b71a38-6948-4cf5-b85f-188cb0b0c1a9',
      assessmentId,
      attemptNumber: 1,
      scorePoints: 2,
      maximumPoints: 2,
      scorePercent: 100,
      submittedAt: '2026-12-20T00:00:00.000Z',
      answers: [],
    };
    jest.spyOn(assignmentService, 'listAssessments').mockResolvedValue([assessment]);
    jest.spyOn(assignmentService, 'getAssessment').mockResolvedValue(paper);
    const submit = jest.spyOn(assignmentService, 'submitAttempt').mockResolvedValue(result);
    const user = userEvent.setup();

    render(<CourseAssessments courseId={courseId} learnerId="00000000-0000-4000-8000-000000000008" />);

    await user.click(await screen.findByRole('button', { name: 'Open assessment: Multi-choice quiz' }));
    await user.click(screen.getByRole('checkbox', { name: 'A. One' }));
    await user.click(screen.getByRole('checkbox', { name: 'E. Five' }));
    await user.click(screen.getByRole('button', { name: 'Submit Assessment' }));

    expect(submit).toHaveBeenCalledWith(
      assessmentId,
      [{ questionId, selectedOptions: [0, 4] }],
      '00000000-0000-4000-8000-000000000008',
    );
    expect(await screen.findByText('Score: 2 / 2')).toBeInTheDocument();
  });

  test('reports assessment load and open failures', async () => {
    const user = userEvent.setup();
    jest.spyOn(assignmentService, 'listAssessments').mockRejectedValue(new Error('offline'));
    const { rerender } = render(<CourseAssessments courseId={1} learnerId="learner" />);

    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong');

    jest.restoreAllMocks();
    jest.spyOn(assignmentService, 'listAssessments').mockResolvedValue([{
      id: 1,
      courseId: 1,
      title: 'Unavailable quiz',
      description: null,
      status: 'PUBLISHED',
      attemptLimit: 1,
    }]);
    jest.spyOn(assignmentService, 'getAssessment').mockRejectedValue(new Error('offline'));
    rerender(<CourseAssessments courseId={2} learnerId="learner" />);

    await user.click(await screen.findByRole('button', { name: 'Open assessment: Unavailable quiz' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong');
  });

  test('requires an answer for each multi-choice question before submission', async () => {
    const user = userEvent.setup();
    const assessment: AssessmentSummary = {
      id: 1,
      courseId: 1,
      title: 'Required answer quiz',
      description: null,
      status: 'PUBLISHED',
      attemptLimit: 1,
    };
    jest.spyOn(assignmentService, 'listAssessments').mockResolvedValue([assessment]);
    jest.spyOn(assignmentService, 'getAssessment').mockResolvedValue({
      ...assessment,
      questions: [{
        id: 2,
        courseId: 1,
        prompt: 'Choose multiple',
        optionA: 'One',
        optionB: 'Two',
        optionC: 'Three',
        optionD: 'Four',
        options: ['One', 'Two', 'Three', 'Four', 'Five'],
        type: 'MULTI_CHOICE',
        points: 1,
      }],
    });

    render(<CourseAssessments courseId={1} learnerId="learner" />);
    await user.click(await screen.findByRole('button', { name: 'Open assessment: Required answer quiz' }));
    await user.click(screen.getByRole('button', { name: 'Submit Assessment' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Answer every question');
  });

  test('does not open an archived assessment from the course page', async () => {
    jest.spyOn(assignmentService, 'listAssessments').mockResolvedValue([{
      id: 1,
      courseId: 1,
      title: 'Archived quiz',
      description: null,
      status: 'ARCHIVED',
      attemptLimit: 1,
    }]);

    render(<CourseAssessments courseId={1} learnerId="learner" />);

    expect(await screen.findByRole('button', { name: 'Open assessment: Archived quiz' })).toBeDisabled();
  });
});
