import { apiClient } from '../api/client';
import { resolveBackendCourseId } from './courseIdResolver';
import { MOCK_ENROLMENT } from './env';
import type { components } from '../api/types/enrolment-assessment-service';

export type AnswerOption = 'A' | 'B' | 'C' | 'D';
export type AssessmentStatus = 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
export type ResourceId = number | string;

type ApiAssessment = components['schemas']['Assessment'];
type ApiAssessmentQuestion = components['schemas']['AssessmentQuestion'];
type ApiQuestion = components['schemas']['Question'];
type ApiAttempt = components['schemas']['Attempt'];

export interface Question {
  id: ResourceId;
  courseId: ResourceId;
  prompt: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  correctOption?: AnswerOption;
  points: number;
  options?: string[];
  type?: ApiAssessmentQuestion['type'];
}

export interface AssessmentSummary {
  id: ResourceId;
  courseId: ResourceId;
  title: string;
  description: string | null;
  status: AssessmentStatus;
  attemptLimit: number;
  publishedAt?: string | null;
  passMark?: number;
}

export interface AssessmentPaper extends AssessmentSummary {
  questions: Question[];
}

export interface AttemptAnswer {
  questionId: ResourceId;
  selectedOption: AnswerOption;
}

export interface AttemptResult {
  id: ResourceId;
  assessmentId: ResourceId;
  attemptNumber: number;
  scorePoints: number;
  maximumPoints: number;
  scorePercent: number;
  passed?: boolean;
  submittedAt: string;
  answers: Array<{
    questionId: ResourceId;
    selectedOption: AnswerOption;
    correctOption: AnswerOption;
    correct: boolean;
    pointsAwarded: number;
  }>;
}

export interface TrainerAttemptResult extends AttemptResult {
  learnerId: string;
  learnerName: string;
}

export interface NewQuestion {
  prompt: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  correctOption: AnswerOption;
  points: number;
}

export interface NewAssessment {
  title: string;
  description?: string;
  attemptLimit?: number;
  questionIds: ResourceId[];
}

interface MockState {
  questions: Question[];
  assessments: AssessmentPaper[];
  attempts: Array<AttemptResult & { learnerId: string }>;
}

const MOCK_STORAGE_KEY = 'lms-assignment-data';
const seededMockState: MockState = {
  questions: [
    {
      id: 101,
      courseId: 1,
      prompt: 'Which Java type stores whole numbers?',
      optionA: 'int',
      optionB: 'String',
      optionC: 'boolean',
      optionD: 'double',
      correctOption: 'A',
      points: 2,
    },
  ],
  assessments: [
    {
      id: 201,
      courseId: 1,
      title: 'Java basics quiz',
      description: 'Check your understanding of Java types.',
      status: 'PUBLISHED',
      attemptLimit: 1,
      questions: [
        {
          id: 101,
          courseId: 1,
          prompt: 'Which Java type stores whole numbers?',
          optionA: 'int',
          optionB: 'String',
          optionC: 'boolean',
          optionD: 'double',
          correctOption: 'A',
          points: 2,
        },
      ],
    },
  ],
  attempts: [],
};

function readMockState(): MockState {
  const saved = localStorage.getItem(MOCK_STORAGE_KEY);
  if (!saved) {
    localStorage.setItem(MOCK_STORAGE_KEY, JSON.stringify(seededMockState));
    return JSON.parse(JSON.stringify(seededMockState)) as MockState;
  }
  const value: unknown = JSON.parse(saved);
  if (!isMockState(value)) throw new Error('Saved assessment data is invalid.');
  return value;
}

function isMockState(value: unknown): value is MockState {
  if (!value || typeof value !== 'object') return false;
  const state = value as Partial<MockState>;
  return (
    Array.isArray(state.questions) &&
    Array.isArray(state.assessments) &&
    Array.isArray(state.attempts)
  );
}

function saveMockState(state: MockState): void {
  localStorage.setItem(MOCK_STORAGE_KEY, JSON.stringify(state));
}

function nextId(numbers: ResourceId[]): number {
  return (
    numbers.reduce<number>(
      (largest, number) => (typeof number === 'number' ? Math.max(largest, number) : largest),
      0,
    ) + 1
  );
}

function mockNotFound(): never {
  throw new Error('Assessment was not found.');
}

function mapApiAssessment(assessment: ApiAssessment): AssessmentSummary {
  return {
    id: assessment.id,
    courseId: assessment.courseId,
    title: assessment.title,
    description: null,
    status: assessment.status,
    attemptLimit: assessment.attemptLimit,
    publishedAt: assessment.publishedAt,
    passMark: assessment.passMark,
  };
}

