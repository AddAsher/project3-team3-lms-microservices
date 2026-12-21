import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { courseApi } from '../../services/courseApi';
import type { Course, CoursePage, CourseRequest } from '../../services/courseApi';
import { CourseCurriculum } from '../../components/organisms/CourseCurriculum/CourseCurriculum';
import { useAuth } from '../../context/AuthContext';
import { MOCK_ENROLMENT } from '../../services/env';
import CourseEnrollmentAction from '../enrollments/CourseEnrollmentAction';
import './courseLayout.css';
import './TrainerCoursesPage/TrainerCoursesPage.css';
import './CreateCoursePage/CreateCoursePage.css';

const levels = ['BEGINNER', 'INTERMEDIATE', 'ADVANCED'];
const categories = [
  ['10000000-0000-4000-8000-000000000001', 'Programming'],
  ['10000000-0000-4000-8000-000000000004', 'Web Development'],
  ['10000000-0000-4000-8000-000000000005', 'Database'],
  ['10000000-0000-4000-8000-000000000006', 'Data Science'],
  ['10000000-0000-4000-8000-000000000007', 'Cloud Computing'],
  ['10000000-0000-4000-8000-000000000008', 'Cybersecurity'],
];

const pageSize = 12;

function useCourseRequest<T>(path: string, query = '') {
  const [state, setState] = useState<{ data?: T; failed?: boolean }>({});
  useEffect(() => {
    const request = new AbortController();
    void courseApi.read<T>(path + query, request.signal).then(
      ({ data }) => {
        if (!request.signal.aborted) setState({ data });
      },
      () => {
        if (!request.signal.aborted) setState({ failed: true });
      },
    );
    return () => request.abort();
  }, [path, query]);
  return state;
}

function Pagination({
  page,
  totalPages,
  onPage,
}: {
  page: number;
  totalPages: number;
  onPage: (page: number) => void;
}) {
  if (totalPages < 2) return null;
  return (
    <nav className="live-course-pagination" aria-label="Course pages">
      <button
        type="button"
        className="lms-btn lms-btn-secondary"
        disabled={page === 0}
        onClick={() => onPage(page - 1)}
      >
        Previous
      </button>
      <span>
        {' '}
        Page {page + 1} of {totalPages}{' '}
      </span>
      <button
        type="button"
        className="lms-btn lms-btn-secondary"
        disabled={page + 1 >= totalPages}
        onClick={() => onPage(page + 1)}
      >
        Next
      </button>
    </nav>
  );
}

