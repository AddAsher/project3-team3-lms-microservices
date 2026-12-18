import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { enrollmentService } from '../../services/enrollmentService';
import type { Enrollment } from '../../types/enrollment';
import './CourseEnrollmentAction.css';

type CourseEnrollmentActionProps = {
  courseId: number;
  courseTitle: string;
  learnerId?: number;
  onEnrollmentChange?: () => void;
};

export default function CourseEnrollmentAction({
  courseId,
  courseTitle,
  learnerId,
  onEnrollmentChange,
}: CourseEnrollmentActionProps) {
  const [enrollment, setEnrollment] = useState<Enrollment>();
  const status = enrollment?.status;
  const [statusLoaded, setStatusLoaded] = useState(false);
  const [statusLoading, setStatusLoading] = useState(true);
  const [confirming, setConfirming] = useState(false);
  const [enrolling, setEnrolling] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    let active = true;
    if (!learnerId) {
      return () => {
        active = false;
      };
    }

    enrollmentService
      .listMyEnrollments(learnerId)
      .then(
        (enrollments) => {
          if (active) {
            setEnrollment(enrollments.find((row) => row.courseId === courseId));
            setStatusLoaded(true);
            setError('');
          }
        },
        () => {
          if (active)
            setError('Enrollment status could not be loaded. Please reload and try again.');
        },
      )
      .finally(() => {
        if (active) setStatusLoading(false);
      });

    return () => {
      active = false;
    };
  }, [courseId, learnerId]);

  if (!learnerId) return null;
  const loading = statusLoading;

  async function enroll() {
    if (!learnerId) return;
    setEnrolling(true);
    setError('');
    setMessage('');
    try {
      const enrollment = await enrollmentService.enroll(courseId, learnerId);
      setEnrollment(enrollment);
      setConfirming(false);
      setMessage(`You are enrolled in ${courseTitle}.`);
      onEnrollmentChange?.();
    } catch (enrollmentError) {
      setError(
        enrollmentError instanceof Error
          ? enrollmentError.message
          : 'Enrollment failed. Please try again.',
      );
    } finally {
      setEnrolling(false);
    }
  }

  async function unenroll(enrollmentId: number, currentLearnerId: number) {
    setEnrolling(true);
    setError('');
    setMessage('');
    try {
      setEnrollment(await enrollmentService.unenroll(enrollmentId, currentLearnerId));
      onEnrollmentChange?.();
    } catch {
      setError('Unenrollment failed. Please try again.');
    } finally {
      setEnrolling(false);
    }
  }

  return (
    <section className="course-enrollment-action" aria-labelledby="course-enrollment-title">
      <h2 id="course-enrollment-title">Course enrollment</h2>
      {loading && <p role="status">Loading enrollment status…</p>}
      {error && (
        <p className="course-enrollment-notice course-enrollment-error" role="alert">
          {error}
        </p>
      )}
      {message && (
        <p className="course-enrollment-notice course-enrollment-success" role="status">
          {message}
        </p>
      )}
      {!loading && statusLoaded && enrollment?.status === 'ENROLLED' && (
        <div className="details-enrollment">
          <p>You are enrolled in this course.</p>
          <div className="details-enrollment-actions">
            <Link className="course-enrollment-button" to={`/courses/${courseId}/learn`}>
              Access course
            </Link>
            <button
              type="button"
              className="course-enrollment-button course-enrollment-secondary"
              disabled={enrolling}
              onClick={() => void unenroll(enrollment.id, learnerId)}
            >
              Unenroll
            </button>
          </div>
        </div>
      )}
      {!loading && statusLoaded && status === 'COMPLETED' && <p>You have completed this course.</p>}
      {!loading && statusLoaded && (!status || status === 'UNENROLLED') && !confirming && (
        <>
          <p>
            {status === 'UNENROLLED'
              ? 'You may enroll in this course again.'
              : 'Enroll to add this course to your learning.'}
          </p>
          <button
            type="button"
            className="course-enrollment-button"
            onClick={() => setConfirming(true)}
          >
            {status === 'UNENROLLED' ? 'Enroll again' : 'Enroll in course'}
          </button>
        </>
      )}
      {statusLoaded && confirming && (
        <div className="course-enrollment-confirmation">
          <p>Enroll in {courseTitle}?</p>
          <div>
            <button
              type="button"
              className="course-enrollment-button course-enrollment-secondary"
              disabled={enrolling}
              onClick={() => setConfirming(false)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="course-enrollment-button"
              disabled={enrolling}
              onClick={() => void enroll()}
            >
              {enrolling ? 'Enrolling…' : 'Confirm enrollment'}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
