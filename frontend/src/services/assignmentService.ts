import { apiClient } from '../api/client';
import { MOCK_ENROLMENT } from './env';

export type AnswerOption = 'A' | 'B' | 'C' | 'D';
export type AssessmentStatus = 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';

export interface Question {
  id: number;
  courseId: number;
  prompt: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  correctOption?: AnswerOption;
  points: number;
}

export interface AssessmentSummary {
  id: number;
  courseId: number;
  title: string;
  description: string | null;
  status: AssessmentStatus;
  attemptLimit: number;
  publishedAt?: string | null;
}

export interface AssessmentPaper extends AssessmentSummary {
  questions: Question[];
}

export interface AttemptAnswer {
  questionId: number;
  selectedOption: AnswerOption;
}

export interface AttemptResult {
  id: number;
  assessmentId: number;
  attemptNumber: number;
  scorePoints: number;
  maximumPoints: number;
  scorePercent: number;
  submittedAt: string;
  answers: Array<{
    questionId: number;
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
  questionIds: number[];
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

function nextId(numbers: number[]): number {
  return numbers.reduce((largest, number) => Math.max(largest, number), 0) + 1;
}

function mockNotFound(): never {
  throw new Error('Assessment was not found.');
}

export const assignmentService = {
  async listQuestionBank(courseId: number): Promise<Question[]> {
    if (!MOCK_ENROLMENT) {
      return (await apiClient.get<Question[]>(`/courses/${courseId}/question-bank`)).data;
    }
    return readMockState().questions.filter((question) => question.courseId === courseId);
  },

  async createQuestion(courseId: number, question: NewQuestion): Promise<Question> {
    if (!MOCK_ENROLMENT) {
      return (await apiClient.post<Question>(`/courses/${courseId}/question-bank`, question)).data;
    }
    const state = readMockState();
    const created = { ...question, id: nextId(state.questions.map((item) => item.id)), courseId };
    state.questions.push(created);
    saveMockState(state);
    return created;
  },

  async createQuestions(courseId: number, questions: NewQuestion[]): Promise<Question[]> {
    if (!MOCK_ENROLMENT) {
      return (
        await apiClient.post<Question[]>(`/courses/${courseId}/question-bank/batch`, questions)
      ).data;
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

  async deleteQuestion(questionId: number): Promise<void> {
    if (!MOCK_ENROLMENT) {
      await apiClient.delete(`/question-bank/${questionId}`);
      return;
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

  async listAssessments(courseId: number): Promise<AssessmentSummary[]> {
    if (!MOCK_ENROLMENT) {
      return (await apiClient.get<AssessmentSummary[]>(`/courses/${courseId}/assessments`)).data;
    }
    return readMockState()
      .assessments.filter((assessment) => assessment.courseId === courseId)
      .map(summaryOf);
  },

  async getAssessment(assessmentId: number): Promise<AssessmentPaper> {
    if (!MOCK_ENROLMENT) {
      return (await apiClient.get<AssessmentPaper>(`/assessments/${assessmentId}`)).data;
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

  async createAssessment(courseId: number, request: NewAssessment): Promise<AssessmentSummary> {
    if (!MOCK_ENROLMENT) {
      return (await apiClient.post<AssessmentSummary>(`/courses/${courseId}/assessments`, request))
        .data;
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

  async publishAssessment(assessmentId: number): Promise<AssessmentSummary> {
    if (!MOCK_ENROLMENT) {
      return (await apiClient.patch<AssessmentSummary>(`/assessments/${assessmentId}/publish`))
        .data;
    }
    return changeMockAssessmentStatus(assessmentId, 'PUBLISHED');
  },

  async archiveAssessment(assessmentId: number): Promise<AssessmentSummary> {
    if (!MOCK_ENROLMENT) {
      return (await apiClient.post<AssessmentSummary>(`/assessments/${assessmentId}/archive`)).data;
    }
    return changeMockAssessmentStatus(assessmentId, 'ARCHIVED');
  },

  async deleteDraft(assessmentId: number): Promise<void> {
    if (!MOCK_ENROLMENT) {
      await apiClient.delete(`/assessments/${assessmentId}`);
      return;
    }
    const state = readMockState();
    const assessment = state.assessments.find((item) => item.id === assessmentId);
    if (!assessment) throw new Error('Assessment was not found.');
    if (assessment.status !== 'DRAFT') throw new Error('Only draft assessments can be deleted.');
    state.assessments = state.assessments.filter((item) => item.id !== assessmentId);
    saveMockState(state);
  },

  async submitAttempt(
    assessmentId: number,
    answers: AttemptAnswer[],
    learnerId: string,
  ): Promise<AttemptResult> {
    if (!MOCK_ENROLMENT) {
      return (
        await apiClient.post<AttemptResult>(`/assessments/${assessmentId}/attempts`, { answers })
      ).data;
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

  async listMyAttempts(assessmentId: number, learnerId: string): Promise<AttemptResult[]> {
    if (!MOCK_ENROLMENT) {
      return (await apiClient.get<AttemptResult[]>(`/assessments/${assessmentId}/attempts`)).data;
    }
    return readMockState().attempts.filter(
      (attempt) => attempt.assessmentId === assessmentId && attempt.learnerId === learnerId,
    );
  },

  async listTrainerResults(assessmentId: number): Promise<TrainerAttemptResult[]> {
    if (!MOCK_ENROLMENT) {
      return (await apiClient.get<TrainerAttemptResult[]>(`/assessments/${assessmentId}/results`))
        .data;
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
  assessmentId: number,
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
