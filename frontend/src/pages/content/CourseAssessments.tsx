import { useEffect, useState, type FormEvent } from 'react';
import { toApiError } from '../../api/errors';
import {
  assignmentService,
  type AnswerOption,
  type AssessmentPaper,
  type AttemptResult,
  type AssessmentSummary,
  type ResourceId,
} from '../../services/assignmentService';
import { getPublishedCourseById } from '../../services/courseCatalogue';

const options = ['A', 'B', 'C', 'D'] as const;

export function CourseAssessments({
  courseId,
  learnerId,
  courseTitle,
}: {
  courseId: ResourceId;
  learnerId: string;
  courseTitle?: string;
}) {
  const numericCourseId = Number(courseId);
  const resolvedCourseTitle =
    courseTitle ??
    (Number.isSafeInteger(numericCourseId)
      ? getPublishedCourseById(numericCourseId)?.title
      : undefined);
  const [assessments, setAssessments] = useState<AssessmentSummary[]>();
  const [paper, setPaper] = useState<AssessmentPaper>();
  const [attempts, setAttempts] = useState<AttemptResult[]>([]);
  const [result, setResult] = useState<AttemptResult>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    void assignmentService.listAssessments(courseId, resolvedCourseTitle).then(
      (rows) => {
        if (active) setAssessments(rows);
      },
      (cause) => {
        if (active) setError(toApiError(cause).message);
      },
    );
    return () => {
      active = false;
    };
  }, [courseId, resolvedCourseTitle]);

  async function openAssessment(id: ResourceId) {
    setBusy(true);
    setError('');
    try {
      const [assessment, learnerAttempts] = await Promise.all([
        assignmentService.getAssessment(id),
        assignmentService.listMyAttempts(id, learnerId),
      ]);
      setPaper(assessment);
      setAttempts(learnerAttempts);
      setResult(undefined);
    } catch (cause) {
      setError(toApiError(cause).message);
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>, assessment: AssessmentPaper) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const answers = assessment.questions.map(({ id }) => ({
      questionId: id,
      selectedOption: values.get(String(id)) as AnswerOption,
    }));
    setBusy(true);
    setError('');
    try {
      const submitted = await assignmentService.submitAttempt(assessment.id, answers, learnerId);
      setResult(submitted);
      setAttempts((current) => [...current, submitted]);
    } catch (cause) {
      setError(toApiError(cause).message);
    } finally {
      setBusy(false);
    }
  }

  const attemptsRemaining = paper ? Math.max(paper.attemptLimit - attempts.length, 0) : 0;

  return (
    <section
      className="lms-card course-assessment-card"
      aria-labelledby="course-assessments-heading"
    >
      <h2 id="course-assessments-heading" className="text-lg font-semibold">
        Course Assessments
      </h2>
      {error && <p role="alert">{error}</p>}
      {!assessments && !error && <p role="status">Loading assessments…</p>}
      {assessments?.length === 0 && <p>No assessments have been published for this course.</p>}
      {assessments && assessments.length > 0 && (
        <ul className="space-y-3">
          {assessments.map((assessment) => (
            <li className="course-assessment-row" key={assessment.id}>
              <div className="course-list-copy">
                <h3 className="font-semibold">{assessment.title}</h3>
                {assessment.description && <p>{assessment.description}</p>}
              </div>
              <button
                type="button"
                className="lms-btn lms-btn-secondary"
                disabled={busy}
                aria-label={`Open assessment: ${assessment.title}`}
                onClick={() => void openAssessment(assessment.id)}
              >
                Open assessment
              </button>
            </li>
          ))}
        </ul>
      )}
      {paper && (
        <div className="space-y-3">
          <button
            type="button"
            className="lms-btn lms-btn-secondary"
            disabled={busy}
            onClick={() => {
              setPaper(undefined);
              setResult(undefined);
              setAttempts([]);
            }}
          >
            Back to assessments
          </button>
          <h3 className="font-semibold">{paper.title}</h3>
          <p>
            Attempts remaining: {attemptsRemaining} of {paper.attemptLimit}
          </p>
          {attempts.length > 0 && (
            <section aria-label="Previous attempts">
              <h4>Previous attempts</h4>
              <ul>
                {attempts.map((attempt) => (
                  <li key={attempt.id}>
                    Attempt {attempt.attemptNumber}: {attempt.scorePoints} / {attempt.maximumPoints}
                    {attempt.passed === undefined
                      ? ''
                      : attempt.passed
                        ? ' — Passed'
                        : ' — Not passed'}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {result ? (
            <p role="status">
              Score: {result.scorePoints} / {result.maximumPoints}
            </p>
          ) : attemptsRemaining === 0 ? (
            <p role="status">You have used all attempts for this assessment.</p>
          ) : (
            <form
              key={paper.id}
              className="course-assessment-form"
              onSubmit={(event) => void submit(event, paper)}
            >
              {paper.questions.map((question) => (
                <fieldset className="course-assessment-question" key={question.id} disabled={busy}>
                  <legend className="font-medium">{question.prompt}</legend>
                  {(question.options ?? options.map((option) => question[`option${option}`])).map(
                    (answer, index) => {
                      const option = options[index];
                      if (!option) return null;
                      return (
                        <label key={option} className="flex items-center gap-2">
                          <input type="radio" name={String(question.id)} value={option} required />
                          {answer}
                        </label>
                      );
                    },
                  )}
                </fieldset>
              ))}
              <button type="submit" className="lms-btn lms-btn-primary" disabled={busy}>
                Submit Assessment
              </button>
            </form>
          )}
        </div>
      )}
    </section>
  );
}
