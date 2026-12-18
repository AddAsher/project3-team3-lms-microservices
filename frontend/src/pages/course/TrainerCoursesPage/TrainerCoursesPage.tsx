import { useEffect, useState } from 'react';
import { userHasRole } from '../../../auth/roles';
import { Link } from 'react-router-dom';
import { getDraftCourses, changeCourseStatus } from '../../../services/courseStorage';
import { liveCourseService } from '../../../services/liveCourseService';
import { CourseCategoryForm } from './CourseCategoryForm';
import { MOCK_COURSE } from '../../../services/env';
import type { CourseDraft, CourseStatus } from '../../../services/courseStorage';
import './TrainerCoursesPage.css';
import '../../../styles/components.css';
import { useAuth } from '../../../context/AuthContext';

type TrainerCoursesPageProps = {
  onEdit: (courseId: number) => void;
  onCreate: () => void;
};

type CourseFilter = 'ALL' | CourseStatus;

export default function TrainerCoursesPage({ onEdit, onCreate }: TrainerCoursesPageProps) {
  const { user } = useAuth();
  const isAdmin = userHasRole(user, 'ADMIN');
  const loadCourses = () =>
    getDraftCourses().filter((course) => isAdmin || course.trainerId === user?.id);

  // Admins can manage all mock courses; trainers can manage their own courses.
  const [courses, setCourses] = useState<CourseDraft[]>(() => (!MOCK_COURSE ? [] : loadCourses()));

  // Search and filter values
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<CourseFilter>('ALL');
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (MOCK_COURSE) return;
    let active = true;
    void liveCourseService.managed().then(
      (result) => {
        if (active) setCourses(result);
      },
      () => {
        if (active) setMessage('Courses could not be loaded.');
      },
    );
    return () => {
      active = false;
    };
  }, [user?.id, user?.roles]);

  // Dashboard counts
  const totalCourses = courses.length;

  const draftCount = courses.filter((course) => course.status === 'DRAFT').length;

  const publishedCount = courses.filter((course) => course.status === 'PUBLISHED').length;

  const archivedCount = courses.filter((course) => course.status === 'ARCHIVED').length;

  // Search and status filtering
  const filteredCourses = courses.filter((course) => {
    const searchText = search.toLowerCase().trim();

    const matchesSearch =
      course.title.toLowerCase().includes(searchText) ||
      course.category.toLowerCase().includes(searchText) ||
      course.summary.toLowerCase().includes(searchText);

    const matchesStatus = filter === 'ALL' || course.status === filter;

    return matchesSearch && matchesStatus;
  });

  // Change status using existing localStorage service
  async function handleStatusChange(courseId: number, newStatus: CourseStatus) {
    const course = courses.find((item) => item.id === courseId);

    if (!course) return;

    const action = newStatus === 'PUBLISHED' ? 'publish' : 'archive';

    if (!window.confirm(`Are you sure you want to ${action} "${course.title}"?`)) {
      return;
    }

    try {
      if (!MOCK_COURSE) {
        const updated = await liveCourseService.changeStatus(courseId, action);
        setCourses((current) => current.map((item) => (item.id === courseId ? updated : item)));
      } else if (changeCourseStatus(courseId, newStatus)) {
        setCourses(loadCourses());
      } else {
        setMessage('Unable to change course status.');
        return;
      }

      setMessage(`Course ${action} action completed.`);
    } catch {
      setMessage('Could not save the change.');
    }
  }

  return (
    <main className="course-layout trainer-courses-page">
      {/* Page heading */}
      <header className="trainer-studio-header">
        <div>
          <h1>Manage Courses</h1>
          <p>Create and manage your course curriculum.</p>
        </div>

        <button type="button" className="lms-btn lms-btn-primary" onClick={onCreate}>
          + Create Course
        </button>
      </header>

      {!MOCK_COURSE && isAdmin && <CourseCategoryForm />}

      {/* Statistics */}
      <section className="trainer-stats" aria-label="Course statistics">
        <div className="lms-card">
          <p>Total Courses</p>
          <strong>{totalCourses}</strong>
        </div>

        <div className="lms-card">
          <p>Draft Courses</p>
          <strong>{draftCount}</strong>
        </div>

        <div className="lms-card">
          <p>Published</p>
          <strong>{publishedCount}</strong>
        </div>

        <div className="lms-card">
          <p>Archived</p>
          <strong>{archivedCount}</strong>
        </div>
      </section>

      {/* Course search */}
      <section className="trainer-search-section">
        <label htmlFor="trainer-course-search">Search Your Courses</label>

        <input
          id="trainer-course-search"
          className="lms-input"
          type="search"
          placeholder="Search by title, category, or summary..."
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </section>

      {/* Status filters */}
      <div className="course-status-filters" aria-label="Filter courses by status">
        {(['ALL', 'DRAFT', 'PUBLISHED', 'ARCHIVED'] as const).map((status) => (
          <button
            key={status}
            type="button"
            className={filter === status ? 'lms-btn lms-btn-primary' : 'lms-btn lms-btn-secondary'}
            aria-pressed={filter === status}
            onClick={() => setFilter(status)}
          >
            {status === 'ALL' ? 'All Courses' : status}
          </button>
        ))}
      </div>

      {message && (
        <p className="course-feedback" role="status">
          {message}
        </p>
      )}

      {/* Course results */}
      {filteredCourses.length === 0 ? (
        <div className="lms-card trainer-empty-state">
          <h2>No courses found</h2>
          <p>Try a different search or select another status.</p>
        </div>
      ) : (
        <section className="trainer-course-grid" aria-label="Managed courses">
          {filteredCourses.map((course) => (
            <article className="lms-card" key={course.id}>
              <div className="trainer-course-top">
                <h2>{course.title}</h2>

                <span className={`course-status status-${course.status.toLowerCase()}`}>
                  {course.status}
                </span>
              </div>

              <p>
                <strong>Category:</strong> {course.category}
              </p>

              <p>
                <strong>Trainer:</strong> {course.trainerName || 'Not assigned'}
              </p>

              <p>{course.summary}</p>

              <div className="course-actions">
                {course.status === 'DRAFT' && (
                  <>
                    <button
                      type="button"
                      className="lms-btn lms-btn-secondary"
                      onClick={() => onEdit(course.id)}
                    >
                      Edit
                    </button>

                    <button
                      type="button"
                      className="lms-btn lms-btn-primary"
                      onClick={() => handleStatusChange(course.id, 'PUBLISHED')}
                    >
                      Publish
                    </button>
                  </>
                )}

                {/* M3: edit this course's modules and lessons. */}
                {course.status !== 'ARCHIVED' && (
                  <Link
                    className="lms-btn lms-btn-secondary"
                    to={`/trainer/courses/${course.id}/content`}
                    aria-label={`Edit content: ${course.title}`}
                  >
                    Edit content
                  </Link>
                )}

                {course.status !== 'ARCHIVED' && (
                  <button
                    type="button"
                    className="lms-btn lms-btn-secondary"
                    onClick={() => handleStatusChange(course.id, 'ARCHIVED')}
                  >
                    Archive
                  </button>
                )}

                {course.status === 'ARCHIVED' && (
                  <span className="archived-message">This course is archived.</span>
                )}
              </div>
            </article>
          ))}
        </section>
      )}
    </main>
  );
}
