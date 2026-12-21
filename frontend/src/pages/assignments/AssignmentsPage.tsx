import { useEffect, useState } from 'react';
import { userHasRole } from '../../auth/roles';
import type { FormEvent } from 'react';
import { toApiError } from '../../api/errors';
import { useAuth } from '../../context/AuthContext';
import { assignmentService } from '../../services/assignmentService';
import type {
  AnswerOption,
  AIDraftQuestion,
  AssessmentPaper,
  AssessmentSummary,
  AttemptAnswer,
  AttemptResult,
  DraftLessonChoice,
  EntityId,
  NewQuestion,
  Question,
} from '../../services/assignmentService';
import { enrollmentService } from '../../services/enrollmentService';
import { liveCourseService } from '../../services/liveCourseService';
import { isBackendCourseUuid } from '../../services/courseIdResolver';
import { MOCK_COURSE, MOCK_ENROLMENT } from '../../services/env';
import { mockCourses } from '../../mocks/mockCourses';
import './AssignmentsPage.css';

type CourseChoice = { id: EntityId; title: string };
type LearnerAssessment = AssessmentSummary & {
  courseTitle: string;
  attempts: AttemptResult[];
};
type LearnerCourse = {
  id: EntityId;
  title: string;
  assessments: LearnerAssessment[];
};
type AssessmentView = { paper: AssessmentPaper; mode: 'attempt' | 'review' };
const answerOptions: AnswerOption[] = ['A', 'B', 'C', 'D'];

function emptyQuestion(): NewQuestion {
  return {
    prompt: '',
    optionA: '',
    optionB: '',
    optionC: '',
    optionD: '',
    correctOption: 'A',
    points: 1,
  };
}

function optionText(question: Question, index: number): string {
  const options = question.options ?? [
    question.optionA,
    question.optionB,
    question.optionC,
    question.optionD,
  ];
  return options[index] ?? '';
}

function optionLabel(index: number): string {
  return String.fromCharCode(65 + index);
}

function formatSelectedOptions(question: Question, selected: number[]): string {
  return selected
    .map((index) => `${optionLabel(index)} — ${optionText(question, index)}`)
    .join(', ');
}

function summarizeLearnerResults(
  results: Awaited<ReturnType<typeof assignmentService.listTrainerResults>>,
) {
  const learners = new Map<
    string,
    {
      learnerId: string;
      learnerName: string;
      attemptCount: number;
      highestScorePoints: number;
      maximumPoints: number;
      highestScorePercent: number;
    }
  >();

  results.forEach((attempt) => {
    const summary = learners.get(attempt.learnerId);
    if (!summary) {
      learners.set(attempt.learnerId, {
        learnerId: attempt.learnerId,
        learnerName: attempt.learnerName,
        attemptCount: 1,
        highestScorePoints: attempt.scorePoints,
        maximumPoints: attempt.maximumPoints,
        highestScorePercent: attempt.scorePercent,
      });
      return;
    }

    summary.attemptCount += 1;
    if (attempt.scorePercent > summary.highestScorePercent) {
      summary.highestScorePoints = attempt.scorePoints;
      summary.maximumPoints = attempt.maximumPoints;
      summary.highestScorePercent = attempt.scorePercent;
    }
  });

  return Array.from(learners.values());
}

export default function AssignmentsPage() {
  const { user } = useAuth();

  if (userHasRole(user, 'TRAINER')) return <TrainerAssessments />;
  if (user && userHasRole(user, 'LEARNER')) return <LearnerAssessments learnerId={user.id} />;
  return (
    <div className="assignments-page">
      <h1>Assessments</h1>
      <p>Assessment tools are available to learners and trainers.</p>
    </div>
  );
}

