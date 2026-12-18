import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Card } from '../../components/atoms';
import { useAuth } from '../../context/AuthContext';
import {
  getLearnerCourses,
  getTrainerCourses,
  type LearnerCourse,
  type TrainerCourse,
} from '../../services/contentService';

const linkClass = 'inline-block font-medium text-blue-600 hover:underline';

/** "Start learning" at 0%, "Review course" at 100%, otherwise "Continue learning". */
const learnLabel = (percent: number) => {
  if (percent === 0) return 'Start learning';
  if (percent >= 100) return 'Review course';
  return 'Continue learning';
};

// One enrolled course: title, progress bar and a link to the course page.
const LearnerCourseCard = ({ course }: { course: LearnerCourse }) => {
  const label = learnLabel(course.completionPercent);
  return (
    <li>
      <Card className="space-y-3">
        <h2 className="text-lg font-semibold text-gray-900">{course.title}</h2>
        <div
          role="progressbar"
          aria-label={`${course.title} progress`}
          aria-valuenow={course.completionPercent}
          aria-valuemin={0}
          aria-valuemax={100}
          className="h-2 w-full overflow-hidden rounded-full bg-gray-200"
        >
          <div
            className="h-full rounded-full bg-blue-600"
            style={{ width: `${course.completionPercent}%` }}
          />
        </div>
        <p className="text-sm text-gray-600">{course.completionPercent}% complete</p>
        <Link
          className={linkClass}
          to={`/courses/${course.courseId}/learn`}
          aria-label={`${label}: ${course.title}`}
        >
          {label}
        </Link>
      </Card>
    </li>
  );
};

// One course the trainer can edit.
const TrainerCourseCard = ({ course }: { course: TrainerCourse }) => (
  <li>
    <Card className="space-y-3">
      <h2 className="text-lg font-semibold text-gray-900">{course.title}</h2>
      <Link
        className={linkClass}
        to={`/trainer/courses/${course.courseId}/content`}
        aria-label={`Edit content: ${course.title}`}
      >
        Edit content
      </Link>
    </Card>
  </li>
);

/*
 * The "Learn" link in the Navbar (/learn).
 *   Learners: their enrolled courses with progress, each linking to /courses/:id/learn.
 *   Trainers: the courses they can edit, each linking to /trainer/courses/:id/content.
 */
export default function LearnPage() {
  const { user, hasRole } = useAuth();
  const isTrainer = hasRole('TRAINER');
  const learnerId = user?.id ?? '';

  const [learnerCourses, setLearnerCourses] = useState<LearnerCourse[]>([]);
  const [trainerCourses, setTrainerCourses] = useState<TrainerCourse[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    const load = isTrainer
      ? getTrainerCourses().then(setTrainerCourses)
      : getLearnerCourses(learnerId).then(setLearnerCourses);
    load.catch(() => setError(true)).finally(() => setLoading(false));
  }, [isTrainer, learnerId]);

  const courseCount = isTrainer ? trainerCourses.length : learnerCourses.length;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-gray-900">Learn</h1>
        <p className="text-gray-600">
          {isTrainer ? 'Courses whose content you can edit' : 'Your enrolled courses'}
        </p>
      </div>

      {loading ? <p className="text-gray-600">Loading…</p> : null}

      {error ? <Alert variant="error">Could not load your courses. Please try again.</Alert> : null}

      {!loading && !error && courseCount === 0 ? (
        <Card className="space-y-2">
          <p className="text-gray-700">
            {isTrainer ? 'You have no courses yet.' : 'You are not enrolled in any courses yet.'}
          </p>
          <Link className={linkClass} to={isTrainer ? '/trainer/courses' : '/courses'}>
            {isTrainer ? 'Manage your courses' : 'Browse the catalog'}
          </Link>
        </Card>
      ) : null}

      {!loading && !error && courseCount > 0 ? (
        <ul className="grid gap-4 md:grid-cols-2">
          {isTrainer
            ? trainerCourses.map((course) => (
                <TrainerCourseCard key={course.courseId} course={course} />
              ))
            : learnerCourses.map((course) => (
                <LearnerCourseCard key={course.courseId} course={course} />
              ))}
        </ul>
      ) : null}
    </div>
  );
}
