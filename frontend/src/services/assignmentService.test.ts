import { assignmentService } from './assignmentService';
import * as contentService from './contentService';

describe('assignmentService mock', () => {
  beforeEach(() => localStorage.clear());

  test('resolves mock course lesson choices with the content service string id', async () => {
    const getCourseContent = jest.spyOn(contentService, 'getCourseContent').mockResolvedValue([]);

    await expect(assignmentService.listAIDraftLessons(1)).resolves.toEqual([]);
    expect(getCourseContent).toHaveBeenCalledWith('1');
  });

  test('hides answer keys from learners and grades a submitted attempt', async () => {
    const available = await assignmentService.listAssessments(1);
    const paper = await assignmentService.getAssessment(available[0].id);

    expect(paper.questions[0].correctOption).toBeUndefined();
    const result = await assignmentService.submitAttempt(
      paper.id,
      [{ questionId: paper.questions[0].id, selectedOptions: [0] }],
      '00000000-0000-4000-8000-000000000008',
    );
    expect(result).toMatchObject({
      attemptNumber: 1,
      scorePoints: 2,
      maximumPoints: 2,
      scorePercent: 100,
    });
    expect(result.answers[0]).toMatchObject({
      selectedOptions: [0],
      correctAnswers: [0],
      correct: true,
    });

    await expect(
      assignmentService.submitAttempt(
        paper.id,
        [{ questionId: paper.questions[0].id, selectedOptions: [1] }],
        '00000000-0000-4000-8000-000000000008',
      ),
    ).rejects.toThrow('attempt limit');
    expect(await assignmentService.listTrainerResults(paper.id)).toMatchObject([
      { learnerId: '00000000-0000-4000-8000-000000000008', scorePoints: 2 },
    ]);
  });

  test('creates several bank questions and keeps each attempt with the learner', async () => {
    const questions = await assignmentService.createQuestions(2, [
      {
        prompt: 'Question one?',
        optionA: 'One',
        optionB: 'Two',
        optionC: 'Three',
        optionD: 'Four',
        correctOption: 'A',
        points: 1,
      },
      {
        prompt: 'Question two?',
        optionA: 'One',
        optionB: 'Two',
        optionC: 'Three',
        optionD: 'Four',
        correctOption: 'B',
        points: 2,
      },
    ]);
    expect(questions).toHaveLength(2);
    expect(await assignmentService.listQuestionBank(2)).toHaveLength(2);

    const draft = await assignmentService.createAssessment(2, {
      title: 'Two questions',
      attemptLimit: 2,
      questionIds: questions.map((question) => question.id),
    });
    const published = await assignmentService.publishAssessment(draft.id);
    const paper = await assignmentService.getAssessment(published.id);
    const first = await assignmentService.submitAttempt(
      paper.id,
      paper.questions.map((question) => ({ questionId: question.id, selectedOptions: [0] })),
      '00000000-0000-4000-8000-000000000042',
    );
    const second = await assignmentService.submitAttempt(
      paper.id,
      paper.questions.map((question) => ({ questionId: question.id, selectedOptions: [1] })),
      '00000000-0000-4000-8000-000000000042',
    );

    expect(first.attemptNumber).toBe(1);
    expect(second.attemptNumber).toBe(2);
    expect(
      await assignmentService.listMyAttempts(paper.id, '00000000-0000-4000-8000-000000000042'),
    ).toHaveLength(2);
    await expect(
      assignmentService.submitAttempt(
        paper.id,
        paper.questions.map((question) => ({ questionId: question.id, selectedOptions: [0] })),
        '00000000-0000-4000-8000-000000000042',
      ),
    ).rejects.toThrow('attempt limit');
  });

  test('lets trainers create a question and publish a draft assessment', async () => {
    const question = await assignmentService.createQuestion(1, {
      prompt: 'New question?',
      optionA: 'One',
      optionB: 'Two',
      optionC: 'Three',
      optionD: 'Four',
      correctOption: 'B',
      points: 3,
    });
    const draft = await assignmentService.createAssessment(1, {
      title: 'New quiz',
      questionIds: [question.id],
    });

    expect(draft.status).toBe('DRAFT');
    expect((await assignmentService.publishAssessment(draft.id)).status).toBe('PUBLISHED');
  });

  test('protects questions used by assessments and allows deleting unused questions and drafts', async () => {
    const unusedQuestion = await assignmentService.createQuestion(2, {
      prompt: 'Unused question?',
      optionA: 'One',
      optionB: 'Two',
      optionC: 'Three',
      optionD: 'Four',
      correctOption: 'A',
      points: 1,
    });
    await assignmentService.deleteQuestion(unusedQuestion.id);
    await expect(assignmentService.listQuestionBank(2)).resolves.toEqual([]);

    const assessment = (await assignmentService.listAssessments(1))[0];
    await expect(assignmentService.deleteQuestion(101)).rejects.toThrow('used by an assessment');
    await expect(assignmentService.deleteDraft(assessment.id)).rejects.toThrow('Only draft');

    const question = await assignmentService.createQuestion(1, {
      prompt: 'Another new question?',
      optionA: 'One',
      optionB: 'Two',
      optionC: 'Three',
      optionD: 'Four',
      correctOption: 'A',
      points: 1,
    });
    const draft = await assignmentService.createAssessment(1, {
      title: 'Draft quiz',
      questionIds: [question.id],
    });
    await assignmentService.deleteDraft(draft.id);
    await expect(assignmentService.listAssessments(1)).resolves.toHaveLength(1);
  });

  test('rejects invalid stored data and empty or cross-course question requests', async () => {
    localStorage.setItem('lms-assignment-data', 'null');
    await expect(assignmentService.listAssessments(1)).rejects.toThrow(
      'Saved assessment data is invalid.',
    );
    localStorage.setItem(
      'lms-assignment-data',
      JSON.stringify({
        questions: [],
        assessments: [],
        attempts: {},
      }),
    );
    await expect(assignmentService.listAssessments(1)).rejects.toThrow(
      'Saved assessment data is invalid.',
    );

    localStorage.clear();
    await expect(assignmentService.createQuestions(1, [])).rejects.toThrow(
      'Add at least one question.',
    );
    await expect(
      assignmentService.createAssessment(1, {
        title: 'Wrong course',
        questionIds: [999],
      }),
    ).rejects.toThrow('All questions must belong to this course.');
  });

  test('reports missing assessments and prevents invalid status transitions and draft deletion', async () => {
    await expect(assignmentService.getAssessment(999)).rejects.toThrow('Assessment was not found.');
    await expect(assignmentService.publishAssessment(999)).rejects.toThrow(
      'Assessment was not found.',
    );
    await expect(assignmentService.archiveAssessment(999)).rejects.toThrow(
      'Assessment was not found.',
    );
    await expect(assignmentService.deleteDraft(999)).rejects.toThrow('Assessment was not found.');
    await expect(assignmentService.deleteDraft(201)).rejects.toThrow(
      'Only draft assessments can be deleted.',
    );
    await assignmentService.archiveAssessment(201);
    await expect(assignmentService.publishAssessment(201)).rejects.toThrow(
      'This assessment cannot change to the requested status.',
    );
    await expect(assignmentService.archiveAssessment(201)).rejects.toThrow(
      'This assessment cannot change to the requested status.',
    );
  });

  test('rejects unavailable assessments, incomplete, duplicate, and unrelated answers', async () => {
    await expect(
      assignmentService.submitAttempt(999, [], '00000000-0000-4000-8000-000000000008'),
    ).rejects.toThrow('This assessment is not available.');
    const draft = await assignmentService.createAssessment(1, {
      title: 'Draft quiz',
      questionIds: [101],
    });
    await expect(
      assignmentService.submitAttempt(draft.id, [], '00000000-0000-4000-8000-000000000008'),
    ).rejects.toThrow('This assessment is not available.');

    const published = await assignmentService.publishAssessment(draft.id);
    await expect(
      assignmentService.submitAttempt(published.id, [], '00000000-0000-4000-8000-000000000008'),
    ).rejects.toThrow('Submit one answer for every question.');
    await expect(
      assignmentService.submitAttempt(
        published.id,
        [
          { questionId: 101, selectedOptions: [0] },
          { questionId: 101, selectedOptions: [1] },
        ],
        '00000000-0000-4000-8000-000000000008',
      ),
    ).rejects.toThrow('Submit one answer for every question.');
    await expect(
      assignmentService.submitAttempt(
        published.id,
        [{ questionId: 999, selectedOptions: [0] }],
        '00000000-0000-4000-8000-000000000008',
      ),
    ).rejects.toThrow('An answer refers to a question outside this assessment.');
  });

  test('uses the zero-points score and answer-key fallbacks', async () => {
    await assignmentService.listAssessments(1);
    const state = JSON.parse(localStorage.getItem('lms-assignment-data') ?? '{}');
    state.assessments[0].questions[0].points = 0;
    delete state.assessments[0].questions[0].correctOption;
    localStorage.setItem('lms-assignment-data', JSON.stringify(state));

    const result = await assignmentService.submitAttempt(
      201,
      [{ questionId: 101, selectedOptions: [0] }],
      '00000000-0000-4000-8000-000000000008',
    );
    expect(result).toMatchObject({
      scorePoints: 0,
      maximumPoints: 0,
      scorePercent: 0,
      answers: [
        {
          selectedOptions: [0],
          correctAnswers: [],
          correct: false,
          pointsAwarded: 0,
        },
      ],
    });
  });
});
