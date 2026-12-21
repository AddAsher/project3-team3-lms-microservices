import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../../context/AuthContext';
import { isApiError } from '../../../api/errors';
import { getCourseContent } from '../../../services/contentService';
import type { CourseModule } from '../../../types/content';

type CourseCurriculumProps = {
  /** M2's course id: a UUID string in P3 (M2's own mock ids are still numbers). */
  courseId: number | string;
  courseTitle: string;
};

type LoadState = 'loading' | 'loaded' | 'not-enrolled' | 'error';

const byPosition = <T extends { position: number }>(items: readonly T[]): T[] =>
  [...items].sort((a, b) => a.position - b.position);

/*
 * M3's part of M2's course details page (replaces M2's CourseCurriculumPlaceholder): the course's
 * modules and lessons, and a "Start learning" link for learners. The backend only shows a learner
 * the outline of a course they're enrolled in (403), so they get a hint to enrol instead.
 */
export const CourseCurriculum = ({ courseId, courseTitle }: CourseCurriculumProps) => {
  const { hasRole } = useAuth();
  const [modules, setModules] = useState<CourseModule[]>([]);
  const [state, setState] = useState<LoadState>('loading');

  useEffect(() => {
    getCourseContent(String(courseId)).then(
      (loaded) => {
        setModules(loaded);
        setState('loaded');
      },
      (error: unknown) =>
        setState(isApiError(error) && error.status === 403 ? 'not-enrolled' : 'error'),
    );
  }, [courseId]);

  return (
    <div className="course-curriculum" data-course-id={courseId}>
      {state === 'loading' ? <p>Loading the curriculum…</p> : null}
      {state === 'not-enrolled' ? <p>Enrol in this course to see its lessons.</p> : null}
      {state === 'error' ? <p role="alert">Could not load the curriculum.</p> : null}

      {state === 'loaded' && modules.length === 0 ? <p>{courseTitle} has no modules yet.</p> : null}

      {state === 'loaded' && modules.length > 0 ? (
        <ol className="course-curriculum-modules" aria-label={`${courseTitle} modules`}>
          {byPosition(modules).map((module) => (
            <li key={module.id}>
              <div className="course-curriculum-module-header">
                <strong>{module.title}</strong>
                <span>
                  ({module.lessons.length} {module.lessons.length === 1 ? 'lesson' : 'lessons'})
                </span>
              </div>
              <ul className="course-curriculum-lessons">
                {byPosition(module.lessons).map((lesson) => (
                  <li key={lesson.id}>
                    <span>{lesson.title}</span>
                    <span className="text-sm text-gray-500">
                      {lesson.lessonType}
                      {lesson.durationMinutes ? ` · ${lesson.durationMinutes} min` : ''}
                    </span>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      ) : null}

      {/* Learners who aren't enrolled get the enrol hint above instead of the link. */}
      {hasRole('LEARNER') && state === 'loaded' && modules.length > 0 ? (
        <Link
          className="lms-btn lms-btn-primary"
          to={`/courses/${courseId}/learn`}
          aria-label={`Start learning: ${courseTitle}`}
        >
          Start learning
        </Link>
      ) : null}
    </div>
  );
};
