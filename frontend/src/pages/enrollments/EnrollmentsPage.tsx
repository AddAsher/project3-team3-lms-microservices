import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { getPublishedCourseById, getPublishedCourses } from '../../services/courseCatalogue';
import { enrollmentService } from '../../services/enrollmentService';
import { MOCK_ENROLMENT } from '../../services/env';
import type { Course } from '../../mocks/mockCourses';
import type { Enrollment } from '../../types/enrollment';
import './EnrollmentsPage.css';

type CourseForEnrollment = Omit<Course, 'id'> & { id: number | string; routeId?: number };
type EnrolledCourse = Enrollment & { course: CourseForEnrollment | null };

export default function EnrollmentsPage() {
  const { user } = useAuth();
  const [courses, setCourses] = useState<EnrolledCourse[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | Enrollment['status']>('ALL');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [updatingEnrollmentId, setUpdatingEnrollmentId] = useState<number | string | null>(null);

  useEffect(() => {
    let active = true;
    Promise.resolve()
      .then(async () => {
        if (!user) {
          setError('Sign in to view your enrolled courses.');
          setLoading(false);
          return [];
        }
        setLoading(true);
        setError('');
        return enrollmentService.listMyEnrollments(user.id);
      })
      .then((enrollments) =>
        Promise.all(
          enrollments.map(async (enrollment) => {
            try {
              let course: CourseForEnrollment | null = null;
              if (typeof enrollment.courseId === 'number') {
                const catalogueCourse = getPublishedCourseById(enrollment.courseId);
                course = catalogueCourse ? { ...catalogueCourse, routeId: catalogueCourse.id } : null;
              } else if (!MOCK_ENROLMENT) {
                const backendCourse = await enrollmentService.getCourseSummary(enrollment.courseId);
                const catalogueCourse = getPublishedCourses().find(
                  (item) => item.title.trim().toLowerCase() === backendCourse.title.trim().toLowerCase(),
                );
                course = {
                  id: backendCourse.id,
                  routeId: catalogueCourse?.id,
                  title: backendCourse.title,
                  category: catalogueCourse?.category ?? 'Course',
                  trainer: catalogueCourse?.trainer ?? 'Not available',
                  summary: catalogueCourse?.summary ?? backendCourse.description ?? '',
                  description: catalogueCourse?.description ?? backendCourse.description ?? '',
                  objectives: catalogueCourse?.objectives ?? '',
                  prerequisites: catalogueCourse?.prerequisites ?? '',
                  status: backendCourse.status ?? 'PUBLISHED',
                };
              }
              return { ...enrollment, course };
            } catch {
              return { ...enrollment, course: null };
            }
          }),
        ),
      )
      .then((loadedCourses) => {
        if (active) setCourses(loadedCourses);
      })
      .catch(() => {
        if (active) setError('Your enrolled courses could not be loaded. Please try again.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [user]);

  const filteredCourses = useMemo(() => {
    const query = search.trim().toLowerCase();
    return courses.filter(({ course, status }) => {
      const matchesSearch = course
        ? `${course.title} ${course.category} ${course.trainer}`.toLowerCase().includes(query)
        : 'unavailable course'.includes(query);
      return matchesSearch && (statusFilter === 'ALL' || status === statusFilter);
    });
  }, [courses, search, statusFilter]);

  const activeCount = courses.filter(
    ({ status }) => status === 'ENROLLED' || status === 'CONFIRMED',
  ).length;
  const completedCount = courses.filter(({ status }) => status === 'COMPLETED').length;

  async function handleUnenroll(enrollmentId: number | string) {
    if (!user) return;
    setUpdatingEnrollmentId(enrollmentId);
    setMessage('');
    try {
      const updated = await enrollmentService.unenroll(enrollmentId, user.id);
      setCourses((current) =>
        current.map((item) => (item.id === enrollmentId ? { ...item, ...updated } : item)),
      );
      setMessage('You have unenrolled from the course.');
    } catch {
      setError('You could not be unenrolled. Please try again.');
    } finally {
      setUpdatingEnrollmentId(null);
    }
  }

  return (
    <div className="enrollments-page">
      <header className="enrollments-header">
        <h1>My enrollments</h1>
        <p>Open an enrolled course to continue learning.</p>
      </header>

      <section className="enrollments-overview" aria-label="Enrollment overview">
        <article className="enrollments-stat">
          <p>Active courses</p>
          <strong>{loading ? '—' : activeCount}</strong>
          <span>Courses available to continue</span>
        </article>
        <article className="enrollments-stat">
          <p>Completed courses</p>
          <strong>{loading ? '—' : completedCount}</strong>
          <span>Your completed learning</span>
        </article>
      </section>

      <section className="enrollments-panel" aria-labelledby="enrollments-panel-title">
        <div className="enrollments-panel-header">
          <div>
            <h2 id="enrollments-panel-title">Your courses</h2>
            <p>Select a course to access its learning content.</p>
          </div>
          <div className="enrollments-filters">
            <div className="enrollments-field">
              <label htmlFor="enrollment-search">Search courses</label>
              <input
                id="enrollment-search"
                type="search"
                placeholder="Search courses"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </div>
            <div className="enrollments-field">
              <label htmlFor="enrollment-status-filter">Filter by status</label>
              <select
                id="enrollment-status-filter"
                value={statusFilter}
                onChange={(event) =>
                  setStatusFilter(event.target.value as 'ALL' | Enrollment['status'])
                }
              >
                <option value="ALL">All enrollments</option>
                <option value="ENROLLED">Enrolled</option>
                <option value="PENDING">Pending</option>
                <option value="CONFIRMED">Confirmed</option>
                <option value="REJECTED">Rejected</option>
                <option value="UNENROLLED">Unenrolled</option>
                <option value="COMPLETED">Completed</option>
              </select>
            </div>
          </div>
        </div>

        {loading && <p role="status">Loading your enrollments…</p>}
        {error && <p role="alert">{error}</p>}
        {message && <p role="status">{message}</p>}

        {!loading && !error && (
          <div className="enrollments-list">
            {filteredCourses.map(({ id, courseId, course, status }) => (
              <article className="enrollment-card" key={id}>
                <div className="enrollment-card-header">
                  <div>
                    <p className="enrollment-category">
                      {course?.category ?? 'Course unavailable'}
                    </p>
                    <h3>{course?.title ?? `Course ${courseId}`}</h3>
                    {course && <p className="enrollment-trainer">Trainer: {course.trainer}</p>}
                  </div>
                  <span className={`enrollment-status enrollment-status-${status.toLowerCase()}`}>
                    {status === 'ENROLLED'
                      ? 'Enrolled'
                      : status === 'CONFIRMED'
                        ? 'Confirmed'
                        : status === 'PENDING'
                          ? 'Pending'
                          : status === 'REJECTED'
                            ? 'Rejected'
                            : status === 'COMPLETED'
                              ? 'Completed'
                              : 'Unenrolled'}
                  </span>
                </div>
                {course && <p className="enrollment-summary">{course.summary}</p>}
                {(course || status === 'ENROLLED') && (
                  <div className="enrollment-card-actions">
                    {course &&
                      course.routeId !== undefined &&
                      ['ENROLLED', 'CONFIRMED', 'COMPLETED'].includes(status) && (
                      <Link
                        className="enrollment-action"
                        to={`/courses/${course.routeId}/learn`}
                        state={{ courseTitle: course.title }}
                        aria-label={`Access ${course.title}`}
                      >
                        Access course
                      </Link>
                    )}
                    {MOCK_ENROLMENT && status === 'ENROLLED' && (
                      <button
                        className="enrollment-action enrollment-action-secondary"
                        type="button"
                        disabled={updatingEnrollmentId === id}
                        onClick={() => void handleUnenroll(id)}
                      >
                        {updatingEnrollmentId === id ? 'Unenrolling…' : 'Unenroll'}
                      </button>
                    )}
                    {MOCK_ENROLMENT && course && status === 'UNENROLLED' && (
                      <Link className="enrollment-action" to={`/courses/${course.id}`}>
                        Enroll again
                      </Link>
                    )}
                  </div>
                )}
              </article>
            ))}
            {filteredCourses.length === 0 && (
              <div className="enrollments-empty">
                <p>
                  {courses.length === 0
                    ? 'You are not enrolled in any courses yet.'
                    : 'No enrollments match these filters.'}
                </p>
                {courses.length === 0 && (
                  <Link className="enrollment-action" to="/courses">
                    Browse course catalogue
                  </Link>
                )}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
