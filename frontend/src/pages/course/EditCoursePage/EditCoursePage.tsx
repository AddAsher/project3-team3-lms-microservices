import { useState } from 'react';
import { userHasRole } from '../../../auth/roles';
import { getDraftCourses, updateDraftCourse } from '../../../services/courseStorage';
import type { CourseDraft } from '../../../services/courseStorage';
import { liveCourseService } from '../../../services/liveCourseService';
import { MOCK_COURSE } from '../../../services/env';
import '../CreateCoursePage/CreateCoursePage.css';
import { useCourseCategories } from '../useCourseCategories';
import { useAuth } from '../../../context/AuthContext';
import { useActiveTrainers } from '../useActiveTrainers';

type EditCoursePageProps = {
  courseId: number;
  onBack: () => void;
  initialCourse?: CourseDraft;
};

type EditableCourseField = 'title' | 'category' | 'summary';
type FieldErrors = Partial<Record<EditableCourseField, string>>;

export default function EditCoursePage({ courseId, onBack, initialCourse }: EditCoursePageProps) {
  const { user } = useAuth();

  // Find the course selected by the trainer.
  const { categories: courseCategories, categoriesFailed } = useCourseCategories();
  const [course] = useState<CourseDraft | undefined>(() =>
    !MOCK_COURSE
      ? initialCourse
      : getDraftCourses().find(
          (item) =>
            item.id === courseId && (userHasRole(user, 'ADMIN') || item.trainerId === user?.id),
        ),
  );

  // Pre-fill the form using the saved course.
  const [title, setTitle] = useState(course?.title ?? '');
  const [category, setCategory] = useState(course?.category ?? '');
  const [summary, setSummary] = useState(course?.summary ?? '');
  const [description, setDescription] = useState(course?.description ?? '');
  const [objectives, setObjectives] = useState(course?.objectives ?? '');
  const [prerequisites, setPrerequisites] = useState(course?.prerequisites ?? '');
  const [trainerId, setTrainerId] = useState(course?.trainerId);
  const isAdmin = userHasRole(user, 'ADMIN');
  const { trainers, trainerDirectoryStatus } = useActiveTrainers(
    isAdmin && course ? user?.id : undefined,
  );

  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  if (!course) {
    return (
      <main className="course-layout create-course-page">
        <h1>Course Not Found</h1>
        <p>This draft could not be found.</p>
        <button onClick={onBack}>Back to Courses</button>
      </main>
    );
  }

  function clearFieldError(field: EditableCourseField) {
    setFieldErrors((current) => {
      const next = { ...current };
      delete next[field];
      return next;
    });
  }

  const handleUpdate = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const nextErrors: FieldErrors = {};
    if (!title.trim()) nextErrors.title = 'Course title is required.';
    if (!category) nextErrors.category = 'Category is required.';
    if (!summary.trim()) nextErrors.summary = 'Short summary is required.';
    setFieldErrors(nextErrors);

    if (Object.keys(nextErrors).length > 0) {
      setError('Please complete the required fields.');
      return;
    }

    const replacementTrainer = trainers.find((trainer) => trainer.id === trainerId);
    const updatedCourse: CourseDraft = {
      ...course,
      id: courseId,
      title: title.trim(),
      category,
      summary: summary.trim(),
      description: description.trim(),
      objectives: objectives.trim(),
      prerequisites: prerequisites.trim(),
      status: 'DRAFT',
      trainerId: replacementTrainer?.id ?? course.trainerId,
      trainerName: replacementTrainer
        ? `${replacementTrainer.firstName} ${replacementTrainer.lastName}`
        : course.trainerName,
    };

    try {
      if (!MOCK_COURSE) {
        await liveCourseService.edit(updatedCourse);
      } else if (!updateDraftCourse(updatedCourse)) {
        setError('Course was not found. Changes were not saved.');
        return;
      }

      // Return to Manage Courses after saving.
      onBack();
    } catch {
      setError(
        !MOCK_COURSE ? 'Unable to save changes.' : 'Unable to save changes in this browser.',
      );
    }
  };

  return (
    <main className="course-layout create-course-page">
      <div className="create-course-header">
        <h1>Edit Course</h1>
        <p>Update your course information.</p>
      </div>

      {categoriesFailed && <p role="alert">Course categories could not be loaded.</p>}
      <form className="create-course-form" noValidate onSubmit={handleUpdate}>
        <div className="create-form-group">
          <label htmlFor="edit-trainer">Assigned Trainer</label>

          {isAdmin ? (
            <select
              id="edit-trainer"
              value={trainerId}
              disabled={trainerDirectoryStatus !== 'ready' || trainers.length === 0}
              onChange={(event) => setTrainerId(event.target.value)}
            >
              {!trainers.some((trainer) => trainer.id === course.trainerId) && (
                <option value={course.trainerId}>{course.trainerName || 'Not assigned'}</option>
              )}
              {trainers.map((trainer) => (
                <option key={trainer.id} value={trainer.id}>
                  {trainer.firstName} {trainer.lastName}
                </option>
              ))}
            </select>
          ) : (
            <input id="edit-trainer" value={course.trainerName || 'Not assigned'} readOnly />
          )}
          {trainerDirectoryStatus === 'error' && (
            <p role="alert">Active trainers could not be loaded.</p>
          )}
        </div>

        <div className="create-form-group">
          <label htmlFor="edit-title">Course Title *</label>
          <input
            id="edit-title"
            value={title}
            aria-invalid={Boolean(fieldErrors.title)}
            aria-describedby={fieldErrors.title ? 'edit-title-error' : undefined}
            onChange={(e) => {
              setTitle(e.target.value);
              clearFieldError('title');
            }}
            required
            maxLength={150}
          />
          {fieldErrors.title && <p id="edit-title-error">{fieldErrors.title}</p>}
        </div>

        <div className="create-form-group">
          <label htmlFor="edit-category">Category *</label>

          <select
            id="edit-category"
            value={category}
            aria-invalid={Boolean(fieldErrors.category)}
            aria-describedby={fieldErrors.category ? 'edit-category-error' : undefined}
            onChange={(event) => {
              setCategory(event.target.value);
              clearFieldError('category');
            }}
            required
          >
            <option value="">Select Category</option>

            {category && !courseCategories.includes(category) && (
              <option value={category}>{category}</option>
            )}

            {courseCategories.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </div>

        <div className="create-form-group">
          <label htmlFor="edit-summary">Short Summary *</label>
          <textarea
            id="edit-summary"
            rows={2}
            value={summary}
            aria-invalid={Boolean(fieldErrors.summary)}
            aria-describedby={fieldErrors.summary ? 'edit-summary-error' : undefined}
            onChange={(e) => {
              setSummary(e.target.value);
              clearFieldError('summary');
            }}
            required
          />
          {fieldErrors.summary && <p id="edit-summary-error">{fieldErrors.summary}</p>}
        </div>

        <div className="create-form-group">
          <label htmlFor="edit-description">Description</label>
          <textarea
            id="edit-description"
            rows={4}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>

        <div className="create-form-group">
          <label htmlFor="edit-objectives">Learning Objectives</label>
          <textarea
            id="edit-objectives"
            rows={3}
            value={objectives}
            onChange={(e) => setObjectives(e.target.value)}
          />
        </div>

        <div className="create-form-group">
          <label htmlFor="edit-prerequisites">Prerequisites</label>
          <textarea
            id="edit-prerequisites"
            rows={3}
            value={prerequisites}
            onChange={(e) => setPrerequisites(e.target.value)}
          />
        </div>

        {error && (
          <p className="course-error" role="alert">
            {error}
          </p>
        )}

        <div className="create-course-actions">
          <button type="button" className="lms-btn lms-btn-secondary" onClick={onBack}>
            Cancel
          </button>

          <button type="submit" className="lms-btn lms-btn-primary">
            Save Changes
          </button>
        </div>
      </form>
    </main>
  );
}
