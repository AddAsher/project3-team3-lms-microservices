import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { Alert, Card } from '../../components/atoms';
import type { CourseModule, Lesson, LessonProgress } from '../../types/content';
import {
  getCourseContent,
  getLearnerProgress,
  isEnrolled,
  markLessonComplete,
  markLessonStarted,
} from '../../services/contentService';
import { calculateCompletion } from '../../utils/calculateCompletion';
import { calculateMinutesLeft, formatMinutes } from '../../utils/calculateMinutesLeft';
import { findResumeLesson } from '../../utils/findResumeLesson';
import { CourseOutline } from '../../components/organisms/CourseOutline/CourseOutline';
import { LessonViewer } from '../../components/organisms/LessonViewer/LessonViewer';
import { EnrolmentRequired } from '../../components/molecules/EnrolmentRequired/EnrolmentRequired';
import { MOCK_CONTENT, MOCK_ENROLMENT } from '../../services/env';
import { CourseAssessments } from './CourseAssessments';
import '../course/courseLayout.css';

// The learner's course screen (/courses/:courseId/learn): the outline on one side, the chosen lesson on the other.
export const LearnerCoursePage = () => {
  const assessmentCourseId = useParams().courseId ?? '';
  const courseTitle = (useLocation().state as { courseTitle?: string } | null)?.courseTitle;
  const courseId = Number(assessmentCourseId);
  return (
    <CourseLearning
      key={assessmentCourseId}
      courseId={courseId}
      assessmentCourseId={assessmentCourseId}
      courseTitle={courseTitle}
    />
  );
};

function CourseLearning({
  courseId,
  assessmentCourseId,
  courseTitle,
}: {
  courseId: number;
  assessmentCourseId: string;
  courseTitle?: string;
}) {
  const { user } = useAuth();
  const learnerId = user?.id ?? ''; // the logged-in learner (ProtectedRoute makes sure there is one)

  const [modules, setModules] = useState<CourseModule[]>([]);
  const [progress, setProgress] = useState<LessonProgress[]>([]);
  const [selectedLessonId, setSelectedLessonId] = useState<number | null>(null);
  const [enrolled, setEnrolled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [progressError, setProgressError] = useState(false);
  const [savingProgress, setSavingProgress] = useState(false);
  // The "lesson started" save still on its way, if any. Completing waits for it, so the two saves
  // can't arrive out of order and turn a completed lesson back into "in progress".
  const pendingStart = useRef<Promise<unknown> | null>(null);

  async function completeLesson(lesson: Lesson) {
    setSavingProgress(true);
    setProgressError(false);
    try {
      await pendingStart.current;
      const updated = await markLessonComplete(learnerId, lesson.id);
      setProgress((rows) => [...rows.filter((row) => row.lessonId !== lesson.id), updated]);
    } catch {
      setProgressError(true);
    } finally {
      setSavingProgress(false);
    }
  }

  // Load the enrolment, the course content and the learner's progress when the page opens.
  useEffect(() => {
    let active = true;
    async function loadCourse(): Promise<[boolean, CourseModule[], LessonProgress[]]> {
      if (!(await isEnrolled(learnerId, courseId))) {
        return [false, [], []];
      }
      const [loadedModules, loadedProgress] = await Promise.all([
        getCourseContent(courseId),
        getLearnerProgress(learnerId, courseId),
      ]);
      return [true, loadedModules, loadedProgress];
    }
    void loadCourse()
      .then(([loadedEnrolled, loadedModules, loadedProgress]) => {
        if (!active) return;
        setEnrolled(loadedEnrolled);
        setModules(loadedModules);
        setProgress(loadedProgress);
        // Resume where the learner left off. Chosen once, on load, so finishing a lesson
        // doesn't jump straight to the next one.
        setSelectedLessonId(findResumeLesson(loadedModules, loadedProgress)?.id ?? null);
      })
      .catch(() => {
        if (active) setError(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [courseId, learnerId]);

  // The open lesson: where the learner left off when the page loaded, then whatever they click.
  const selectedLesson = modules
    .flatMap((module) => module.lessons)
    .find((lesson) => lesson.id === selectedLessonId);
  const openLessonId = selectedLesson?.id;
  const openLessonStatus = progress.find((row) => row.lessonId === openLessonId)?.status;

  // Opening a lesson the learner hasn't started saves it as IN_PROGRESS, so next time the course
  // resumes there. Not critical: if it fails, the learner can still read the lesson.
  useEffect(() => {
    if (openLessonId === undefined) return;
    if (openLessonStatus !== undefined && openLessonStatus !== 'NOT_STARTED') return;
    let active = true;
    pendingStart.current = markLessonStarted(learnerId, openLessonId)
      .then((started) => {
        if (!active) return;
        setProgress((rows) => [
          ...rows.filter((row) => row.lessonId !== started.lessonId),
          started,
        ]);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [learnerId, openLessonId, openLessonStatus]);

  if (loading) {
    return <p className="text-gray-600">Loading…</p>;
  }

  if (error) {
    return (
      <>
        <Alert variant="error">Could not load this course. Please try again.</Alert>
        {!MOCK_ENROLMENT && (
          <CourseAssessments
            courseId={assessmentCourseId}
            learnerId={learnerId}
            courseTitle={courseTitle}
          />
        )}
      </>
    );
  }

  if (!enrolled) {
    return (
      <>
        <EnrolmentRequired />
        {!MOCK_CONTENT && <Link to={`/courses/${courseId}`}>Back to course details</Link>}
      </>
    );
  }

  const completedLessonIds = progress
    .filter((row) => row.status === 'COMPLETED')
    .map((row) => row.lessonId);

  const minutesLeft = calculateMinutesLeft(modules, progress);

  return (
    <div className="course-layout course-flow">
      <div className="course-learning-header">
        {!MOCK_CONTENT && (
          <Link className="lms-btn lms-btn-secondary" to={`/courses/${courseId}`}>
            Back to course details
          </Link>
        )}
        <p className="text-sm font-medium text-gray-700">
          {calculateCompletion(modules, progress)}% complete
          {minutesLeft > 0 ? ` · ${formatMinutes(minutesLeft)} left` : ''}
        </p>
      </div>
      <div className="course-learning-grid">
        <Card title="Course outline" className="course-learning-outline">
          <CourseOutline
            modules={modules}
            onSelectLesson={setSelectedLessonId}
            completedLessonIds={completedLessonIds}
          />
        </Card>
        {selectedLesson && (
          <Card className="course-learning-lesson">
            <LessonViewer
              lesson={selectedLesson}
              completed={completedLessonIds.includes(selectedLesson.id)}
              completionPending={savingProgress}
              onComplete={completeLesson}
            />
            {progressError && <p role="alert">Could not save your progress. Please try again.</p>}
          </Card>
        )}
      </div>
      {!MOCK_ENROLMENT && (
        <CourseAssessments
          key={assessmentCourseId}
          courseId={assessmentCourseId}
          learnerId={learnerId}
          courseTitle={courseTitle}
        />
      )}
    </div>
  );
}