export function LiveCatalogue() {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [level, setLevel] = useState('');
  const [page, setPage] = useState(0);
  const params = new URLSearchParams({
    q: query,
    level,
    page: String(page),
    size: String(pageSize),
  });
  if (category) params.set('categoryId', category);
  const { data, failed } = useCourseRequest<CoursePage>('/courses', '?' + params.toString());
  return (
    <main className="course-layout course-flow live-course-page">
      <h1>Course Catalogue</h1>
      <div className="lms-card live-catalogue-filters" role="group" aria-label="Course filters">
        <label>
          Search courses{' '}
          <input
            placeholder="Search by course title"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setPage(0);
            }}
          />
        </label>
        <label>
          Category{' '}
          <select
            value={category}
            onChange={(event) => {
              setCategory(event.target.value);
              setPage(0);
            }}
          >
            <option value="">All categories</option>
            {categories.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Level{' '}
          <select
            value={level}
            onChange={(event) => {
              setLevel(event.target.value);
              setPage(0);
            }}
          >
            <option value="">All levels</option>
            {levels.map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
        </label>
      </div>
      {failed && <p role="alert">Courses could not be loaded.</p>}
      {!failed && !data && <p role="status">Loading courses…</p>}
      {data && (
        <>
          {data.content.length === 0 && <p>No courses found.</p>}
          <ul className="live-course-list">
            {data.content.map((course) => (
              <li className="live-catalogue-card" key={course.id}>
                <Link
                  className="lms-card course-list-card"
                  to={'/courses/' + course.id}
                  aria-label={course.title}
                >
                  <div className="course-card-icon" aria-hidden="true">
                    📚
                  </div>
                  <h2>{course.title}</h2>
                  <span className="live-course-level">{course.level}</span>
                  <p>{course.description}</p>
                  <span className="live-course-cta" aria-hidden="true">
                    View course →
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <Pagination page={data.page} totalPages={data.totalPages} onPage={setPage} />
        </>
      )}
    </main>
  );
}

export function LiveCourseDetail({ id }: { id: string }) {
  const { user, hasRole } = useAuth();
  const [curriculumRevision, setCurriculumRevision] = useState(0);
  const { data, failed } = useCourseRequest<Course>('/courses/' + encodeURIComponent(id));
  return (
    <main className="course-layout course-flow live-course-page">
      <Link className="lms-btn lms-btn-secondary" to="/courses">
        <span aria-hidden="true">←</span> Back to Courses
      </Link>
      {failed && <p role="alert">Course could not be loaded.</p>}
      {!failed && !data && <p role="status">Loading course…</p>}
      {data && (
        <>
          <header className="lms-card live-course-detail-summary">
            <h1>{data.title}</h1>
            <span className="live-course-level">{data.level}</span>
            <p>{data.description}</p>
          </header>
          <section
            className="lms-card live-course-curriculum"
            aria-labelledby="live-curriculum-title"
          >
            <h2 id="live-curriculum-title">Course curriculum</h2>
            <CourseCurriculum
              key={curriculumRevision}
              courseId={data.id}
              courseTitle={data.title}
            />
          </section>
          {/* M4. The mock enrolments only know the demo catalogue's number ids. */}
          {!MOCK_ENROLMENT && (
            <CourseEnrollmentAction
              courseId={data.id}
              courseTitle={data.title}
              learnerId={hasRole('LEARNER') ? user?.id : undefined}
              onEnrollmentChange={() => setCurriculumRevision((revision) => revision + 1)}
            />
          )}
        </>
      )}
    </main>
  );
}

export function LiveTrainerCourses() {
  const [page, setPage] = useState(0);
  const [revision, setRevision] = useState(0);
  const [pending, setPending] = useState(false);
  const [failedAction, setFailedAction] = useState(false);
  const { data, failed } = useCourseRequest<CoursePage>(
    '/courses/manage',
    '?page=' + page + '&size=' + pageSize + '&sort=title',
  );
  const [updated, setUpdated] = useState<Record<string, Course>>({});
  async function transition(course: Course, action: 'publish' | 'archive') {
    setFailedAction(false);
    setPending(true);
    try {
      const response = await courseApi.transition(course.id, action);
      setUpdated((previous) => ({ ...previous, [course.id]: response.data }));
      setRevision((previous) => previous + 1);
    } catch {
      setFailedAction(true);
    } finally {
      setPending(false);
    }
  }
  return (
    <main className="course-layout course-flow live-course-page">
      <header className="trainer-studio-header">
        <h1>Manage Courses</h1>
        <Link className="lms-btn lms-btn-primary" to="/courses/create">
          Create New Course
        </Link>
      </header>
      {failed && <p role="alert">Courses could not be loaded.</p>}
      {failedAction && <p role="alert">Course status could not be changed.</p>}
      {revision > 0 && !failedAction && <p role="status">Course status updated.</p>}
      {!failed && !data && <p role="status">Loading courses…</p>}
      {data && (
        <>
          {data.content.length === 0 && <p>No courses found.</p>}
          <ul className="trainer-course-grid live-trainer-grid">
            {data.content.map((original) => {
              const course = updated[original.id] ?? original;
              return (
                <li className="lms-card course-list-card" key={course.id}>
                  <h2>{course.title}</h2>
                  <p className={`course-status status-${course.status.toLowerCase()}`}>
                    {course.status} · {course.level}
                  </p>
                  <p className="live-trainer-card-description">{course.description}</p>
                  {course.status === 'DRAFT' && (
                    <div className="course-actions">
                      <Link
                        className="lms-btn lms-btn-secondary"
                        aria-label={'Edit ' + course.title}
                        to={'/trainer/courses/' + course.id + '/edit'}
                      >
                        Edit
                      </Link>
                      <button
                        type="button"
                        className="lms-btn lms-btn-primary"
                        disabled={pending}
                        aria-label={'Publish ' + course.title}
                        onClick={() => void transition(course, 'publish')}
                      >
                        Publish
                      </button>
                    </div>
                  )}
                  {course.status === 'PUBLISHED' && (
                    <button
                      type="button"
                      className="lms-btn lms-btn-secondary"
                      disabled={pending}
                      aria-label={'Archive ' + course.title}
                      onClick={() => void transition(course, 'archive')}
                    >
                      Archive
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          <Pagination page={data.page} totalPages={data.totalPages} onPage={setPage} />
        </>
      )}
    </main>
  );
}

export function LiveCourseEditor({ id }: { id: string }) {
  const { data, failed } = useCourseRequest<Course>('/courses/' + encodeURIComponent(id));
  if (failed) return <p role="alert">Course could not be loaded.</p>;
  if (!data) return <p role="status">Loading course…</p>;
  if (data.status !== 'DRAFT') return <p role="alert">Only draft courses can be edited.</p>;
  return <LiveCourseForm course={data} />;
}

export function LiveCourseForm({ course }: { course?: Course }) {
  const navigate = useNavigate();
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const unknownCategory =
    course?.categoryId && !categories.some(([id]) => id === course.categoryId);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setFailed(false);
    const values = new FormData(event.currentTarget);
    const body: CourseRequest = {
      title: String(values.get('title')).trim(),
      description: String(values.get('description')).trim(),
      level: String(values.get('level')),
      categoryId: String(values.get('categoryId')) || null,
    };
    try {
      await courseApi.save(body, course?.id);
      navigate('/trainer/courses');
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="course-layout course-flow live-course-page live-trainer-editor">
      <Link className="lms-btn lms-btn-secondary" to="/trainer/courses">
        <span aria-hidden="true">←</span> Back to Courses
      </Link>
      <h1>{course ? 'Edit Course' : 'Create New Course'}</h1>
      <form className="create-course-form live-trainer-form" onSubmit={(event) => void save(event)}>
        <label>
          Course Title <input name="title" required maxLength={200} defaultValue={course?.title} />
        </label>
        <label>
          Full Description{' '}
          <textarea
            name="description"
            rows={5}
            required
            maxLength={10000}
            defaultValue={course?.description}
          />
        </label>
        <label>
          Level{' '}
          <select name="level" defaultValue={course?.level ?? 'BEGINNER'}>
            {levels.map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
        </label>
        <label>
          Category{' '}
          <select name="categoryId" defaultValue={course?.categoryId ?? ''}>
            <option value="">No category</option>
            {unknownCategory && <option value={course?.categoryId ?? ''}>Existing category</option>}
            {categories.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="lms-btn lms-btn-primary" disabled={saving}>
          {saving ? 'Saving…' : 'Save Draft'}
        </button>
        {failed && (
          <p className="course-error" role="alert">
            Course could not be saved.
          </p>
        )}
      </form>
    </main>
  );
}
