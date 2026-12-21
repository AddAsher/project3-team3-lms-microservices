import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { toApiError } from '../../api/errors';
import { enrollmentService } from '../../services/enrollmentService';
import type { Enrollment } from '../../types/enrollment';
import { MOCK_ENROLMENT } from '../../services/env';
import './CourseEnrollmentAction.css';

type CourseEnrollmentActionProps = {
  courseId: number | string;
  courseTitle: string;
  learnerId?: string;
  onEnrollmentChange?: () => void;
};

export default function CourseEnrollmentAction({
  courseId,
  courseTitle,
  learnerId,
  onEnrollmentChange,
}: CourseEnrollmentActionProps) {
  const onEnrollmentChangeRef = useRef(onEnrollmentChange);
  const [enrollment, setEnrollment] = useState<Enrollment>();
  const status = enrollment?.status;
  const [statusLoaded, setStatusLoaded] = useState(false);
  const [statusLoading, setStatusLoading] = useState(true);
  const [confirming, setConfirming] = useState(false);
  const [enrolling, setEnrolling] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    onEnrollmentChangeRef.current = onEnrollmentChange;
  }, [onEnrollmentChange]);

  useEffect(() => {
    let active = true;
    if (!learnerId) {
      return () => {
        active = false;
      };
    }

    enrollmentService
      .getCurrentEnrollment(courseId, learnerId, courseTitle)
      .then(
        (current) => {
          if (active) {
            setEnrollment(current);
            setStatusLoaded(true);
            setError('');
            if (!MOCK_ENROLMENT && current?.status === 'PENDING') {
              void enrollmentService.pollPendingEnrollment(current, (updated) => {
                if (!active) return;
                setEnrollment(updated);
                if (updated.status === 'CONFIRMED') setMessage(`You are enrolled in ${courseTitle}.`);
                if (updated.status === 'REJECTED') setError('Your enrollment request was rejected.');
                onEnrollmentChangeRef.current?.();
              });
            }
          }
        },
        (cause) => {
          if (active) {
            const detail = cause instanceof Error ? cause.message : toApiError(cause).message;
            setError(`Enrollment status could not be loaded. ${detail}`);
          }
        },
      )
      .finally(() => {
        if (active) setStatusLoading(false);
      });

    return () => {
      active = false;
    };
  }, [courseId, courseTitle, learnerId]);

  if (!learnerId) return null;
  const loading = statusLoading;

  async function enroll() {
    if (!learnerId) return;
    setEnrolling(true);
    setError('');
    setMessage('');
    try {
      const enrollment = await enrollmentService.enroll(courseId, learnerId, courseTitle);
      setEnrollment(enrollment);
      setConfirming(false);
      setMessage(
        enrollment.status === 'PENDING'
          ? 'Enrollment request submitted. Waiting for confirmation.'
          : `You are enrolled in ${courseTitle}.`,
      );
      onEnrollmentChange?.();
      if (!MOCK_ENROLMENT && enrollment.status === 'PENDING') {
        void enrollmentService.pollPendingEnrollment(enrollment, (updated) => {
          setEnrollment(updated);
          if (updated.status === 'CONFIRMED') setMessage(`You are enrolled in ${courseTitle}.`);
          if (updated.status === 'REJECTED') setError('Your enrollment request was rejected.');
          onEnrollmentChange?.();
        });
      }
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

  async function unenroll(enrollmentId: number | string, currentLearnerId: string) {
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
      {!loading && statusLoaded && enrollment && ['ENROLLED', 'CONFIRMED'].includes(status ?? '') && (
        <div className="details-enrollment">
          <p>You are enrolled in this course.</p>
          <div className="details-enrollment-actions">
            <Link
              className="course-enrollment-button"
              to={`/courses/${enrollment.courseId}/learn`}
            >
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
      {!loading && statusLoaded && status === 'PENDING' && (
        <p>Enrollment is awaiting confirmation.</p>
      )}
      {!loading && statusLoaded && status === 'REJECTED' && (
        <p>Your enrollment request was rejected. You may request enrollment again.</p>
      )}
      {!loading && statusLoaded && status === 'COMPLETED' && <p>You have completed this course.</p>}
      {!loading && statusLoaded && (!status || ['UNENROLLED', 'REJECTED'].includes(status)) && !confirming && (
        <>
          <p>
            {status === 'UNENROLLED' || status === 'REJECTED'
              ? 'You may enroll in this course again.'
              : 'Enroll to add this course to your learning.'}
          </p>
          <button
            type="button"
            className="course-enrollment-button"
            onClick={() => setConfirming(true)}
          >
            {status === 'UNENROLLED' || status === 'REJECTED' ? 'Enroll again' : 'Enroll in course'}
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
