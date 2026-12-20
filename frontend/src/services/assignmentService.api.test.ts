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

  test('resolves a demo course ID before listing its backend assessments', async () => {
    const courseId = 'c8c0b21c-c7bc-4b67-8f5c-b93d432aef61';
    const get = jest
      .spyOn(apiClient, 'get')
      .mockResolvedValueOnce({
        data: { content: [{ id: courseId, title: 'Java Fundamentals' }] },
      })
      .mockResolvedValueOnce({ data: [] });

    await expect(assignmentService.listAssessments(1)).resolves.toEqual([]);
    expect(get).toHaveBeenNthCalledWith(1, '/courses', {
      params: { q: 'Java Fundamentals', page: 0, size: 100 },
    });
    expect(get).toHaveBeenNthCalledWith(2, `/courses/${courseId}/assessments`);
  });

  test('uses the M4 assessment, question, publish, and learner-attempt contract', async () => {
    const courseId = 'c8c0b21c-c7bc-4b67-8f5c-b93d432aef61';
    const assessmentId = 'd8f81a38-6948-4cf5-b85f-188cb0b0c1a6';
    const questionId = 'e8b71a38-6948-4cf5-b85f-188cb0b0c1a7';
    const assessment = {
      id: assessmentId,
      courseId,
      title: 'Quiz',
      status: 'DRAFT' as const,
      passMark: 70,
      attemptLimit: 2,
    };
    const questionResponse = {
      id: questionId,
      assessmentId,
      position: 1,
      prompt: 'Question?',
      type: 'SINGLE_CHOICE' as const,
      options: ['One', 'Two', 'Three', 'Four'],
      correctAnswers: [0],
      source: 'MANUAL' as const,
      status: 'APPROVED' as const,
    };
    const safeQuestion = {
      id: questionId,
      position: 1,
      prompt: 'Question?',
      type: 'SINGLE_CHOICE' as const,
      options: ['One', 'Two', 'Three', 'Four'],
    };
    const attempt = {
      id: 'f8a71a38-6948-4cf5-b85f-188cb0b0c1a8',
      assessmentId,
      learnerId: '00000000-0000-4000-8000-000000000008',
      attemptNumber: 1,
      score: 1,
      maximumScore: 1,
      passed: true,
      submittedAt: '2026-11-24T10:00:00.000Z',
    };
    const get = jest
      .spyOn(apiClient, 'get')
      .mockResolvedValueOnce({ data: [assessment] })
      .mockResolvedValueOnce({ data: assessment })
      .mockResolvedValueOnce({ data: [safeQuestion] })
      .mockResolvedValueOnce({ data: assessment })
      .mockResolvedValueOnce({ data: [attempt] });
    const post = jest
      .spyOn(apiClient, 'post')
      .mockResolvedValueOnce({ data: assessment })
      .mockResolvedValueOnce({ data: questionResponse })
      .mockResolvedValueOnce({ data: attempt });
    const patch = jest
      .spyOn(apiClient, 'patch')
      .mockResolvedValueOnce({ data: questionResponse })
      .mockResolvedValueOnce({ data: { ...assessment, status: 'PUBLISHED' } });
    const remove = jest.spyOn(apiClient, 'delete');
    const question = {
      prompt: 'Question?',
      optionA: 'One',
      optionB: 'Two',
      optionC: 'Three',
      optionD: 'Four',
      correctOption: 'A' as const,
      points: 1,
    };

    await expect(assignmentService.listAssessments(courseId)).resolves.toMatchObject([
      { id: assessmentId, courseId, passMark: 70, attemptLimit: 2 },
    ]);
    await expect(assignmentService.getAssessment(assessmentId)).resolves.toMatchObject({
      questions: [{ id: questionId, optionA: 'One', optionD: 'Four', correctOption: undefined }],
    });
    await assignmentService.createAssessment(courseId, { title: 'Quiz', questionIds: [] });
    await assignmentService.addQuestionToAssessment(assessmentId, question);
    await assignmentService.approveAssessmentQuestion(assessmentId, questionId);
    await assignmentService.publishAssessment(assessmentId);
    await expect(
      assignmentService.submitAttempt(
        assessmentId,
        [{ questionId, selectedOption: 'C' }],
        attempt.learnerId,
      ),
    ).resolves.toMatchObject({ scorePoints: 1, maximumPoints: 1, scorePercent: 100 });
    await expect(
      assignmentService.listMyAttempts(assessmentId, attempt.learnerId),
    ).resolves.toMatchObject([{ id: attempt.id, scorePoints: 1, maximumPoints: 1 }]);

    expect(get.mock.calls.map(([url]) => url)).toEqual([
      `/courses/${courseId}/assessments`,
      `/assessments/${assessmentId}`,
      `/assessments/${assessmentId}/questions`,
      `/assessments/${assessmentId}`,
      `/assessments/${assessmentId}/attempts`,
    ]);
    expect(post.mock.calls.map(([url]) => url)).toEqual([
      `/courses/${courseId}/assessments`,
      `/assessments/${assessmentId}/questions`,
      `/assessments/${assessmentId}/attempts`,
    ]);
    expect(post).toHaveBeenNthCalledWith(2, `/assessments/${assessmentId}/questions`, {
      prompt: 'Question?',
      options: ['One', 'Two', 'Three', 'Four'],
      correctAnswers: [0],
      type: 'SINGLE_CHOICE',
    });
    expect(post).toHaveBeenNthCalledWith(3, `/assessments/${assessmentId}/attempts`, {
      answers: [{ questionId, selectedOptions: [2] }],
    });
    expect(patch).toHaveBeenNthCalledWith(
      1,
      `/assessments/${assessmentId}/questions/${questionId}/approve`,
    );
    expect(patch).toHaveBeenNthCalledWith(2, `/assessments/${assessmentId}/publish`);

    await expect(assignmentService.listQuestionBank(courseId)).rejects.toThrow(
      'A shared question bank is not available',
    );
    await expect(assignmentService.archiveAssessment(assessmentId)).rejects.toThrow(
      'Archiving an assessment is not available',
    );
    await expect(assignmentService.listTrainerResults(assessmentId)).rejects.toThrow(
      'Listing trainer assessment results is not available',
    );
    expect(remove).not.toHaveBeenCalled();
  });
});
