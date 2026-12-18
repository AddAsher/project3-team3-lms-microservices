import { useState } from 'react';
import { userHasRole } from '../../../auth/roles';
import './CreateCoursePage.css';
import '../../../styles/components.css';
import { saveDraftCourse } from '../../../services/courseStorage';
import { liveCourseService } from '../../../services/liveCourseService';
import { MOCK_COURSE } from '../../../services/env';
import { useCourseCategories } from '../useCourseCategories';
import { useAuth } from '../../../context/AuthContext';
import { useActiveTrainers } from '../useActiveTrainers';

type CreateCoursePageProps = {
  onSaved?: () => void;
};

type RequiredCourseField = 'title' | 'category' | 'summary' | 'trainer';
type FieldErrors = Partial<Record<RequiredCourseField, string>>;

export default function CreateCoursePage({ onSaved }: CreateCoursePageProps) {
  const { user } = useAuth();
  const isAdmin = userHasRole(user, 'ADMIN');
  const currentUserName = user ? `${user.firstName} ${user.lastName}` : 'Not assigned';

  // Form values
  const { categories: courseCategories, categoriesFailed } = useCourseCategories();
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('');
  const [summary, setSummary] = useState('');
  const [description, setDescription] = useState('');
  const [objectives, setObjectives] = useState('');
  const [prerequisites, setPrerequisites] = useState('');

  // Feedback messages
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  // The trainer responsible for the course
  const [trainerId, setTrainerId] = useState('');
  const { trainers, trainerDirectoryStatus } = useActiveTrainers(isAdmin ? user?.id : undefined);

  const selectedTrainer = trainers.find((trainer) => String(trainer.id) === trainerId);
  const trainerPlaceholder =
    trainerDirectoryStatus === 'loading'
      ? 'Loading trainers…'
      : trainerDirectoryStatus === 'error'
        ? 'Unable to load trainers'
        : trainers.length === 0
          ? 'No active trainers available'
          : 'Select an active trainer';
  const assignedTrainer = isAdmin
    ? selectedTrainer && {
        id: selectedTrainer.id,
        name: `${selectedTrainer.firstName} ${selectedTrainer.lastName}`,
      }
    : user && userHasRole(user, 'TRAINER') && user.status === 'ACTIVE'
      ? { id: user.id, name: currentUserName }
      : undefined;

  function clearFieldError(field: RequiredCourseField) {
    setFieldErrors((current) => {
      const next = { ...current };
      delete next[field];
      return next;
    });
  }

  async function handleSave() {
    if (saving) return;
    const nextErrors: FieldErrors = {};
    if (!title.trim()) nextErrors.title = 'Course title is required.';
    if (!category) nextErrors.category = 'Category is required.';
    if (!summary.trim()) nextErrors.summary = 'Short summary is required.';
    if (!assignedTrainer) nextErrors.trainer = 'A valid trainer assignment is required.';

    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      setError('Please complete all required fields.');
      setMessage('');
      return;
    }

    const newCourse = {
      id: Date.now(),
      title: title.trim(),
      category,
      summary: summary.trim(),
      description: description.trim(),
      objectives: objectives.trim(),
      prerequisites: prerequisites.trim(),
      status: 'DRAFT' as const,
      trainerId: assignedTrainer?.id ?? '',
      trainerName: assignedTrainer?.name ?? 'Not assigned',
    };

    setSaving(true);
    try {
      if (!MOCK_COURSE) await liveCourseService.create(newCourse);
      else saveDraftCourse(newCourse);
    } catch {
      setError(
        !MOCK_COURSE ? 'Unable to save the draft.' : 'Unable to save the draft in this browser.',
      );
      setMessage('');
      return;
    } finally {
      setSaving(false);
    }

    setError('');
    setMessage('Course draft saved successfully!');

    setTitle('');
    setCategory('');
    setSummary('');
    setDescription('');
    setObjectives('');
    setPrerequisites('');
    onSaved?.();
  }

  return (
    <main className="course-layout create-course-page">
      <div className="create-course-header">
        <h1>Create New Course</h1>
        <p>Enter course information to prepare your curriculum.</p>
      </div>

      {categoriesFailed && <p role="alert">Course categories could not be loaded.</p>}
      <form
        className="create-course-form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void handleSave();
        }}
      >
        <div className="create-form-group">
          <label htmlFor="course-title">Course Title *</label>

          <input
            id="course-title"
            type="text"
            value={title}
            maxLength={150}
            aria-invalid={Boolean(fieldErrors.title)}
            aria-describedby={fieldErrors.title ? 'course-title-error' : undefined}
            onChange={(event) => {
              setTitle(event.target.value);
              clearFieldError('title');
            }}
            placeholder="Enter course title"
          />
          {fieldErrors.title && <p id="course-title-error">{fieldErrors.title}</p>}
        </div>

        <div className="create-form-group">
          <label htmlFor="course-category">Category *</label>

          <select
            id="course-category"
            value={category}
            aria-invalid={Boolean(fieldErrors.category)}
            aria-describedby={fieldErrors.category ? 'course-category-error' : undefined}
            onChange={(event) => {
              setCategory(event.target.value);
              clearFieldError('category');
            }}
            required
          >
            <option value="">Select Category</option>

            {courseCategories.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </div>

        <div className="create-form-group">
          <label htmlFor="assigned-trainer">Assigned Trainer</label>

          {isAdmin ? (
            <select
              id="assigned-trainer"
              value={trainerId}
              disabled={trainerDirectoryStatus !== 'ready' || trainers.length === 0}
              aria-invalid={Boolean(fieldErrors.trainer)}
              aria-describedby={fieldErrors.trainer ? 'assigned-trainer-error' : undefined}
              onChange={(event) => {
                setTrainerId(event.target.value);
                clearFieldError('trainer');
              }}
            >
              <option value="">{trainerPlaceholder}</option>
              {trainers.map((trainer) => (
                <option key={trainer.id} value={trainer.id}>
                  {trainer.firstName} {trainer.lastName}
                </option>
              ))}
            </select>
          ) : (
            <input id="assigned-trainer" type="text" value={currentUserName} readOnly />
          )}
          {fieldErrors.trainer && <p id="assigned-trainer-error">{fieldErrors.trainer}</p>}
        </div>

        <div className="create-form-group">
          <label htmlFor="course-summary">Short Summary *</label>

          <textarea
            id="course-summary"
            rows={2}
            value={summary}
            aria-invalid={Boolean(fieldErrors.summary)}
            aria-describedby={fieldErrors.summary ? 'course-summary-error' : undefined}
            onChange={(event) => {
              setSummary(event.target.value);
              clearFieldError('summary');
            }}
            placeholder="Write a short course summary"
          />
          {fieldErrors.summary && <p id="course-summary-error">{fieldErrors.summary}</p>}
        </div>

        <div className="create-form-group">
          <label htmlFor="course-description">Full Description</label>

          <textarea
            id="course-description"
            rows={4}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="Explain what the course covers"
          />
        </div>

        <div className="create-form-group">
          <label htmlFor="course-objectives">Learning Objectives</label>

          <textarea
            id="course-objectives"
            rows={3}
            value={objectives}
            onChange={(event) => setObjectives(event.target.value)}
            placeholder="What will students learn?"
          />
        </div>

        <div className="create-form-group">
          <label htmlFor="course-prerequisites">Prerequisites</label>

          <textarea
            id="course-prerequisites"
            rows={3}
            value={prerequisites}
            onChange={(event) => setPrerequisites(event.target.value)}
            placeholder="What knowledge is required?"
          />
        </div>

        <div className="create-course-actions">
          <span className="draft-label">Status: Draft</span>

          <button type="submit" className="lms-btn lms-btn-primary" disabled={saving}>
            {saving ? 'Saving…' : 'Save Draft'}
          </button>
        </div>

        {error && (
          <p className="course-error" role="alert">
            {error}
          </p>
        )}

        {message && (
          <p className="course-success" role="status">
            {message}
          </p>
        )}
      </form>
    </main>
  );
}
