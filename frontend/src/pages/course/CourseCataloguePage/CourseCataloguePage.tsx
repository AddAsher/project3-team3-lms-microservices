import { useCallback, useEffect, useState } from 'react';
import CourseCard from '../../../components/organisms/CourseCard';
import type { Course } from '../../../mocks/mockCourses';
import './CourseCataloguePage.css';
import '../../../styles/components.css';
import { useCourseCategories } from '../useCourseCategories';
import { getPublishedCourses } from '../../../services/courseCatalogue';
import { liveCourseService } from '../../../services/liveCourseService';
import { MOCK_COURSE, MOCK_ENROLMENT } from '../../../services/env';
import { enrollmentService } from '../../../services/enrollmentService';
import type { EnrollmentStatus } from '../../../types/enrollment';

type CourseCatalogueProps = {
  onViewDetails: (course: Course) => void;
  learnerId?: string;
};

export default function CourseCataloguePage({ onViewDetails, learnerId }: CourseCatalogueProps) {
  const { categories: courseCategories, categoriesFailed } = useCourseCategories();
  const [publishedCourses, setPublishedCourses] = useState<Course[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [enrollmentStatuses, setEnrollmentStatuses] = useState<Record<string, EnrollmentStatus>>(
    {},
  );
  const [enrollmentLoadError, setEnrollmentLoadError] = useState('');

  const loadEnrollmentStatuses = useCallback(
    async (id: string) => {
      if (MOCK_ENROLMENT) {
        const enrollments = await enrollmentService.listMyEnrollments(id);
        return Object.fromEntries(
          enrollments.map((enrollment) => [String(enrollment.courseId), enrollment.status]),
        );
      }
      const enrollments = await Promise.all(
        publishedCourses.map((course) => enrollmentService.getCurrentEnrollment(course.id, id)),
      );
      const statuses: Record<string, EnrollmentStatus> = {};
      enrollments.forEach((enrollment) => {
        if (enrollment) statuses[String(enrollment.courseId)] = enrollment.status;
      });
      return statuses;
    },
    [publishedCourses],
  );

  // Remember what the user searches for.
  const [search, setSearch] = useState('');

  // Remember the selected category.
  const [category, setCategory] = useState('All');

  // Remember the current page.
  const [currentPage, setCurrentPage] = useState(1);

  // Remember the number of courses to display per page.
  const [coursesPerPage, setCoursesPerPage] = useState(6);

  useEffect(() => {
    let isActive = true;

    Promise.resolve().then(async () => {
      if (!isActive) return;

      try {
        const courses = !MOCK_COURSE ? await liveCourseService.catalogue() : getPublishedCourses();
        if (isActive) setPublishedCourses(courses);
      } catch {
        if (isActive) setLoadError('Courses could not be loaded. Please try again.');
      } finally {
        if (isActive) setIsLoading(false);
      }
    });

    return () => {
      isActive = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    Promise.resolve()
      .then(async () => {
        if (!learnerId) return {};
        return loadEnrollmentStatuses(learnerId);
      })
      .then((statuses) => {
        if (active) {
          setEnrollmentStatuses(statuses);
          setEnrollmentLoadError('');
        }
      })
      .catch(() => {
        if (active) setEnrollmentLoadError('Enrollment status could not be loaded.');
      });
    return () => {
      active = false;
    };
  }, [learnerId, loadEnrollmentStatuses]);

  const retryEnrollmentStatuses = async () => {
    if (!learnerId) return;
    try {
      setEnrollmentStatuses(await loadEnrollmentStatuses(learnerId));
      setEnrollmentLoadError('');
    } catch {
      setEnrollmentLoadError('Enrollment status could not be loaded.');
    }
  };

  // Filter the published courses.
  const filteredCourses = publishedCourses.filter((course) => {
    const searchableText = [
      course.title,
      course.summary,
      course.description,
      course.objectives,
      course.prerequisites,
      course.trainer,
    ]
      .join(' ')
      .toLowerCase();
    const matchesSearch = searchableText.includes(search.toLowerCase());

    const matchesCategory = category === 'All' || course.category === category;

    return matchesSearch && matchesCategory;
  });

  // Total number of pages
  const totalPages = Math.ceil(filteredCourses.length / coursesPerPage);

  // Find where the current page starts
  const startIndex = (currentPage - 1) * coursesPerPage;

  // Only show courses belonging to the current page
  const paginatedCourses = filteredCourses.slice(startIndex, startIndex + coursesPerPage);

  if (isLoading) {
    return (
      <main className="course-layout catalogue-page">
        <p className="catalogue-message" role="status">
          Loading courses...
        </p>
      </main>
    );
  }

  if (loadError) {
    return (
      <main className="course-layout catalogue-page">
        <p className="catalogue-message" role="alert">
          {loadError}
        </p>
        <button
          type="button"
          className="lms-btn lms-btn-secondary"
          onClick={() => window.location.reload()}
        >
          Try Again
        </button>
      </main>
    );
  }

  return (
    <main className="course-layout catalogue-page">
      <header className="catalogue-header">
        <div>
          <h1>Explore Courses</h1>
          <p>Discover courses to develop your skills.</p>
        </div>

        <span className="catalogue-count">{filteredCourses.length} Courses</span>
      </header>

      {categoriesFailed && <p role="alert">Course categories could not be loaded.</p>}
      {enrollmentLoadError && (
        <div className="catalogue-enrollment-message" role="alert">
          <span>{enrollmentLoadError}</span>
          <button type="button" onClick={() => void retryEnrollmentStatuses()}>
            Retry
          </button>
        </div>
      )}
      <section className="catalogue-filters">
        <label htmlFor="course-search">Search Courses</label>

        <input
          id="course-search"
          type="search"
          placeholder="Search title, trainer, description, objectives, or prerequisites..."
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setCurrentPage(1);
          }}
        />

        <label htmlFor="course-category">Category</label>

        <select
          id="course-category"
          value={category}
          onChange={(event) => {
            setCategory(event.target.value);
            setCurrentPage(1);
          }}
        >
          <option value="All">All Categories</option>

          {courseCategories.map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </select>
      </section>

      <section className="course-grid" aria-label="Course results">
        {paginatedCourses.map((course) => (
          <CourseCard
            key={course.id}
            course={course}
            onViewDetails={onViewDetails}
            enrollmentStatus={enrollmentStatuses[String(course.id)]}
          />
        ))}
      </section>

      {filteredCourses.length === 0 && (
        <p className="catalogue-message">No courses found. Try a different search or category.</p>
      )}

      {filteredCourses.length > 0 && (
        <div className="course-pagination">
          <label htmlFor="courses-per-page">Courses per page:</label>

          <select
            id="courses-per-page"
            value={coursesPerPage}
            onChange={(event) => {
              setCoursesPerPage(Number(event.target.value));
              setCurrentPage(1);
            }}
          >
            <option value={3}>3</option>
            <option value={6}>6</option>
            <option value={9}>9</option>
          </select>

          <button
            type="button"
            className="lms-btn lms-btn-secondary"
            disabled={currentPage === 1}
            onClick={() => setCurrentPage(currentPage - 1)}
          >
            Previous
          </button>

          <span>
            Page {currentPage} of {totalPages}
          </span>

          <button
            type="button"
            className="lms-btn lms-btn-secondary"
            disabled={currentPage >= totalPages}
            onClick={() => setCurrentPage(currentPage + 1)}
          >
            Next
          </button>
        </div>
      )}
    </main>
  );
}
