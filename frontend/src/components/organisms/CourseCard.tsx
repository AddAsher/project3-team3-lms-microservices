import type { Course } from '../../mocks/mockCourses';
import type { EnrollmentStatus } from '../../types/enrollment';

type CourseCardProps = {
  course: Course;
  onViewDetails: (course: Course) => void;
  enrollmentStatus?: EnrollmentStatus;
};

export default function CourseCard({ course, onViewDetails, enrollmentStatus }: CourseCardProps) {
  return (
    <article className="course-card">
      <div className="course-card-icon">📚</div>

      <span className="course-category">{course.category}</span>

      <h2>{course.title}</h2>

      <p className="course-trainer">Trainer: {course.trainer}</p>

      <span className="course-status">Status: {course.status}</span>

      <p>{course.summary}</p>

      {enrollmentStatus === 'ENROLLED' && <span className="course-status">Enrolled</span>}
      {enrollmentStatus === 'CONFIRMED' && <span className="course-status">Enrolled</span>}
      {enrollmentStatus === 'PENDING' && <span className="course-status">Enrolment pending</span>}
      {enrollmentStatus === 'REJECTED' && <span className="course-status">Enrolment rejected</span>}
      {enrollmentStatus === 'COMPLETED' && <span className="course-status">Completed</span>}
      {enrollmentStatus === 'UNENROLLED' && <span className="course-status">Not enrolled</span>}
      <button type="button" className="course-button" onClick={() => onViewDetails(course)}>
        View Details
      </button>
    </article>
  );
}
