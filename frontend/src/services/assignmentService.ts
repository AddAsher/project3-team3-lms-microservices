import { apiClient } from '../api/client';
import { isBackendCourseUuid, resolveBackendCourseId } from './courseIdResolver';
import { getCourseContent } from './contentService';
import { MOCK_ENROLMENT } from './env';

export type EntityId = number | string;
export type AnswerOption = 'A' | 'B' | 'C' | 'D';
export type AssessmentQuestionType = 'SINGLE_CHOICE' | 'MULTI_CHOICE' | 'TRUE_FALSE';
export type AssessmentStatus = 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';

export interface Question {
  id: EntityId;
  courseId: EntityId;
  prompt: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  options?: string[];
  type?: AssessmentQuestionType;
  correctOption?: AnswerOption;
  correctAnswers?: number[];
  points: number;
}

export interface AssessmentSummary {
  id: EntityId;
  courseId: EntityId;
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
  questionId: EntityId;
  selectedOptions: number[];
}

export interface AttemptResult {
  id: EntityId;
  assessmentId: EntityId;
  attemptNumber: number;
  scorePoints: number;
  maximumPoints: number;
  scorePercent: number;
  submittedAt: string;
  answers: Array<{
    questionId: EntityId;
    selectedOptions: number[];
    correctAnswers?: number[];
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
  questionIds: EntityId[];
}

export interface DraftLessonChoice {
  id: EntityId;
  title: string;
}

export interface ManagedAssessmentCourse {
  id: EntityId;
  title: string;
  trainerId: string;
}

export interface AIDraftQuestion {
  id: EntityId;
  position: number;
  prompt: string;
  options: string[];
  correctIndex: number;
  status: 'DRAFT' | 'APPROVED';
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

function nextId(numbers: EntityId[]): number {
  return numbers.reduce<number>((largest, number) => Math.max(largest, Number(number)), 0) + 1;
}

function mockNotFound(): never {
  throw new Error('Assessment was not found.');
}

type ApiQuestion = {
  id: EntityId;
  assessmentId?: string | null;
  position?: number;
  prompt: string;
  type?: string;
  options?: string[];
  optionA?: string;
  optionB?: string;
  optionC?: string;
  optionD?: string;
  correctAnswers?: number[];
  points?: number;
};

type ApiAssessment = {
  id: EntityId;
  courseId?: EntityId;
  title: string;
  description?: string | null;
  status?: AssessmentStatus;
  attemptLimit?: number;
  publishedAt?: string | null;
  questions?: ApiQuestion[];
};

type ApiAssessmentQuestion = ApiQuestion;

type ApiManagedCourse = {
  id: string;
  title: string;
  trainerId: string;
};

type ApiManagedCoursePage = {
  content: ApiManagedCourse[];
  totalPages: number;
};

type ApiDraftQuestion = {
  id: EntityId;
  position: number;
  prompt: string;
  options: string[];
  correctIndex: number;
  status: 'DRAFT' | 'APPROVED';
};

type ApiReviewedQuestion = {
  id: EntityId;
  position: number;
  prompt: string;
  options: string[];
  correctAnswers: number[];
  source: 'MANUAL' | 'AI_DRAFT';
  status: 'DRAFT' | 'APPROVED';
};

type ApiAttemptAnswer = {
  questionId: string;
  selectedOptions: number[];
  correctAnswers?: number[];
  correct: boolean;
  pointsAwarded: number;
};

type ApiAttempt = {
  id: string;
  assessmentId: string;
  learnerId: string;
  attemptNumber: number;
  score: number;
  maximumScore: number;
  passed: boolean;
  submittedAt: string;
  answers: ApiAttemptAnswer[];
};

const answerOptions: AnswerOption[] = ['A', 'B', 'C', 'D'];

function fromApiQuestion(question: ApiQuestion, courseId: EntityId): Question {
  const options = question.options ?? [
    question.optionA ?? '',
    question.optionB ?? '',
    question.optionC ?? '',
    question.optionD ?? '',
  ];
  const type =
    question.type === 'MULTI_CHOICE' || question.type === 'TRUE_FALSE'
      ? question.type
      : 'SINGLE_CHOICE';
  return {
    id: question.id,
    courseId,
    prompt: question.prompt,
    optionA: options[0] ?? '',
    optionB: options[1] ?? '',
    optionC: options[2] ?? '',
    optionD: options[3] ?? '',
    options,
    type,
    correctOption:
      question.correctAnswers?.[0] === undefined
        ? undefined
        : (answerOptions[question.correctAnswers[0]] ?? 'A'),
    correctAnswers: question.correctAnswers,
    points: question.points ?? 1,
  };
}

function fromApiAssessment(
  assessment: ApiAssessment,
  fallbackCourseId: EntityId = '',
): AssessmentSummary {
  return {
    id: assessment.id,
    courseId: assessment.courseId ?? fallbackCourseId,
    title: assessment.title,
    description: assessment.description ?? null,
    status: assessment.status ?? 'PUBLISHED',
    attemptLimit: assessment.attemptLimit ?? 1,
    publishedAt: assessment.publishedAt,
  };
}

function fromApiAttempt(attempt: ApiAttempt): AttemptResult & { learnerId: string } {
  const answers = (attempt.answers ?? []).map((answer) => {
    return {
      questionId: answer.questionId,
      selectedOptions: answer.selectedOptions ?? [],
      correctAnswers: answer.correctAnswers,
      correct: answer.correct,
      pointsAwarded: answer.pointsAwarded ?? (answer.correct ? 1 : 0),
    };
  });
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
    submittedAt: attempt.submittedAt,
    answers,
    learnerId: attempt.learnerId,
  };
}

function toQuestionRequest(question: NewQuestion) {
  return {
    prompt: question.prompt,
    options: [question.optionA, question.optionB, question.optionC, question.optionD],
    correctAnswers: [answerOptions.indexOf(question.correctOption)],
    type: 'SINGLE_CHOICE',
    points: question.points,
  };
}

export const assignmentService = {
  isAIDraftingAvailable(): boolean {
    return !MOCK_ENROLMENT;
  },

  async listManagedCourses(): Promise<ManagedAssessmentCourse[]> {
    const courses: ApiManagedCourse[] = [];
    let page = 0;
    let totalPages = 1;
    while (page < totalPages) {
      const { data } = await apiClient.get<ApiManagedCoursePage>('/courses/manage', {
        params: { page, size: 100 },
      });
      courses.push(...data.content);
      totalPages = data.totalPages;
      page += 1;
    }
    return courses.map(({ id, title, trainerId }) => ({ id, title, trainerId }));
  },

  async listQuestionBank(courseId: EntityId): Promise<Question[]> {
    if (!MOCK_ENROLMENT) {
      const backendCourseId = await resolveBackendCourseId(courseId);
      const { data } = await apiClient.get<ApiQuestion[]>(
        `/courses/${encodeURIComponent(backendCourseId)}/question-bank`,
      );
      return data.map((question) => fromApiQuestion(question, backendCourseId));
    }
    return readMockState().questions.filter((question) => String(question.courseId) === String(courseId));
  },

  async createQuestion(courseId: EntityId, question: NewQuestion): Promise<Question> {
    if (!MOCK_ENROLMENT) {
      const backendCourseId = await resolveBackendCourseId(courseId);
      const { data } = await apiClient.post<ApiQuestion>(
        `/courses/${encodeURIComponent(backendCourseId)}/question-bank`,
        toQuestionRequest(question),
      );
      return fromApiQuestion(data, backendCourseId);
    }
    const state = readMockState();
    const created = {
      ...question,
      id: nextId(state.questions.map((item) => item.id)),
      courseId: Number(courseId),
    };
    state.questions.push(created);
    saveMockState(state);
    return created;
  },

  async createQuestions(courseId: EntityId, questions: NewQuestion[]): Promise<Question[]> {
    if (!MOCK_ENROLMENT) {
      const backendCourseId = await resolveBackendCourseId(courseId);
      const { data } = await apiClient.post<ApiQuestion[]>(
        `/courses/${encodeURIComponent(backendCourseId)}/question-bank/batch`,
        questions.map(toQuestionRequest),
      );
      return data.map((question) => fromApiQuestion(question, backendCourseId));
    }
    if (questions.length === 0) throw new Error('Add at least one question.');
    const state = readMockState();
    let questionId = nextId(state.questions.map((item) => item.id));
    const created = questions.map((question) => ({
      ...question,
      id: questionId++,
      courseId: Number(courseId),
    }));
    state.questions.push(...created);
    saveMockState(state);
    return created;
  },

  async deleteQuestion(questionId: EntityId): Promise<void> {
    if (!MOCK_ENROLMENT) {
      await apiClient.delete(`/question-bank/${encodeURIComponent(String(questionId))}`);
      return;
    }
    const state = readMockState();
    if (
      state.assessments.some((assessment) =>
        assessment.questions.some((question) => String(question.id) === String(questionId)),
      )
    ) {
      throw new Error('A question used by an assessment cannot be deleted.');
    }
    state.questions = state.questions.filter((question) => String(question.id) !== String(questionId));
    saveMockState(state);
  },

  async listAssessments(courseId: EntityId, courseTitle?: string): Promise<AssessmentSummary[]> {
    if (!MOCK_ENROLMENT) {
      const backendCourseId = await resolveBackendCourseId(courseId, courseTitle);
      const { data } = await apiClient.get<ApiAssessment[]>(
        `/courses/${encodeURIComponent(backendCourseId)}/assessments`,
      );
      return data.map((assessment) => fromApiAssessment(assessment, backendCourseId));
    }
    return readMockState()
      .assessments.filter((assessment) => String(assessment.courseId) === String(courseId))
      .map(summaryOf);
  },

  async getAssessment(assessmentId: EntityId): Promise<AssessmentPaper> {
    if (!MOCK_ENROLMENT) {
      const id = encodeURIComponent(String(assessmentId));
      const { data: assessment } = await apiClient.get<ApiAssessment>(`/assessments/${id}`);
      const questions = assessment.questions
        ? assessment.questions
        : (await apiClient.get<ApiAssessmentQuestion[]>(`/assessments/${id}/questions`)).data;
      return {
        ...fromApiAssessment(assessment),
        questions: questions.map((question) =>
          fromApiQuestion(
            { ...question, assessmentId: String(assessment.id) },
            assessment.courseId ?? '',
          ),
        ),
      };
    }
    const assessment = readMockState().assessments.find(
      (item) => String(item.id) === String(assessmentId),
    );
    if (!assessment) return mockNotFound();
    return {
      ...assessment,
      questions: assessment.questions.map((question) => {
        const learnerQuestion = { ...question };
        delete learnerQuestion.correctOption;
        delete learnerQuestion.correctAnswers;
        return learnerQuestion;
      }),
    };
  },

  async createAssessment(
    courseId: EntityId,
    request: NewAssessment,
    courseTitle?: string,
  ): Promise<AssessmentSummary> {
    if (!MOCK_ENROLMENT) {
      const backendCourseId = await resolveBackendCourseId(courseId, courseTitle);
      const { data } = await apiClient.post<ApiAssessment>(
        `/courses/${encodeURIComponent(backendCourseId)}/assessments`,
        { title: request.title, attemptLimit: request.attemptLimit, questionIds: request.questionIds },
      );
      return fromApiAssessment(data);
    }
    const state = readMockState();
    const questions = request.questionIds.map((id) => {
      const question = state.questions.find(
        (item) => String(item.id) === String(id) && String(item.courseId) === String(courseId),
      );
      if (!question) throw new Error('All questions must belong to this course.');
      return { ...question };
    });
    const assessment: AssessmentPaper = {
      id: nextId(state.assessments.map((item) => item.id)),
      courseId: Number(courseId),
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

  async listAIDraftLessons(courseId: EntityId, courseTitle?: string): Promise<DraftLessonChoice[]> {
    if (MOCK_ENROLMENT) {
      const numericCourseId = Number(courseId);
      if (!Number.isSafeInteger(numericCourseId)) return [];
      const modules = await getCourseContent(String(numericCourseId));
      return modules.flatMap((module) =>
        module.lessons.map((lesson) => ({ id: lesson.id, title: lesson.title })),
      );
    }

    const backendCourseId = await resolveBackendCourseId(courseId, courseTitle);
    const { data } = await apiClient.get<Array<{ lessons: DraftLessonChoice[] }>>(
      `/courses/${encodeURIComponent(backendCourseId)}/modules`,
    );
    return data.flatMap((module) => module.lessons);
  },

  async draftQuestionBankQuestions(
    courseId: EntityId,
    lessonId: EntityId,
    count: number,
    courseTitle?: string,
  ): Promise<NewQuestion[]> {
    if (MOCK_ENROLMENT) {
      throw new Error('AI quiz drafting requires the live enrolment-assessment service.');
    }
    const backendCourseId = await resolveBackendCourseId(courseId, courseTitle);
    const { data } = await apiClient.post<
      Array<{ prompt: string; options: string[]; correctIndex: number }>
    >('/assessments/ai-drafts', { courseId: backendCourseId, lessonId, count });
    return data.map(({ prompt, options, correctIndex }) => ({
      prompt,
      optionA: options[0],
      optionB: options[1],
      optionC: options[2],
      optionD: options[3],
      correctOption: answerOptions[correctIndex] ?? 'A',
      points: 1,
    }));
  },

  async draftAssessmentQuestions(
    assessmentId: EntityId,
    lessonId: EntityId,
    count: number,
  ): Promise<AIDraftQuestion[]> {
    if (MOCK_ENROLMENT) {
      throw new Error('AI quiz drafting requires the live enrolment-assessment service.');
    }
    const { data } = await apiClient.post<ApiDraftQuestion[]>(
      `/assessments/${encodeURIComponent(String(assessmentId))}/questions/ai-draft`,
      { lessonId, count },
    );
    return data;
  },

  async approveAIDraftQuestion(
    assessmentId: EntityId,
    questionId: EntityId,
  ): Promise<AIDraftQuestion> {
    if (MOCK_ENROLMENT) {
      throw new Error('AI quiz review requires the live enrolment-assessment service.');
    }
    const { data } = await apiClient.patch<ApiReviewedQuestion>(
      `/assessments/${encodeURIComponent(String(assessmentId))}/questions/${encodeURIComponent(
        String(questionId),
      )}/approve`,
    );
    return {
      id: data.id,
      position: data.position,
      prompt: data.prompt,
      options: data.options,
      correctIndex: data.correctAnswers[0] ?? 0,
      status: data.status,
    };
  },

  async listAIDraftQuestions(assessmentId: EntityId): Promise<AIDraftQuestion[]> {
    if (MOCK_ENROLMENT) return [];
    const { data } = await apiClient.get<ApiReviewedQuestion[]>(
      `/assessments/${encodeURIComponent(String(assessmentId))}/review-questions`,
    );
    return data
      .filter((question) => question.source === 'AI_DRAFT')
      .map((question) => ({
        id: question.id,
        position: question.position,
        prompt: question.prompt,
        options: question.options,
        correctIndex: question.correctAnswers[0] ?? 0,
        status: question.status,
      }));
  },

  async publishAssessment(assessmentId: EntityId): Promise<AssessmentSummary> {
    if (!MOCK_ENROLMENT) {
      const { data } = await apiClient.patch<ApiAssessment>(
        `/assessments/${encodeURIComponent(String(assessmentId))}/publish`,
      );
      return fromApiAssessment(data);
    }
    return changeMockAssessmentStatus(assessmentId, 'PUBLISHED');
  },

  async archiveAssessment(assessmentId: EntityId): Promise<AssessmentSummary> {
    if (!MOCK_ENROLMENT) {
      const { data } = await apiClient.patch<ApiAssessment>(
        `/assessments/${encodeURIComponent(String(assessmentId))}/archive`,
      );
      return fromApiAssessment(data);
    }
    return changeMockAssessmentStatus(assessmentId, 'ARCHIVED');
  },

  async deleteDraft(assessmentId: EntityId): Promise<void> {
    if (!MOCK_ENROLMENT) {
      await apiClient.delete(`/assessments/${encodeURIComponent(String(assessmentId))}`);
      return;
    }
    const state = readMockState();
    const assessment = state.assessments.find(
      (item) => String(item.id) === String(assessmentId),
    );
    if (!assessment) throw new Error('Assessment was not found.');
    if (assessment.status !== 'DRAFT') throw new Error('Only draft assessments can be deleted.');
    state.assessments = state.assessments.filter((item) => String(item.id) !== String(assessmentId));
    saveMockState(state);
  },

  async submitAttempt(
    assessmentId: EntityId,
    answers: AttemptAnswer[],
    learnerId: string,
  ): Promise<AttemptResult> {
    if (!MOCK_ENROLMENT) {
      if (!isBackendCourseUuid(assessmentId)) {
        const { data } = await apiClient.post<{ scorePoints: number; maximumPoints: number }>(
          `/assessments/${encodeURIComponent(String(assessmentId))}/attempts`,
          {
            answers: answers.map((answer) => ({
              questionId: answer.questionId,
              selectedOptions: answer.selectedOptions,
            })),
          },
        );
        return {
          id: `${assessmentId}-${Date.now()}`,
          assessmentId,
          attemptNumber: 1,
          scorePoints: data.scorePoints,
          maximumPoints: data.maximumPoints,
          scorePercent:
            data.maximumPoints === 0
              ? 0
              : Math.round((data.scorePoints / data.maximumPoints) * 10000) / 100,
          submittedAt: new Date().toISOString(),
          answers: [],
        };
      }
      const response = await apiClient.post<ApiAttempt>(
        `/assessments/${encodeURIComponent(String(assessmentId))}/attempts`,
        {
          answers: answers.map((answer) => ({
            questionId: answer.questionId,
            selectedOptions: answer.selectedOptions,
          })),
        },
      );
      return fromApiAttempt(response.data);
    }
    const state = readMockState();
    const assessment = state.assessments.find(
      (item) => String(item.id) === String(assessmentId),
    );
    if (!assessment || assessment.status !== 'PUBLISHED') {
      throw new Error('This assessment is not available.');
    }
    const previousAttempts = state.attempts.filter(
      (attempt) => String(attempt.assessmentId) === String(assessmentId) && attempt.learnerId === learnerId,
    );
    if (previousAttempts.length >= assessment.attemptLimit) {
      throw new Error('The attempt limit for this assessment has been reached.');
    }
    if (
      answers.length !== assessment.questions.length ||
      new Set(answers.map((answer) => answer.questionId)).size !== assessment.questions.length ||
      answers.some((answer) => answer.selectedOptions.length === 0)
    ) {
      throw new Error('Submit one answer for every question.');
    }
    const results = assessment.questions.map((question) => {
      const selected = answers.find((answer) => answer.questionId === question.id);
      const correctAnswers =
        question.correctAnswers ??
        (question.correctOption === undefined
          ? []
          : [answerOptions.indexOf(question.correctOption)]);
      const selectedOptions = selected?.selectedOptions ?? [];
      const correct =
        selectedOptions.length === correctAnswers.length &&
        new Set(selectedOptions).size === selectedOptions.length &&
        selectedOptions.every((option) => correctAnswers.includes(option));
      return {
        questionId: question.id,
        selectedOptions,
        correctAnswers,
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

  async listMyAttempts(assessmentId: EntityId, learnerId: string): Promise<AttemptResult[]> {
    if (!MOCK_ENROLMENT) {
      const { data } = await apiClient.get<ApiAttempt[]>(
        `/assessments/${encodeURIComponent(String(assessmentId))}/attempts`,
      );
      return data.map(fromApiAttempt);
    }
    return readMockState().attempts.filter(
      (attempt) => String(attempt.assessmentId) === String(assessmentId) && attempt.learnerId === learnerId,
    );
  },

  async listTrainerResults(assessmentId: EntityId): Promise<TrainerAttemptResult[]> {
    if (!MOCK_ENROLMENT) {
      const { data } = await apiClient.get<ApiAttempt[]>(
        `/assessments/${encodeURIComponent(String(assessmentId))}/results`,
      );
      return data.map((attempt) => ({
        ...fromApiAttempt(attempt),
        learnerName: `Learner ${attempt.learnerId}`,
      }));
    }
    return readMockState()
      .attempts.filter((attempt) => String(attempt.assessmentId) === String(assessmentId))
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
  assessmentId: EntityId,
  status: AssessmentStatus,
): AssessmentSummary {
  const state = readMockState();
  const assessment = state.assessments.find((item) => String(item.id) === String(assessmentId));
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