function optionForIndex(index: number | undefined): AnswerOption | undefined {
  return index === undefined
    ? undefined
    : (['A', 'B', 'C', 'D'][index] as AnswerOption | undefined);
}

function mapApiQuestion(
  question: ApiAssessmentQuestion | ApiQuestion,
  courseId: ResourceId,
): Question {
  const correctAnswers = 'correctAnswers' in question ? question.correctAnswers : [];
  return {
    id: question.id,
    courseId,
    prompt: question.prompt,
    optionA: question.options[0] ?? '',
    optionB: question.options[1] ?? '',
    optionC: question.options[2] ?? '',
    optionD: question.options[3] ?? '',
    correctOption: optionForIndex(correctAnswers[0]),
    points: 1,
    options: question.options,
    type: question.type,
  };
}

function mapApiAttempt(attempt: ApiAttempt): AttemptResult {
  return {
    id: attempt.id,
    assessmentId: attempt.assessmentId,
    attemptNumber: attempt.attemptNumber,
    scorePoints: attempt.score,
    maximumPoints: attempt.maximumScore,
    scorePercent:
      attempt.maximumScore === 0
        ? 0
        : Math.round((attempt.score / attempt.maximumScore) * 10000) / 100,
    passed: attempt.passed,
    submittedAt: attempt.submittedAt,
    answers: [],
  };
}

function unsupportedApiOperation(operation: string): never {
  throw new Error(`${operation} is not available in the assessment backend.`);
}

