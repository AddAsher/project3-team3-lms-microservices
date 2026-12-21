import { useEffect, useState, type FormEvent } from 'react';
import { toApiError } from '../../api/errors';
import {
  assignmentService,
  type AssessmentPaper,
  type AttemptResult,
  type AssessmentSummary,
  type EntityId,
} from '../../services/assignmentService';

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
      selectedOptions: values.getAll(String(id)).map(Number),
    }));
    if (answers.some((answer) => answer.selectedOptions.length === 0)) {
      setError('Answer every question before submitting.');
      return;
    }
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
                disabled={busy || assessment.status === 'ARCHIVED'}
                aria-label={`Open assessment: ${assessment.title}`}
                onClick={() => void openAssessment(assessment.id)}
              >
                {assessment.status === 'ARCHIVED' ? 'Assessment archived' : 'Open assessment'}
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
                  {(question.options ?? [
                    question.optionA,
                    question.optionB,
                    question.optionC,
                    question.optionD,
                  ]).map((option, optionIndex) => (
                    <label key={option} className="flex items-center gap-2">
                      <input
                        type={question.type === 'MULTI_CHOICE' ? 'checkbox' : 'radio'}
                        name={String(question.id)}
                        value={optionIndex}
                        required={question.type !== 'MULTI_CHOICE'}
                      />
                      {String.fromCharCode(65 + optionIndex)}. {option}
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
