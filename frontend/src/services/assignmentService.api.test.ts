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

  test('loads trainer assessment options from every page of the owner-scoped course endpoint', async () => {
    const get = jest
      .spyOn(apiClient, 'get')
      .mockResolvedValueOnce({
        data: {
          content: [
            {
              id: 'c8c0b21c-c7bc-4b67-8f5c-b93d432aef61',
              title: 'Owned course',
              trainerId: '00000000-0000-4000-8000-000000000003',
            },
          ],
          totalPages: 2,
        },
      })
      .mockResolvedValueOnce({
        data: {
          content: [
            {
              id: 'd8f81a38-6948-4cf5-b85f-188cb0b0c1a6',
              title: 'Another owned course',
              trainerId: '00000000-0000-4000-8000-000000000003',
            },
          ],
          totalPages: 2,
        },
      });

    await expect(assignmentService.listManagedCourses()).resolves.toEqual([
      {
        id: 'c8c0b21c-c7bc-4b67-8f5c-b93d432aef61',
        title: 'Owned course',
        trainerId: '00000000-0000-4000-8000-000000000003',
      },
      {
        id: 'd8f81a38-6948-4cf5-b85f-188cb0b0c1a6',
        title: 'Another owned course',
        trainerId: '00000000-0000-4000-8000-000000000003',
      },
    ]);
    expect(get).toHaveBeenNthCalledWith(1, '/courses/manage', { params: { page: 0, size: 100 } });
    expect(get).toHaveBeenNthCalledWith(2, '/courses/manage', { params: { page: 1, size: 100 } });
  });

  test('maps backend question, assessment, and attempt contracts for the existing UI', async () => {
    const courseId = 'c8c0b21c-c7bc-4b67-8f5c-b93d432aef61';
    const questionId = 'e8b71a38-6948-4cf5-b85f-188cb0b0c1a7';
    const assessmentId = 'd8f81a38-6948-4cf5-b85f-188cb0b0c1a6';
    const learnerId = '00000000-0000-4000-8000-000000000008';
    const remove = jest.spyOn(apiClient, 'delete').mockResolvedValue({ data: undefined });
    const question = {
      id: questionId,
      assessmentId: null,
      position: 1,
      prompt: 'Question?',
      type: 'SINGLE_CHOICE',
      options: ['One', 'Two', 'Three', 'Four'],
      correctAnswers: [1],
      points: 3,
      source: 'MANUAL',
      status: 'APPROVED',
    };
    const assessment = {
      id: assessmentId,
      courseId,
      title: 'Quiz',
      status: 'PUBLISHED',
      attemptLimit: 2,
      passMark: 75,
      publishedAt: '2026-11-24T10:00:00.000Z',
    };
    const attempt = {
      id: 'f8a71a38-6948-4cf5-b85f-188cb0b0c1a8',
      assessmentId,
      learnerId,
      attemptNumber: 1,
      score: 3,
      maximumScore: 3,
      passed: true,
      submittedAt: '2026-11-25T10:00:00.000Z',
      answers: [
        {
          questionId,
          selectedOptions: [1],
          correctAnswers: [1],
          correct: true,
          pointsAwarded: 3,
        },
      ],
    };
    const get = jest
      .spyOn(apiClient, 'get')
      .mockResolvedValueOnce({ data: [question] })
      .mockResolvedValueOnce({ data: [assessment] })
      .mockResolvedValueOnce({ data: assessment })
      .mockResolvedValueOnce({ data: [{ id: questionId, position: 1, prompt: 'Question?', type: 'SINGLE_CHOICE', options: question.options, points: 3 }] })
      .mockResolvedValueOnce({ data: [attempt] })
      .mockResolvedValueOnce({ data: [attempt] });
    const post = jest
      .spyOn(apiClient, 'post')
      .mockResolvedValueOnce({ data: question })
      .mockResolvedValueOnce({ data: [question] })
      .mockResolvedValueOnce({ data: assessment })
      .mockResolvedValueOnce({ data: attempt });
    const patch = jest.spyOn(apiClient, 'patch').mockResolvedValue({ data: assessment });
    const questionRequest = {
      prompt: 'Question?',
      options: ['One', 'Two', 'Three', 'Four'],
      correctAnswers: [0],
      type: 'SINGLE_CHOICE',
      points: 1,
    };
    const answer = [{ questionId, selectedOptions: [1] }];
    const assessmentRequest = { title: 'Quiz', questionIds: [questionId], attemptLimit: 2 };

    await expect(assignmentService.listQuestionBank(courseId)).resolves.toMatchObject([
      { id: questionId, courseId, optionB: 'Two', correctOption: 'B', points: 3 },
    ]);
    await assignmentService.createQuestion(courseId, {
      prompt: 'Question?',
      optionA: 'One',
      optionB: 'Two',
      optionC: 'Three',
      optionD: 'Four',
      correctOption: 'A',
      points: 1,
    });
    await assignmentService.createQuestions(courseId, [
      {
        prompt: 'Question?',
        optionA: 'One',
        optionB: 'Two',
        optionC: 'Three',
        optionD: 'Four',
        correctOption: 'A',
        points: 1,
      },
    ]);
    await assignmentService.deleteQuestion(questionId);
    await assignmentService.listAssessments(courseId);
    await expect(assignmentService.getAssessment(assessmentId)).resolves.toMatchObject({
      id: assessmentId,
      questions: [{ id: questionId, optionB: 'Two', points: 3 }],
    });
    await assignmentService.createAssessment(courseId, assessmentRequest);
    await assignmentService.publishAssessment(assessmentId);
    await assignmentService.archiveAssessment(assessmentId);
    await assignmentService.deleteDraft(assessmentId);
    await expect(assignmentService.submitAttempt(assessmentId, answer, learnerId)).resolves.toMatchObject({
      scorePoints: 3,
      maximumPoints: 3,
      scorePercent: 100,
      answers: [{ selectedOptions: [1], correctAnswers: [1], pointsAwarded: 3 }],
    });
    await expect(assignmentService.listMyAttempts(assessmentId, learnerId)).resolves.toHaveLength(1);
    await expect(assignmentService.listTrainerResults(assessmentId)).resolves.toMatchObject([
      { learnerId, learnerName: `Learner ${learnerId}`, scorePoints: 3 },
    ]);

    expect(get.mock.calls.map(([url]) => url)).toEqual([
      `/courses/${courseId}/question-bank`,
      `/courses/${courseId}/assessments`,
      `/assessments/${assessmentId}`,
      `/assessments/${assessmentId}/questions`,
      `/assessments/${assessmentId}/attempts`,
      `/assessments/${assessmentId}/results`,
    ]);
    expect(post.mock.calls.map(([url]) => url)).toEqual([
      `/courses/${courseId}/question-bank`,
      `/courses/${courseId}/question-bank/batch`,
      `/courses/${courseId}/assessments`,
      `/assessments/${assessmentId}/attempts`,
    ]);
    expect(post).toHaveBeenNthCalledWith(1, `/courses/${courseId}/question-bank`, questionRequest);
    expect(post).toHaveBeenNthCalledWith(3, `/courses/${courseId}/assessments`, assessmentRequest);
    expect(post).toHaveBeenNthCalledWith(4, `/assessments/${assessmentId}/attempts`, {
      answers: [{ questionId, selectedOptions: [1] }],
    });
    expect(patch).toHaveBeenCalledWith(`/assessments/${assessmentId}/publish`);
    expect(patch).toHaveBeenCalledWith(`/assessments/${assessmentId}/archive`);
    expect(remove.mock.calls.map(([url]) => url)).toEqual([
      `/question-bank/${questionId}`,
      `/assessments/${assessmentId}`,
    ]);
  });

  test('does not invent an answer key for saved attempts without answer details', async () => {
    const assessmentId = 'd8f81a38-6948-4cf5-b85f-188cb0b0c1a6';
    const questionId = 'e8b71a38-6948-4cf5-b85f-188cb0b0c1a7';
    jest.spyOn(apiClient, 'get').mockResolvedValue({
      data: [
        {
          id: 'f8a71a38-6948-4cf5-b85f-188cb0b0c1a8',
          assessmentId,
          learnerId: '00000000-0000-4000-8000-000000000008',
          attemptNumber: 1,
          score: 1,
          maximumScore: 1,
          passed: true,
          submittedAt: '2026-11-25T10:00:00.000Z',
          answers: [
            {
              questionId,
              selectedOptions: [1],
              correct: true,
              pointsAwarded: 1,
            },
          ],
        },
      ],
    });

    await expect(
      assignmentService.listMyAttempts(assessmentId, '00000000-0000-4000-8000-000000000008'),
    ).resolves.toMatchObject([{ answers: [{ selectedOptions: [1], correctAnswers: undefined }] }]);
  });

  test('preserves all multi-choice options and submits every selected answer', async () => {
    const assessmentId = 'd8f81a38-6948-4cf5-b85f-188cb0b0c1a6';
    const questionId = 'e8b71a38-6948-4cf5-b85f-188cb0b0c1a7';
    const learnerId = '00000000-0000-4000-8000-000000000008';
    const assessment = {
      id: assessmentId,
      courseId: 'c8c0b21c-c7bc-4b67-8f5c-b93d432aef61',
      title: 'Multi-choice quiz',
      status: 'PUBLISHED',
      attemptLimit: 1,
    };
    const question = {
      id: questionId,
      position: 1,
      prompt: 'Select all correct options',
      type: 'MULTI_CHOICE',
      options: ['One', 'Two', 'Three', 'Four', 'Five'],
      correctAnswers: [0, 4],
      points: 2,
    };
    const attempt = {
      id: 'f8a71a38-6948-4cf5-b85f-188cb0b0c1a8',
      assessmentId,
      learnerId,
      attemptNumber: 1,
      score: 2,
      maximumScore: 2,
      passed: true,
      submittedAt: '2026-11-25T10:00:00.000Z',
      answers: [{
        questionId,
        selectedOptions: [0, 4],
        correctAnswers: [0, 4],
        correct: true,
        pointsAwarded: 2,
      }],
    };
    jest.spyOn(apiClient, 'get')
      .mockResolvedValueOnce({ data: assessment })
      .mockResolvedValueOnce({ data: [question] });
    const post = jest.spyOn(apiClient, 'post').mockResolvedValue({ data: attempt });

    const paper = await assignmentService.getAssessment(assessmentId);
    expect(paper.questions[0]).toMatchObject({
      type: 'MULTI_CHOICE',
      options: question.options,
      correctAnswers: [0, 4],
    });
    await expect(
      assignmentService.submitAttempt(
        assessmentId,
        [{ questionId, selectedOptions: [0, 4] }],
        learnerId,
      ),
    ).resolves.toMatchObject({
      answers: [{ selectedOptions: [0, 4], correctAnswers: [0, 4] }],
    });
    expect(post).toHaveBeenCalledWith(`/assessments/${assessmentId}/attempts`, {
      answers: [{ questionId, selectedOptions: [0, 4] }],
    });
  });

  test('loads persisted AI-draft review metadata from the owner-only endpoint', async () => {
    const assessmentId = 'd8f81a38-6948-4cf5-b85f-188cb0b0c1a6';
    const questionId = 'e8b71a38-6948-4cf5-b85f-188cb0b0c1a7';
    const get = jest.spyOn(apiClient, 'get').mockResolvedValue({
      data: [{
        id: questionId,
        position: 2,
        prompt: 'Persisted question?',
        options: ['One', 'Two', 'Three', 'Four', 'Five'],
        correctAnswers: [4],
        source: 'AI_DRAFT',
        status: 'DRAFT',
      }],
    });

    await expect(assignmentService.listAIDraftQuestions(assessmentId)).resolves.toEqual([{
      id: questionId,
      position: 2,
      prompt: 'Persisted question?',
      options: ['One', 'Two', 'Three', 'Four', 'Five'],
      correctIndex: 4,
      status: 'DRAFT',
    }]);
    expect(get).toHaveBeenCalledWith(`/assessments/${assessmentId}/review-questions`);
  });

  test('loads lesson choices and calls the enrolment-assessment AI draft and approval endpoints', async () => {
    const courseId = 'c8c0b21c-c7bc-4b67-8f5c-b93d432aef61';
    const assessmentId = 'd8f81a38-6948-4cf5-b85f-188cb0b0c1a6';
    const questionId = 'b6f2502b-3ca4-46ef-a4f5-c4ee4aebf581';
    const lessonId = 'f7f2502b-3ca4-46ef-a4f5-c4ee4aebf580';
    const get = jest.spyOn(apiClient, 'get').mockResolvedValue({
      data: [{ lessons: [{ id: lessonId, title: 'Variables' }] }],
    });
    const post = jest.spyOn(apiClient, 'post').mockResolvedValue({
      data: [
        {
          id: questionId,
          position: 1,
          prompt: 'What is a variable?',
          options: ['A named value', 'A loop'],
          correctIndex: 0,
          status: 'DRAFT',
        },
      ],
    });
    const patch = jest.spyOn(apiClient, 'patch').mockResolvedValue({
      data: {
        id: questionId,
        position: 1,
        prompt: 'What is a variable?',
        options: ['A named value', 'A loop'],
        correctAnswers: [0],
        status: 'APPROVED',
      },
    });

    await expect(assignmentService.listAIDraftLessons(courseId, 'Java')).resolves.toEqual([
      { id: lessonId, title: 'Variables' },
    ]);
    await expect(
      assignmentService.draftAssessmentQuestions(assessmentId, lessonId, 5),
    ).resolves.toMatchObject([{ id: questionId, correctIndex: 0, status: 'DRAFT' }]);
    await expect(
      assignmentService.approveAIDraftQuestion(assessmentId, questionId),
    ).resolves.toMatchObject({
      id: questionId,
      correctIndex: 0,
      status: 'APPROVED',
    });

    expect(get).toHaveBeenCalledWith(`/courses/${courseId}/modules`);
    expect(post).toHaveBeenCalledWith(`/assessments/${assessmentId}/questions/ai-draft`, {
      lessonId,
      count: 5,
    });
    expect(patch).toHaveBeenCalledWith(
      `/assessments/${assessmentId}/questions/${questionId}/approve`,
    );
  });

  test('returns unsaved AI suggestions as editable question-bank questions', async () => {
    const courseId = 'c8c0b21c-c7bc-4b67-8f5c-b93d432aef61';
    const lessonId = 'd8f81a38-6948-4cf5-b85f-188cb0b0c1a6';
    jest.spyOn(apiClient, 'get').mockResolvedValue({
      data: { content: [{ id: courseId, title: 'Java Fundamentals' }] },
    });
    const post = jest.spyOn(apiClient, 'post').mockResolvedValue({
      data: [{
        prompt: 'What is a variable?',
        options: ['A value', 'A loop', 'A method', 'A package'],
        correctIndex: 2,
      }],
    });

    await expect(
      assignmentService.draftQuestionBankQuestions(1, lessonId, 1, 'Java Fundamentals'),
    ).resolves.toEqual([{
      prompt: 'What is a variable?',
      optionA: 'A value',
      optionB: 'A loop',
      optionC: 'A method',
      optionD: 'A package',
      correctOption: 'C',
      points: 1,
    }]);

    expect(post).toHaveBeenCalledWith('/assessments/ai-drafts', {
      courseId,
      lessonId,
      count: 1,
    });
  });
});