export const assignmentService = {
  async listQuestionBank(courseId: ResourceId): Promise<Question[]> {
    if (!MOCK_ENROLMENT) {
      return unsupportedApiOperation('A shared question bank');
    }
    return readMockState().questions.filter((question) => question.courseId === courseId);
  },

  async createQuestion(courseId: ResourceId, question: NewQuestion): Promise<Question> {
    if (!MOCK_ENROLMENT) {
      return unsupportedApiOperation('Creating a question outside an assessment draft');
    }
    const state = readMockState();
    const created = { ...question, id: nextId(state.questions.map((item) => item.id)), courseId };
    state.questions.push(created);
    saveMockState(state);
    return created;
  },

  async createQuestions(courseId: ResourceId, questions: NewQuestion[]): Promise<Question[]> {
    if (!MOCK_ENROLMENT) {
      return unsupportedApiOperation('Creating questions outside an assessment draft');
    }
    if (questions.length === 0) throw new Error('Add at least one question.');
    const state = readMockState();
    let questionId = nextId(state.questions.map((item) => item.id));
    const created = questions.map((question) => ({
      ...question,
      id: questionId++,
      courseId,
    }));
    state.questions.push(...created);
    saveMockState(state);
    return created;
  },

  async deleteQuestion(questionId: ResourceId): Promise<void> {
    if (!MOCK_ENROLMENT) {
      return unsupportedApiOperation('Deleting a question from a shared question bank');
    }
    const state = readMockState();
    if (
      state.assessments.some((assessment) =>
        assessment.questions.some((question) => question.id === questionId),
      )
    ) {
      throw new Error('A question used by an assessment cannot be deleted.');
    }
    state.questions = state.questions.filter((question) => question.id !== questionId);
    saveMockState(state);
  },

  async listAssessments(courseId: ResourceId, courseTitle?: string): Promise<AssessmentSummary[]> {
    if (!MOCK_ENROLMENT) {
      const backendCourseId = await resolveBackendCourseId(courseId, courseTitle);
      const { data } = await apiClient.get<ApiAssessment[]>(
        `/courses/${encodeURIComponent(backendCourseId)}/assessments`,
      );
      return data.map(mapApiAssessment);
    }
    return readMockState()
      .assessments.filter((assessment) => assessment.courseId === courseId)
      .map(summaryOf);
  },

  async getAssessment(assessmentId: ResourceId): Promise<AssessmentPaper> {
    if (!MOCK_ENROLMENT) {
      const id = encodeURIComponent(String(assessmentId));
      const { data: assessment } = await apiClient.get<ApiAssessment>(`/assessments/${id}`);
      const { data: questions } = await apiClient.get<ApiAssessmentQuestion[]>(
        `/assessments/${id}/questions`,
      );
      return {
        ...mapApiAssessment(assessment),
        questions: questions.map((question) => mapApiQuestion(question, assessment.courseId)),
      };
    }
    const assessment = readMockState().assessments.find((item) => item.id === assessmentId);
    if (!assessment) return mockNotFound();
    return {
      ...assessment,
      questions: assessment.questions.map((question) => {
        const learnerQuestion = { ...question };
        delete learnerQuestion.correctOption;
        return learnerQuestion;
      }),
    };
  },

  async createAssessment(courseId: ResourceId, request: NewAssessment): Promise<AssessmentSummary> {
    if (!MOCK_ENROLMENT) {
      const backendCourseId = await resolveBackendCourseId(courseId);
      const { data } = await apiClient.post<ApiAssessment>(
        `/courses/${encodeURIComponent(backendCourseId)}/assessments`,
        {
          title: request.title,
          attemptLimit: request.attemptLimit,
          questionIds: request.questionIds.map(String),
        },
      );
      return mapApiAssessment(data);
    }
    const state = readMockState();
    const questions = request.questionIds.map((id) => {
      const question = state.questions.find((item) => item.id === id && item.courseId === courseId);
      if (!question) throw new Error('All questions must belong to this course.');
      return { ...question };
    });
    const assessment: AssessmentPaper = {
      id: nextId(state.assessments.map((item) => item.id)),
      courseId,
      title: request.title,
      description: request.description ?? null,
      status: 'DRAFT',
      attemptLimit: request.attemptLimit ?? 1,
      questions,
    };
    state.assessments.push(assessment);
    saveMockState(state);
    return summaryOf(assessment);
  },

  async addQuestionToAssessment(
    assessmentId: ResourceId,
    question: NewQuestion,
  ): Promise<Question> {
    if (!MOCK_ENROLMENT) {
      const { data } = await apiClient.post<ApiQuestion>(
        `/assessments/${encodeURIComponent(String(assessmentId))}/questions`,
        {
          prompt: question.prompt,
          options: [question.optionA, question.optionB, question.optionC, question.optionD],
          correctAnswers: [['A', 'B', 'C', 'D'].indexOf(question.correctOption)],
          type: 'SINGLE_CHOICE',
        },
      );
      const assessment = await apiClient.get<ApiAssessment>(
        `/assessments/${encodeURIComponent(String(assessmentId))}`,
      );
      return mapApiQuestion(data, assessment.data.courseId);
    }
    const state = readMockState();
    const assessment = state.assessments.find((item) => item.id === assessmentId);
    if (!assessment) return mockNotFound();
    const created: Question = {
      ...question,
      id: nextId(state.questions.map((item) => item.id)),
      courseId: assessment.courseId,
      options: [question.optionA, question.optionB, question.optionC, question.optionD],
    };
    assessment.questions.push(created);
    state.questions.push(created);
    saveMockState(state);
    return created;
  },

  async approveAssessmentQuestion(assessmentId: ResourceId, questionId: ResourceId): Promise<void> {
    if (!MOCK_ENROLMENT) {
      await apiClient.patch(
        `/assessments/${encodeURIComponent(String(assessmentId))}/questions/${encodeURIComponent(String(questionId))}/approve`,
      );
      return;
    }
    const assessment = readMockState().assessments.find((item) => item.id === assessmentId);
    if (!assessment?.questions.some((question) => question.id === questionId))
      return mockNotFound();
  },

  async publishAssessment(assessmentId: ResourceId): Promise<AssessmentSummary> {
    if (!MOCK_ENROLMENT) {
      const { data } = await apiClient.patch<ApiAssessment>(
        `/assessments/${encodeURIComponent(String(assessmentId))}/publish`,
      );
      return mapApiAssessment(data);
    }
    return changeMockAssessmentStatus(assessmentId, 'PUBLISHED');
  },

  async archiveAssessment(assessmentId: ResourceId): Promise<AssessmentSummary> {
    if (!MOCK_ENROLMENT) {
      return unsupportedApiOperation('Archiving an assessment');
    }
    return changeMockAssessmentStatus(assessmentId, 'ARCHIVED');
  },

  async deleteDraft(assessmentId: ResourceId): Promise<void> {
    if (!MOCK_ENROLMENT) {
      return unsupportedApiOperation('Deleting a draft assessment');
    }
    const state = readMockState();
    const assessment = state.assessments.find((item) => item.id === assessmentId);
    if (!assessment) throw new Error('Assessment was not found.');
    if (assessment.status !== 'DRAFT') throw new Error('Only draft assessments can be deleted.');
    state.assessments = state.assessments.filter((item) => item.id !== assessmentId);
    saveMockState(state);
  },

  async submitAttempt(
    assessmentId: ResourceId,
    answers: AttemptAnswer[],
    learnerId: string,
  ): Promise<AttemptResult> {
    if (!MOCK_ENROLMENT) {
      const request = {
        answers: answers.map((answer) => ({
          questionId: String(answer.questionId),
          selectedOptions: [['A', 'B', 'C', 'D'].indexOf(answer.selectedOption)],
        })),
      };
      const { data } = await apiClient.post<ApiAttempt>(
        `/assessments/${encodeURIComponent(String(assessmentId))}/attempts`,
        request,
      );
      return mapApiAttempt(data);
    }
    const state = readMockState();
    const assessment = state.assessments.find((item) => item.id === assessmentId);
    if (!assessment || assessment.status !== 'PUBLISHED') {
      throw new Error('This assessment is not available.');
    }
    const previousAttempts = state.attempts.filter(
      (attempt) => attempt.assessmentId === assessmentId && attempt.learnerId === learnerId,
    );
    if (previousAttempts.length >= assessment.attemptLimit) {
      throw new Error('The attempt limit for this assessment has been reached.');
    }
    if (
      answers.length !== assessment.questions.length ||
      new Set(answers.map((answer) => answer.questionId)).size !== assessment.questions.length
    ) {
      throw new Error('Submit one answer for every question.');
    }
    const results = assessment.questions.map((question) => {
      const selected = answers.find((answer) => answer.questionId === question.id);
      const correct = selected?.selectedOption === question.correctOption;
      return {
        questionId: question.id,
        selectedOption: selected?.selectedOption ?? 'A',
        correctOption: question.correctOption ?? 'A',
        correct,
        pointsAwarded: correct ? question.points : 0,
      };
    });
    if (
      answers.some(
        (answer) => !assessment.questions.some((question) => question.id === answer.questionId),
      )
    ) {
      throw new Error('An answer refers to a question outside this assessment.');
    }
    const scorePoints = results.reduce((score, answer) => score + answer.pointsAwarded, 0);
    const maximumPoints = assessment.questions.reduce(
      (score, question) => score + question.points,
      0,
    );
    const created: AttemptResult & { learnerId: string } = {
      id: nextId(state.attempts.map((attempt) => attempt.id)),
      assessmentId,
      attemptNumber: previousAttempts.length + 1,
      scorePoints,
      maximumPoints,
      scorePercent:
        maximumPoints === 0 ? 0 : Math.round((scorePoints / maximumPoints) * 10000) / 100,
      submittedAt: new Date().toISOString(),
      answers: results,
      learnerId,
    };
    state.attempts.push(created);
    saveMockState(state);
    return created;
  },

  async listMyAttempts(assessmentId: ResourceId, learnerId: string): Promise<AttemptResult[]> {
    if (!MOCK_ENROLMENT) {
      const { data } = await apiClient.get<ApiAttempt[]>(
        `/assessments/${encodeURIComponent(String(assessmentId))}/attempts`,
      );
      return data.map(mapApiAttempt);
    }
    return readMockState().attempts.filter(
      (attempt) => attempt.assessmentId === assessmentId && attempt.learnerId === learnerId,
    );
  },

  async listTrainerResults(assessmentId: ResourceId): Promise<TrainerAttemptResult[]> {
    if (!MOCK_ENROLMENT) {
      return unsupportedApiOperation('Listing trainer assessment results');
    }
    return readMockState()
      .attempts.filter((attempt) => attempt.assessmentId === assessmentId)
      .map((attempt) => ({
        ...attempt,
        learnerName: `Learner ${attempt.learnerId}`,
      }));
  },
};

function summaryOf(assessment: AssessmentPaper): AssessmentSummary {
  return {
    id: assessment.id,
    courseId: assessment.courseId,
    title: assessment.title,
    description: assessment.description,
    status: assessment.status,
    attemptLimit: assessment.attemptLimit,
    publishedAt: assessment.publishedAt,
  };
}

function changeMockAssessmentStatus(
  assessmentId: ResourceId,
  status: AssessmentStatus,
): AssessmentSummary {
  const state = readMockState();
  const assessment = state.assessments.find((item) => item.id === assessmentId);
  if (!assessment) return mockNotFound();
  if (
    (status === 'PUBLISHED' && assessment.status !== 'DRAFT') ||
    (status === 'ARCHIVED' && assessment.status !== 'PUBLISHED')
  ) {
    throw new Error('This assessment cannot change to the requested status.');
  }
  assessment.status = status;
  saveMockState(state);
  return summaryOf(assessment);
}
