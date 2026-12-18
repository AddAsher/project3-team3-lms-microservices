jest.mock('./env', () => ({
  MOCK_IDENTITY: true,
  MOCK_COURSE: false,
  MOCK_CONTENT: false,
  MOCK_ENROLMENT: false,
  MOCK_REVIEW: false,
  MOCK_NOTIFICATION: false,
}));

import { apiClient } from '../api/client';
import { assignmentService } from './assignmentService';

describe('assignmentService API mode', () => {
  afterEach(() => jest.restoreAllMocks());

  test('routes assessment and question-bank operations to the API', async () => {
    const response = { data: [] };
    const get = jest.spyOn(apiClient, 'get').mockResolvedValue(response);
    const post = jest.spyOn(apiClient, 'post').mockResolvedValue(response);
    const patch = jest.spyOn(apiClient, 'patch').mockResolvedValue(response);
    const remove = jest.spyOn(apiClient, 'delete').mockResolvedValue({ data: undefined });
    const question = {
      prompt: 'Question?',
      optionA: 'One',
      optionB: 'Two',
      optionC: 'Three',
      optionD: 'Four',
      correctOption: 'A' as const,
      points: 1,
    };
    const answer = [{ questionId: 1, selectedOption: 'A' as const }];
    const assessment = { title: 'Quiz', questionIds: [1] };

    await assignmentService.listQuestionBank(1);
    await assignmentService.createQuestion(1, question);
    await assignmentService.createQuestions(1, [question]);
    await assignmentService.deleteQuestion(1);
    await assignmentService.listAssessments(1);
    await assignmentService.getAssessment(2);
    await assignmentService.createAssessment(1, assessment);
    await assignmentService.publishAssessment(2);
    await assignmentService.archiveAssessment(2);
    await assignmentService.deleteDraft(2);
    await assignmentService.submitAttempt(2, answer, '00000000-0000-4000-8000-000000000008');
    await assignmentService.listMyAttempts(2, '00000000-0000-4000-8000-000000000008');
    await assignmentService.listTrainerResults(2);

    expect(get.mock.calls.map(([url]) => url)).toEqual([
      '/courses/1/question-bank',
      '/courses/1/assessments',
      '/assessments/2',
      '/assessments/2/attempts',
      '/assessments/2/results',
    ]);
    expect(post.mock.calls.map(([url]) => url)).toEqual([
      '/courses/1/question-bank',
      '/courses/1/question-bank/batch',
      '/courses/1/assessments',
      '/assessments/2/archive',
      '/assessments/2/attempts',
    ]);
    expect(patch).toHaveBeenCalledWith('/assessments/2/publish');
    expect(remove.mock.calls.map(([url]) => url)).toEqual(['/question-bank/1', '/assessments/2']);
  });
});