function LearnerAssessments({ learnerId }: { learnerId: string }) {
  const [courses, setCourses] = useState<LearnerCourse[]>([]);
  const [selectedCourseId, setSelectedCourseId] = useState<EntityId | null>(null);
  const [assessmentView, setAssessmentView] = useState<AssessmentView | null>(null);
  const [answers, setAnswers] = useState<Record<string, number[]>>({});
  const [result, setResult] = useState<AttemptResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const [enrollments, catalogue] = await Promise.all([
          enrollmentService.listMyEnrollments(learnerId),
          MOCK_ENROLMENT
            ? MOCK_COURSE
              ? Promise.resolve(mockCourses)
              : liveCourseService.catalogue()
            : Promise.resolve([]),
        ]);
        const coursesById = new Map(catalogue.map((course) => [course.id, course]));
        const activeEnrollments = enrollments.filter((item) =>
          MOCK_ENROLMENT
            ? item.status === 'ENROLLED'
            : ['ENROLLED', 'CONFIRMED', 'COMPLETED'].includes(item.status),
        );
        const courseAssessments = await Promise.all(
          activeEnrollments.map(async (enrollment) => {
            const course = MOCK_ENROLMENT && !isBackendCourseUuid(String(enrollment.courseId))
              ? coursesById.get(Number(enrollment.courseId))
              : await enrollmentService
                  .getCourseSummary(String(enrollment.courseId))
                  .catch(() => undefined);
            if (!course) return null;
            const available = await assignmentService.listAssessments(enrollment.courseId, course.title);
            const courseAssessmentsForLearner = await Promise.all(
              available.map(async (assessment) => ({
                ...assessment,
                courseTitle: course.title,
                attempts: await assignmentService.listMyAttempts(assessment.id, learnerId),
              })),
            );
            return {
              id: enrollment.courseId,
              title: course.title,
              assessments: courseAssessmentsForLearner,
            };
          }),
        );
        const loadedCourses = courseAssessments.filter(
          (course): course is LearnerCourse => course !== null,
        );
        if (active) {
          setCourses(loadedCourses);
          setSelectedCourseId((current) => current ?? loadedCourses[0]?.id ?? null);
        }
      } catch {
        if (active) setError('Assessments could not be loaded. Please try again.');
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [learnerId]);

  async function openAssessment(assessmentId: EntityId, mode: AssessmentView['mode']) {
    setError('');
    setResult(null);
    setAnswers({});
    try {
      const assessmentPaper = await assignmentService.getAssessment(assessmentId);
      setAssessmentView({ paper: assessmentPaper, mode });
    } catch {
      setError('This assessment could not be opened.');
    }
  }

  async function submitAssessment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!assessmentView || assessmentView.mode !== 'attempt') return;
    const paper = assessmentView.paper;
    const submission: AttemptAnswer[] = paper.questions
      .map((question) => ({
        questionId: question.id,
        selectedOptions: answers[question.id] ?? [],
      }))
      .filter((answer) => answer.selectedOptions.length > 0);
    if (submission.length !== paper.questions.length) {
      setError('Answer every question before submitting.');
      return;
    }

    setSubmitting(true);
    setError('');
    try {
      const submittedAttempt = await assignmentService.submitAttempt(
        paper.id,
        submission,
        learnerId,
      );
      setResult(submittedAttempt);
      setCourses((current) =>
        current.map((course) => ({
          ...course,
          assessments: course.assessments.map((assessment) =>
            assessment.id === paper.id
              ? { ...assessment, attempts: [...assessment.attempts, submittedAttempt] }
              : assessment,
          ),
        })),
      );
    } catch (submitError) {
      setError(
        submitError instanceof Error ? submitError.message : 'Your answers could not be submitted.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  const paper = assessmentView?.paper ?? null;
  const selectedCourse = courses.find((course) => course.id === selectedCourseId);
  const selectedAssessments = selectedCourse?.assessments ?? [];
  const selectedAssessment = paper
    ? selectedAssessments.find((assessment) => assessment.id === paper.id)
    : undefined;
  const attempts = selectedAssessment?.attempts ?? [];
  const attemptsRemaining = paper ? Math.max(paper.attemptLimit - attempts.length, 0) : 0;
  const highestScorePercent = attempts.reduce(
    (highest, attempt) => Math.max(highest, attempt.scorePercent),
    0,
  );

  return (
    <div className="assignments-page">
      <header className="assignments-header">
        <h1>Assessments</h1>
        <p>Take assessments for your actively enrolled courses and review your results.</p>
      </header>

      {loading && <p role="status">Loading assessments…</p>}
      {error && (
        <p className="assessment-notice assessment-notice-error" role="alert">
          <strong>Action needed:</strong> {error}
        </p>
      )}

      {paper ? (
        <section className="assignments-panel learner-assessment-detail" aria-label={paper.title}>
          <button
            type="button"
            onClick={() => {
              setAssessmentView(null);
              setResult(null);
            }}
          >
            Back to course assessments
          </button>
          <header className="learner-assessment-heading">
            <h2>{paper.title}</h2>
            {paper.description && <p>{paper.description}</p>}
            <div className="learner-assessment-stats">
              <p>Highest score: {highestScorePercent}%</p>
              <p>
                Attempts remaining: {attemptsRemaining} of {paper.attemptLimit}
              </p>
            </div>
          </header>
          {assessmentView?.mode === 'review' ? (
            <section className="learner-assessment-review" aria-label="Past attempts">
              <h3>Past attempts</h3>
              {attempts.length === 0 && <p>No attempts submitted yet.</p>}
              {attempts.map((attempt) => (
                <article className="assignment-card learner-attempt-card" key={attempt.id}>
                  <h4>
                    Attempt {attempt.attemptNumber}: {attempt.scorePercent}%
                  </h4>
                  <p>
                    {attempt.scorePoints} / {attempt.maximumPoints} points
                  </p>
                  <ul className="learner-attempt-answers">
                    {attempt.answers.map((answer) => {
                      const question = paper.questions.find(
                        (item) => item.id === answer.questionId,
                      );
                      if (!question) return null;
                      return (
                        <li key={answer.questionId}>
                          <p>{question.prompt}</p>
                          <p>
                            Your answer: {formatSelectedOptions(question, answer.selectedOptions)}
                          </p>
                          {answer.correctAnswers ? (
                            <p>
                              Correct answer: {formatSelectedOptions(question, answer.correctAnswers)}
                            </p>
                          ) : (
                            <p>Correct answer information is unavailable for this attempt.</p>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </article>
              ))}
              {attempts.length > 0 && attemptsRemaining > 0 && paper.status === 'PUBLISHED' && (
                <button
                  type="button"
                  onClick={() => {
                    setAssessmentView({ paper, mode: 'attempt' });
                    setAnswers({});
                  }}
                >
                  Start another attempt
                </button>
              )}
            </section>
          ) : result ? (
            <section aria-label="Assessment result">
              <h3>Result</h3>
              <p>
                Score: {result.scorePoints} / {result.maximumPoints} points ({result.scorePercent}%)
              </p>
              <p>Attempt {result.attemptNumber} submitted.</p>
              <button
                type="button"
                onClick={() => {
                  setAssessmentView(null);
                  setResult(null);
                }}
              >
                Return to course assessments
              </button>
            </section>
          ) : attemptsRemaining > 0 ? (
            <form onSubmit={submitAssessment}>
              {attempts.length > 0 && (
                <p className="assessment-notice assessment-notice-info">
                  Your previous attempts are hidden while you are taking this assessment.
                </p>
              )}
              {paper.questions.map((question, index) => (
                <fieldset className="assessment-question" key={question.id}>
                  <legend>
                    {index + 1}. {question.prompt} ({question.points} points)
                  </legend>
                  {(question.options ?? [
                    question.optionA,
                    question.optionB,
                    question.optionC,
                    question.optionD,
                  ]).map((option, optionIndex) => (
                    <label className="assessment-option" key={option}>
                      <input
                        type={question.type === 'MULTI_CHOICE' ? 'checkbox' : 'radio'}
                        name={`question-${question.id}`}
                        value={optionIndex}
                        checked={(answers[question.id] ?? []).includes(optionIndex)}
                        onChange={() => setAnswers((current) => {
                          const selected = current[question.id] ?? [];
                          const next = question.type === 'MULTI_CHOICE'
                            ? selected.includes(optionIndex)
                              ? selected.filter((item) => item !== optionIndex)
                              : [...selected, optionIndex]
                            : [optionIndex];
                          return { ...current, [question.id]: next };
                        })}
                      />
                      {optionLabel(optionIndex)}. {option}
                    </label>
                  ))}
                </fieldset>
              ))}
              <button type="submit" disabled={submitting}>
                {submitting ? 'Submitting…' : 'Submit assessment'}
              </button>
            </form>
          ) : (
            <p className="assessment-notice assessment-notice-warning">
              You have used all attempts. Review your previous attempts to see your answers.
            </p>
          )}
        </section>
      ) : (
        <section className="assignments-panel" aria-labelledby="learner-assessments-title">
          <h2 id="learner-assessments-title">Your courses</h2>
          <div className="assessment-course-tabs" role="tablist" aria-label="Enrolled courses">
            {courses.map((course) => (
              <button
                type="button"
                role="tab"
                id={`course-tab-${course.id}`}
                aria-selected={selectedCourseId === course.id}
                aria-controls={`course-panel-${course.id}`}
                key={course.id}
                onClick={() => setSelectedCourseId(course.id)}
              >
                {course.title}
              </button>
            ))}
          </div>
          {selectedCourse ? (
            <section
              className="learner-assessment-list"
              role="tabpanel"
              id={`course-panel-${selectedCourse.id}`}
              aria-labelledby={`course-tab-${selectedCourse.id}`}
            >
              <h3>{selectedCourse.title} assessments</h3>
              {selectedAssessments.map((assessment) => (
                <article className="assignment-card learner-assessment-card" key={assessment.id}>
                  <h3>{assessment.title}</h3>
                  <p>
                    Attempts remaining:{' '}
                    {Math.max(assessment.attemptLimit - assessment.attempts.length, 0)} of{' '}
                    {assessment.attemptLimit}
                  </p>
                  <p>
                    Highest score:{' '}
                    {assessment.attempts.reduce(
                      (highest, attempt) => Math.max(highest, attempt.scorePercent),
                      0,
                    )}
                    %
                  </p>
                  {assessment.attempts.length === 0 && assessment.status === 'PUBLISHED' && (
                    <button
                      type="button"
                      onClick={() => void openAssessment(assessment.id, 'attempt')}
                    >
                      Start assessment
                    </button>
                  )}
                  {assessment.attempts.length > 0 && (
                    <button
                      type="button"
                      onClick={() => void openAssessment(assessment.id, 'review')}
                    >
                      Review past attempts
                    </button>
                  )}
                  {assessment.status === 'ARCHIVED' && assessment.attempts.length === 0 && (
                    <p>This assessment has been archived.</p>
                  )}
                  {assessment.attempts.length >= assessment.attemptLimit && (
                    <p>All allowed attempts have been used.</p>
                  )}
                </article>
              ))}
              {selectedAssessments.length === 0 && (
                <p>No assessments are available in this course.</p>
              )}
            </section>
          ) : (
            !loading && !error && <p>No active course enrollments were found.</p>
          )}
        </section>
      )}
    </div>
  );
}

function TrainerAssessments() {
  const { user } = useAuth();
  const isAdmin = userHasRole(user, 'ADMIN');
  const [courses, setCourses] = useState<CourseChoice[]>([]);
  const [courseId, setCourseId] = useState<EntityId | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [assessments, setAssessments] = useState<AssessmentSummary[]>([]);
  const [results, setResults] = useState<
    Awaited<ReturnType<typeof assignmentService.listTrainerResults>>
  >([]);
  const [selectedAssessmentId, setSelectedAssessmentId] = useState<EntityId | null>(null);
  const [title, setTitle] = useState('');
  const [attemptLimit, setAttemptLimit] = useState(1);
  const [questionForms, setQuestionForms] = useState<NewQuestion[]>([emptyQuestion()]);
  const [selectedQuestionIds, setSelectedQuestionIds] = useState<EntityId[]>([]);
  const [draftLessons, setDraftLessons] = useState<DraftLessonChoice[]>([]);
  const [selectedLessonId, setSelectedLessonId] = useState<EntityId | ''>('');
  const [draftLessonError, setDraftLessonError] = useState('');
  const [aiQuestionCount, setAiQuestionCount] = useState(5);
  const [aiDraftQuestions, setAiDraftQuestions] = useState<Record<string, AIDraftQuestion[]>>({});
  const [aiDrafting, setAiDrafting] = useState(false);
  const [approvingQuestionId, setApprovingQuestionId] = useState<EntityId | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    let active = true;
    async function loadCourses() {
      try {
        const managed = MOCK_ENROLMENT
          ? mockCourses.map((course) => ({ id: course.id, title: course.title }))
          : await assignmentService.listManagedCourses();
        const visibleCourses =
          MOCK_ENROLMENT || isAdmin
            ? managed
            : managed.filter(
                (course) =>
                  'trainerId' in course &&
                  course.trainerId.toLowerCase() === user?.id.toLowerCase(),
              );
        if (active) {
          const choices = visibleCourses.map(({ id, title }) => ({ id, title }));
          setCourses(choices);
          setCourseId(choices[0]?.id ?? null);
        }
      } catch {
        if (active) setError('Your courses could not be loaded.');
      } finally {
        if (active) setLoading(false);
      }
    }
    void loadCourses();
    return () => {
      active = false;
    };
  }, [isAdmin, user?.id]);

  useEffect(() => {
    if (courseId === null) return;
    let active = true;
    const selectedCourse = courses.find((course) => String(course.id) === String(courseId));
    Promise.all([
      assignmentService.listQuestionBank(courseId),
      assignmentService.listAssessments(courseId, selectedCourse?.title),
    ])
      .then(async ([loadedQuestions, loadedAssessments]) => {
        const draftReviews = await Promise.all(
          loadedAssessments
            .filter((assessment) => assessment.status === 'DRAFT')
            .map(async (assessment) => [
              String(assessment.id),
              await assignmentService.listAIDraftQuestions(assessment.id),
            ] as const),
        );
        if (active) {
          setQuestions(loadedQuestions);
          setAssessments(loadedAssessments);
          setAiDraftQuestions(Object.fromEntries(draftReviews));
        }
      })
      .catch(() => {
        if (active) setError('Course assessments could not be loaded.');
      });
    assignmentService
      .listAIDraftLessons(courseId, selectedCourse?.title)
      .then((lessons) => {
        if (active) {
          setDraftLessons(lessons);
          setSelectedLessonId(lessons[0]?.id ?? '');
          setDraftLessonError('');
        }
      })
      .catch(() => {
        if (active) {
          setDraftLessons([]);
          setSelectedLessonId('');
          setDraftLessonError('Course lessons could not be loaded for AI drafting.');
        }
      });
    return () => {
      active = false;
    };
  }, [courseId, courses]);

  async function addQuestions(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (courseId === null) return;
    try {
      const addedQuestions = await assignmentService.createQuestions(courseId, questionForms);
      setQuestions((current) => [...addedQuestions, ...current]);
      setQuestionForms([emptyQuestion()]);
      setMessage(
        `${addedQuestions.length} question${addedQuestions.length === 1 ? '' : 's'} added to the course bank.`,
      );
      setError('');
    } catch {
      setError('Question could not be saved.');
    }
  }

  async function createAssessment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (courseId === null || selectedQuestionIds.length === 0) {
      setError('Select at least one question for the assessment.');
      return;
    }
    try {
      const createdAssessment = await assignmentService.createAssessment(
        courseId,
        {
          title,
          attemptLimit,
          questionIds: selectedQuestionIds,
        },
        courses.find((course) => String(course.id) === String(courseId))?.title,
      );
      setAssessments((current) => [createdAssessment, ...current]);
      const consumedQuestionIds = new Set(selectedQuestionIds.map(String));
      setQuestions((current) =>
        current.filter((question) => !consumedQuestionIds.has(String(question.id))),
      );
      setTitle('');
      setAttemptLimit(1);
      setSelectedQuestionIds([]);
      setMessage('Assessment draft created.');
      setError('');
    } catch {
      setError('Assessment draft could not be created.');
    }
  }

  async function createAIQuestionDraft() {
    if (
      courseId === null ||
      selectedLessonId === '' ||
      !Number.isInteger(aiQuestionCount) ||
      aiQuestionCount < 1 ||
      aiQuestionCount > 10
    ) {
      setError('Choose a lesson and set a valid AI question count.');
      return;
    }
    setAiDrafting(true);
    setError('');
    try {
      const generated = await assignmentService.draftQuestionBankQuestions(
        courseId,
        selectedLessonId,
        aiQuestionCount,
        courses.find((course) => String(course.id) === String(courseId))?.title,
      );
      setQuestionForms((current) => {
        const hasUnsavedContent = current.some((question) =>
          [question.prompt, question.optionA, question.optionB, question.optionC, question.optionD]
            .some((value) => value.trim()),
        );
        return [...(hasUnsavedContent ? current : []), ...generated];
      });
      setMessage(
        `Generated ${generated.length} AI-drafted question${generated.length === 1 ? '' : 's'}. Review or edit them, then save them to the question bank.`,
      );
    } catch {
      setError('AI questions could not be generated.');
    } finally {
      setAiDrafting(false);
    }
  }

  async function approveAIDraftQuestion(assessmentId: EntityId, questionId: EntityId) {
    setApprovingQuestionId(questionId);
    try {
      const approved = await assignmentService.approveAIDraftQuestion(assessmentId, questionId);
      setAiDraftQuestions((current) => ({
        ...current,
        [String(assessmentId)]: (current[String(assessmentId)] ?? []).map((question) =>
          String(question.id) === String(approved.id) ? approved : question,
        ),
      }));
      setMessage('AI-drafted question approved.');
      setError('');
    } catch {
      setError('AI-drafted question could not be approved.');
    } finally {
      setApprovingQuestionId(null);
    }
  }

  async function showResults(assessmentId: EntityId) {
    setSelectedAssessmentId(assessmentId);
    try {
      setResults(await assignmentService.listTrainerResults(assessmentId));
      setError('');
    } catch {
      setError('Assessment results could not be loaded.');
    }
  }

  async function deleteQuestion(questionId: EntityId) {
    try {
      await assignmentService.deleteQuestion(questionId);
      setSelectedQuestionIds((current) =>
        current.filter((id) => String(id) !== String(questionId)),
      );
      setMessage('Question deleted from the course bank.');
      setError('');
    } catch (deleteError) {
      setError(
        deleteError instanceof Error ? deleteError.message : 'Question could not be deleted.',
      );
    }
  }

  async function deleteDraft(assessmentId: EntityId) {
    try {
      await assignmentService.deleteDraft(assessmentId);
      setAssessments((current) => current.filter((assessment) => assessment.id !== assessmentId));
      setMessage('Assessment draft deleted.');
      setError('');
      if (courseId !== null) {
        try {
          setQuestions(await assignmentService.listQuestionBank(courseId));
        } catch {
          setError('Assessment draft deleted, but the question bank could not be refreshed.');
        }
      }
    } catch (deleteError) {
      setError(
        deleteError instanceof Error
          ? deleteError.message
          : 'Assessment draft could not be deleted.',
      );
    }
  }

  async function changeStatus(assessmentId: EntityId, status: 'publish' | 'archive') {
    try {
      const updatedAssessment =
        status === 'publish'
          ? await assignmentService.publishAssessment(assessmentId)
          : await assignmentService.archiveAssessment(assessmentId);
      setAssessments((current) =>
        current.map((assessment) =>
          assessment.id === updatedAssessment.id ? updatedAssessment : assessment,
        ),
      );
      setMessage(`Assessment ${status === 'publish' ? 'published' : 'archived'}.`);
      setError('');
    } catch (cause) {
      const action = status === 'publish' ? 'published' : 'archived';
      const detail = cause instanceof Error ? cause.message : toApiError(cause).message;
      setError(`Assessment could not be ${action}: ${detail}`);
    }
  }

  function updateQuestionField(index: number, field: keyof NewQuestion, value: string) {
    setQuestionForms((current) =>
      current.map((question, questionIndex) =>
        questionIndex === index
          ? { ...question, [field]: field === 'points' ? Number(value) : value }
          : question,
      ),
    );
  }

  return (
    <div className="assignments-page">
      <header className="assignments-header">
        <h1>Manage assessments</h1>
        <p>Build a course question bank, publish quizzes, and review learner scores.</p>
      </header>
      {loading && <p role="status">Loading your courses…</p>}
      {error && (
        <p className="assessment-notice assessment-notice-error" role="alert">
          <strong>Action needed:</strong> {error}
        </p>
      )}
      {message && (
        <p className="assessment-notice assessment-notice-success" role="status">
          {message}
        </p>
      )}
      {courses.length > 0 && questions.length === 0 && (
        <p className="assessment-notice assessment-notice-warning" role="status">
          Add at least one question to the question bank before creating an assessment.
        </p>
      )}
      {!loading && courses.length === 0 && <p>You do not have a course to manage yet.</p>}
      {courses.length > 0 && (
        <>
          <label htmlFor="assessment-course">Course</label>
          <select
            id="assessment-course"
            value={courseId ?? ''}
            onChange={(event) => {
              setCourseId(event.target.value);
              setSelectedAssessmentId(null);
              setResults([]);
            }}
          >
            {courses.map((course) => (
              <option key={course.id} value={course.id}>
                {course.title}
              </option>
            ))}
          </select>

          <section className="assignments-panel">
            <h2>Question bank</h2>
            <form onSubmit={(event) => void addQuestions(event)} className="assignment-form">
              {questionForms.map((question, index) => (
                <fieldset className="assessment-question" key={index}>
                  <legend>Question {index + 1}</legend>
                  <label>
                    Question text
                    <input
                      required
                      value={question.prompt}
                      onChange={(event) => updateQuestionField(index, 'prompt', event.target.value)}
                    />
                  </label>
                  {answerOptions.map((option) => {
                    const field = `option${option}` as
                      'optionA' | 'optionB' | 'optionC' | 'optionD';
                    return (
                      <label key={option}>
                        Option {option} for question {index + 1}
                        <input
                          required
                          value={question[field]}
                          onChange={(event) =>
                            updateQuestionField(index, field, event.target.value)
                          }
                        />
                      </label>
                    );
                  })}
                  <label>
                    Correct option
                    <select
                      value={question.correctOption}
                      onChange={(event) =>
                        updateQuestionField(index, 'correctOption', event.target.value)
                      }
                    >
                      {answerOptions.map((option) => (
                        <option key={option}>{option}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Points
                    <input
                      type="number"
                      min="1"
                      value={question.points}
                      onChange={(event) => updateQuestionField(index, 'points', event.target.value)}
                    />
                  </label>
                  {questionForms.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setQuestionForms((current) =>
                          current.filter((_, itemIndex) => itemIndex !== index),
                        )
                      }
                    >
                      Remove question
                    </button>
                  )}
                </fieldset>
              ))}
              <button
                type="button"
                onClick={() => setQuestionForms((current) => [...current, emptyQuestion()])}
              >
                Add another question
              </button>
              <button type="submit">Save questions</button>
            </form>
            <ul>
              {questions.map((question) => (
                <li key={question.id}>
                  <label>
                    <input
                      type="checkbox"
                      checked={selectedQuestionIds.includes(question.id)}
                      onChange={(event) =>
                        setSelectedQuestionIds((current) =>
                          event.target.checked
                            ? [...current, question.id]
                            : current.filter((id) => id !== question.id),
                        )
                      }
                    />
                    {question.prompt} ({question.points} points)
                  </label>
                  <button type="button" onClick={() => void deleteQuestion(question.id)}>
                    Delete question
                  </button>
                </li>
              ))}
            </ul>
            <form onSubmit={(event) => void createAssessment(event)} className="assignment-form">
              <label>
                Assessment title
                <input required value={title} onChange={(event) => setTitle(event.target.value)} />
              </label>
              <label>
                Attempts allowed
                <input
                  type="number"
                  min="1"
                  required
                  value={attemptLimit}
                  onChange={(event) => setAttemptLimit(Number(event.target.value))}
                />
              </label>
              <label>
                Lesson for AI draft
                <select
                  value={selectedLessonId}
                  onChange={(event) => setSelectedLessonId(event.target.value)}
                  disabled={draftLessons.length === 0 || aiDrafting}
                >
                  {draftLessons.map((lesson) => (
                    <option key={lesson.id} value={lesson.id}>
                      {lesson.title}
                    </option>
                  ))}
                </select>
              </label>
              {draftLessonError ? (
                <p role="status">{draftLessonError}</p>
              ) : (
                draftLessons.length === 0 && (
                  <p role="status">Add a lesson to this course before creating an AI draft.</p>
                )
              )}
              {!assignmentService.isAIDraftingAvailable() && (
                <p role="status">Connect to the live assessment backend to use AI drafting.</p>
              )}
              <label>
                AI questions to draft
                <input
                  type="number"
                  min="1"
                  max="10"
                  value={aiQuestionCount}
                  onChange={(event) => setAiQuestionCount(Number(event.target.value))}
                  disabled={aiDrafting}
                />
              </label>
              <button type="submit">Create draft</button>
              <button
                type="button"
                onClick={() => void createAIQuestionDraft()}
                disabled={
                  aiDrafting ||
                  !assignmentService.isAIDraftingAvailable() ||
                  selectedLessonId === '' ||
                  draftLessons.length === 0
                }
              >
                {aiDrafting ? 'Generating AI Questions…' : 'Create AI Draft'}
              </button>
            </form>
          </section>

          <section className="assignments-panel">
            <h2>Course assessments</h2>
            <section aria-labelledby="draft-assessments-title">
              <h3 id="draft-assessments-title">Draft assessments</h3>
              {assessments
                .filter((assessment) => assessment.status === 'DRAFT')
                .map((assessment) => (
                  <article className="assignment-card" key={assessment.id}>
                    <h4>{assessment.title}</h4>
                    <p>
                      Status: {assessment.status}; attempts allowed: {assessment.attemptLimit}
                    </p>
                    <button
                      type="button"
                      aria-label={`Publish ${assessment.title}`}
                      onClick={() => void changeStatus(assessment.id, 'publish')}
                      disabled={(aiDraftQuestions[String(assessment.id)] ?? []).some(
                        (question) => question.status === 'DRAFT',
                      )}
                    >
                      Publish
                    </button>
                    {(aiDraftQuestions[String(assessment.id)] ?? []).some(
                      (question) => question.status === 'DRAFT',
                    ) && (
                      <p role="status">
                        Review and approve every AI-drafted question before publishing.
                      </p>
                    )}
                    <button
                      type="button"
                      aria-label={`Delete ${assessment.title}`}
                      onClick={() => void deleteDraft(assessment.id)}
                    >
                      Delete draft
                    </button>
                    <button type="button" onClick={() => void showResults(assessment.id)}>
                      View results
                    </button>
                    {(aiDraftQuestions[String(assessment.id)] ?? []).map((question) => (
                      <div className="assessment-question" key={question.id}>
                        <h5>
                          Review question {question.position}: {question.prompt}
                        </h5>
                        <ul>
                          {question.options.map((option, index) => (
                            <li key={`${question.id}-${index}`}>
                              {String.fromCharCode(65 + index)}. {option}
                              {index === question.correctIndex ? ' (correct answer)' : ''}
                            </li>
                          ))}
                        </ul>
                        <p>Status: {question.status}</p>
                        {question.status === 'DRAFT' && (
                          <button
                            type="button"
                            onClick={() => void approveAIDraftQuestion(assessment.id, question.id)}
                            disabled={approvingQuestionId !== null}
                          >
                            {approvingQuestionId === question.id
                              ? 'Approving…'
                              : 'Approve question'}
                          </button>
                        )}
                      </div>
                    ))}
                  </article>
                ))}
              {assessments.every((assessment) => assessment.status !== 'DRAFT') && (
                <p>No draft assessments.</p>
              )}
            </section>
            <section aria-labelledby="published-assessments-title">
              <h3 id="published-assessments-title">Published assessments</h3>
              {assessments
                .filter((assessment) => assessment.status === 'PUBLISHED')
                .map((assessment) => (
                  <article className="assignment-card" key={assessment.id}>
                    <h4>{assessment.title}</h4>
                    <p>
                      Status: {assessment.status}; attempts allowed: {assessment.attemptLimit}
                    </p>
                    <button
                      type="button"
                      aria-label={`Archive ${assessment.title}`}
                      onClick={() => void changeStatus(assessment.id, 'archive')}
                    >
                      Archive
                    </button>
                    <button type="button" onClick={() => void showResults(assessment.id)}>
                      View results
                    </button>
                  </article>
                ))}
              {assessments.every((assessment) => assessment.status !== 'PUBLISHED') && (
                <p>No published assessments.</p>
              )}
            </section>
            <section aria-labelledby="archived-assessments-title">
              <h3 id="archived-assessments-title">Archived assessments</h3>
              {assessments
                .filter((assessment) => assessment.status === 'ARCHIVED')
                .map((assessment) => (
                  <article className="assignment-card" key={assessment.id}>
                    <h4>{assessment.title}</h4>
                    <p>
                      Status: {assessment.status}; attempts allowed: {assessment.attemptLimit}
                    </p>
                    <button type="button" onClick={() => void showResults(assessment.id)}>
                      View results
                    </button>
                  </article>
                ))}
              {assessments.every((assessment) => assessment.status !== 'ARCHIVED') && (
                <p>No archived assessments.</p>
              )}
            </section>
            {selectedAssessmentId !== null && (
              <section aria-label="Learner results">
                <h3>Learner results</h3>
                {summarizeLearnerResults(results).map((summary) => (
                  <article className="assignment-card" key={summary.learnerId}>
                    <h4>
                      {summary.learnerName} (ID: {summary.learnerId})
                    </h4>
                    <p>Attempts made: {summary.attemptCount}</p>
                    <p>
                      Highest score: {summary.highestScorePoints}/{summary.maximumPoints} points (
                      {summary.highestScorePercent}%)
                    </p>
                  </article>
                ))}
                {results.length === 0 && <p>No attempts have been submitted.</p>}
              </section>
            )}
          </section>
        </>
      )}
    </div>
  );
}
