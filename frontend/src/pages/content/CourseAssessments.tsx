import { useEffect, useState, type FormEvent } from 'react';
import { toApiError } from '../../api/errors';
import {
  assignmentService,
  type AnswerOption,
  type AssessmentPaper,
  type AttemptResult,
  type AssessmentSummary,
  type EntityId,
} from '../../services/assignmentService';

const options = ['A', 'B', 'C', 'D'] as const;

export function CourseAssessments({
  courseId,
  learnerId,
}: {
  courseId: EntityId;
  learnerId: string;
}) {
  const [assessments, setAssessments] = useState<AssessmentSummary[]>();
  const [paper, setPaper] = useState<AssessmentPaper>();
  const [result, setResult] = useState<AttemptResult>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    void assignmentService.listAssessments(courseId).then(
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
  }, [courseId]);

  async function openAssessment(id: EntityId) {
    setBusy(true);
    setError('');
    try {
      setPaper(await assignmentService.getAssessment(id));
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
      setResult(await assignmentService.submitAttempt(assessment.id, answers, learnerId));
    } catch (cause) {
      setError(toApiError(cause).message);
    } finally {
      setBusy(false);
    }
  }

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
          <h3 className="font-semibold">{paper.title}</h3>
          {result ? (
            <p role="status">
              Score: {result.scorePoints} / {result.maximumPoints}
            </p>
          ) : (
            <form
              key={paper.id}
              className="course-assessment-form"
              onSubmit={(event) => void submit(event, paper)}
            >
              {paper.questions.map((question) => (
                <fieldset className="course-assessment-question" key={question.id} disabled={busy}>
                  <legend className="font-medium">{question.prompt}</legend>
                  {options.map((option) => (
                    <label key={option} className="flex items-center gap-2">
                      <input type="radio" name={String(question.id)} value={option} required />
                      {question[`option${option}`]}
                    </label>
                  ))}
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
