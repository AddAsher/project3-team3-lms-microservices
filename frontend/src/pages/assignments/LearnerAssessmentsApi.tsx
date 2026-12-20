import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { AssessmentSummary, AttemptResult } from '../../services/assignmentService';
import { assignmentService } from '../../services/assignmentService';
import { getPublishedCourseByTitle } from '../../services/courseIdResolver';
import { enrollmentService } from '../../services/enrollmentService';

type LearnerAssessmentItem = {
  courseId: string;
  courseRouteId?: number;
  courseTitle: string;
  assessment: AssessmentSummary;
  attempts: AttemptResult[];
};

export default function LearnerAssessmentsApi({ learnerId }: { learnerId: string }) {
  const [items, setItems] = useState<LearnerAssessmentItem[]>([]);
  const [hasConfirmedEnrollment, setHasConfirmedEnrollment] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;

    async function loadAssessments() {
      try {
        const enrollments = await enrollmentService.listMyEnrollments(learnerId);
        const confirmed = enrollments.filter((enrollment) => enrollment.status === 'CONFIRMED');
        if (active) setHasConfirmedEnrollment(confirmed.length > 0);

        const courseItems = await Promise.all(
          confirmed.map(async (enrollment) => {
            const courseId = String(enrollment.courseId);
            let courseTitle = `Course ${courseId}`;
            let courseRouteId: number | undefined;
            try {
              const course = await enrollmentService.getCourseSummary(courseId);
              courseTitle = course.title;
              courseRouteId = getPublishedCourseByTitle(course.title)?.id;
            } catch {
              // Keep the course ID as a useful fallback while listing its available assessments.
            }

            const assessments = await assignmentService.listAssessments(courseId);
            return Promise.all(
              assessments.map(async (assessment) => ({
                courseId,
                courseRouteId,
                courseTitle,
                assessment,
                attempts: await assignmentService.listMyAttempts(assessment.id, learnerId),
              })),
            );
          }),
        );

        if (active) setItems(courseItems.flat());
      } catch {
        if (active) setError('Assessments could not be loaded. Please try again.');
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadAssessments();
    return () => {
      active = false;
    };
  }, [learnerId]);

  return (
    <div className="assignments-page">
      <h1>Assessments</h1>
      <p>Published assessments for courses with confirmed enrolment.</p>
      {loading && <p role="status">Loading assessments…</p>}
      {error && <p role="alert">{error}</p>}
      {!loading && !error && !hasConfirmedEnrollment && (
        <div>
          <p>Assessments are available after your course enrolment is confirmed.</p>
          <Link to="/courses">Browse courses</Link>
        </div>
      )}
      {!loading && !error && hasConfirmedEnrollment && items.length === 0 && (
        <p>No published assessments are currently available in your confirmed courses.</p>
      )}
      {!loading && !error && items.length > 0 && (
        <ul className="assessment-list">
          {items.map(({ courseId, courseRouteId, courseTitle, assessment, attempts }) => (
            <li key={`${courseId}-${assessment.id}`}>
              <p>{courseTitle}</p>
              <h2>{assessment.title}</h2>
              <p>
                {attempts.length === 0
                  ? 'Not attempted yet'
                  : `${attempts.length} attempt${attempts.length === 1 ? '' : 's'} recorded`}
              </p>
              {courseRouteId !== undefined ? (
                <Link to={`/courses/${courseRouteId}/learn`} state={{ courseTitle }}>
                  Open course assessments
                </Link>
              ) : (
                <p>Open this course from My enrollments to access its assessments.</p>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
