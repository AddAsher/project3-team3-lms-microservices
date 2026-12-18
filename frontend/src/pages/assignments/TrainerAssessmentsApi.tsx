import { useEffect, useState, type FormEvent } from 'react';
import { toApiError } from '../../api/errors';
import { apiClient } from '../../api/client';
import {
  assignmentService,
  type AnswerOption,
  type AssessmentSummary,
  type NewQuestion,
  type Question,
} from '../../services/assignmentService';

type ManagedCourse = { id: string; title: string };
type ManagedCoursesPage = { content: ManagedCourse[] };

const emptyQuestion: NewQuestion = {
  prompt: '',
  optionA: '',
  optionB: '',
  optionC: '',
  optionD: '',
  correctOption: 'A',
  points: 1,
};

const optionLabels: AnswerOption[] = ['A', 'B', 'C', 'D'];

export default function TrainerAssessmentsApi() {
  const [courses, setCourses] = useState<ManagedCourse[]>([]);
  const [courseId, setCourseId] = useState('');
  const [assessments, setAssessments] = useState<AssessmentSummary[]>([]);
  const [selectedAssessmentId, setSelectedAssessmentId] = useState('');
  const [questions, setQuestions] = useState<Question[]>([]);
  const [title, setTitle] = useState('');
  const [attemptLimit, setAttemptLimit] = useState(1);
  const [question, setQuestion] = useState<NewQuestion>(emptyQuestion);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    let active = true;
    void apiClient
      .get<ManagedCoursesPage>('/courses/manage', { params: { page: 0, size: 100 } })
      .then(({ data }) => {
        if (!active) return;
        setCourses(data.content);
        setCourseId(data.content[0]?.id ?? '');
      })
      .catch((cause) => {
        if (active) setError(toApiError(cause).message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    if (!courseId) return;
    void assignmentService
      .listAssessments(courseId)
      .then((rows) => {
        if (active) setAssessments(rows);
      })
      .catch((cause) => {
        if (active) setError(toApiError(cause).message);
      });
    return () => {
      active = false;
    };
  }, [courseId]);

  const selectedAssessment = assessments.find(
    (assessment) => String(assessment.id) === selectedAssessmentId,
  );

  async function createAssessment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!courseId) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const created = await assignmentService.createAssessment(courseId, {
        title,
        attemptLimit,
        questionIds: [],
      });
      setAssessments((current) => [created, ...current]);
      setSelectedAssessmentId(String(created.id));
      setQuestions([]);
      setTitle('');
      setMessage('Assessment draft created. Add questions before publishing.');
    } catch (cause) {
      setError(toApiError(cause).message);
    } finally {
      setBusy(false);
    }
  }

  async function selectAssessment(id: string) {
    setSelectedAssessmentId(id);
    setQuestions([]);
    if (!id) return;
    setBusy(true);
    setError('');
    try {
      const paper = await assignmentService.getAssessment(id);
      setQuestions(paper.questions);
    } catch (cause) {
      setError(toApiError(cause).message);
    } finally {
      setBusy(false);
    }
  }

  async function addQuestion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedAssessment || selectedAssessment.status !== 'DRAFT') return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const created = await assignmentService.addQuestionToAssessment(
        selectedAssessment.id,
        question,
      );
      setQuestions((current) => [...current, created]);
      setQuestion(emptyQuestion);
      setMessage('Question added to the draft.');
    } catch (cause) {
      setError(toApiError(cause).message);
    } finally {
      setBusy(false);
    }
  }

  async function publishAssessment() {
    if (!selectedAssessment || questions.length === 0) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const published = await assignmentService.publishAssessment(selectedAssessment.id);
      setAssessments((current) =>
        current.map((assessment) => (assessment.id === published.id ? published : assessment)),
      );
      setMessage('Assessment published.');
    } catch (cause) {
      setError(toApiError(cause).message);
    } finally {
      setBusy(false);
    }
  }

  function updateQuestion(field: keyof NewQuestion, value: string) {
    setQuestion((current) => ({
      ...current,
      [field]: field === 'points' ? Number(value) : value,
    }));
  }

  function changeCourse(id: string) {
    setCourseId(id);
    setAssessments([]);
    setSelectedAssessmentId('');
    setQuestions([]);
    setError('');
  }

  return (
    <div className="assignments-page">
      <header className="assignments-header">
        <h1>Manage assessments</h1>
        <p>Create a draft, add questions, and publish it for enrolled learners.</p>
      </header>
      {loading && <p role="status">Loading your courses…</p>}
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      {!loading && courses.length === 0 && <p>You do not have a course to manage yet.</p>}
      {courses.length > 0 && (
        <>
          <label htmlFor="assessment-course">Course</label>
          <select
            id="assessment-course"
            value={courseId}
            onChange={(event) => changeCourse(event.target.value)}
          >
            {courses.map((course) => (
              <option key={course.id} value={course.id}>
                {course.title}
              </option>
            ))}
          </select>

          <form className="assignment-form" onSubmit={(event) => void createAssessment(event)}>
            <h2>Create assessment draft</h2>
            <label htmlFor="assessment-title">Title</label>
            <input
              id="assessment-title"
              required
              maxLength={200}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
            />
            <label htmlFor="assessment-attempt-limit">Attempt limit</label>
            <input
              id="assessment-attempt-limit"
              type="number"
              min={1}
              value={attemptLimit}
              onChange={(event) => setAttemptLimit(Number(event.target.value))}
            />
            <button type="submit" disabled={busy}>
              Create draft
            </button>
          </form>

          <section className="assignments-panel">
            <h2>Assessment drafts and published assessments</h2>
            <label htmlFor="assessment-select">Assessment</label>
            <select
              id="assessment-select"
              value={selectedAssessmentId}
              onChange={(event) => void selectAssessment(event.target.value)}
            >
              <option value="">Select an assessment</option>
              {assessments.map((assessment) => (
                <option key={assessment.id} value={assessment.id}>
                  {assessment.title} ({assessment.status})
                </option>
              ))}
            </select>
            {selectedAssessment && (
              <div>
                <h3>{selectedAssessment.title}</h3>
                <p>Attempt limit: {selectedAssessment.attemptLimit}</p>
                <ul>
                  {questions.map((item, index) => (
                    <li key={item.id}>
                      {index + 1}. {item.prompt}
                    </li>
                  ))}
                </ul>
                {selectedAssessment.status === 'DRAFT' && (
                  <>
                    <form className="assignment-form" onSubmit={(event) => void addQuestion(event)}>
                      <fieldset disabled={busy}>
                        <legend>Add a single-choice question</legend>
                        <label htmlFor="assessment-question-prompt">Question text</label>
                        <textarea
                          id="assessment-question-prompt"
                          required
                          maxLength={500}
                          value={question.prompt}
                          onChange={(event) => updateQuestion('prompt', event.target.value)}
                        />
                        {optionLabels.map((option) => (
                          <label key={option}>
                            Option {option}
                            <input
                              required
                              maxLength={250}
                              value={question[`option${option}`]}
                              onChange={(event) =>
                                updateQuestion(
                                  `option${option}` as keyof NewQuestion,
                                  event.target.value,
                                )
                              }
                            />
                          </label>
                        ))}
                        <label htmlFor="assessment-correct-option">Correct option</label>
                        <select
                          id="assessment-correct-option"
                          value={question.correctOption}
                          onChange={(event) =>
                            updateQuestion('correctOption', event.target.value as AnswerOption)
                          }
                        >
                          {optionLabels.map((option) => (
                            <option key={option} value={option}>
                              {option}
                            </option>
                          ))}
                        </select>
                      </fieldset>
                      <button type="submit" disabled={busy}>
                        Add question
                      </button>
                    </form>
                    <button
                      type="button"
                      disabled={busy || questions.length === 0}
                      onClick={() => void publishAssessment()}
                    >
                      Publish assessment
                    </button>
                  </>
                )}
                {selectedAssessment.status === 'PUBLISHED' && <p>This assessment is published.</p>}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
