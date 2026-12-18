import { useEffect, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import CourseDetailsPage from './CourseDetailsPage/CourseDetailsPage';
import CreateCoursePage from './CreateCoursePage/CreateCoursePage';
import EditCoursePage from './EditCoursePage/EditCoursePage';
import TrainerCoursesPage from './TrainerCoursesPage/TrainerCoursesPage';
import { getPublishedCourseById } from '../../services/courseCatalogue';
import { liveCourseService } from '../../services/liveCourseService';
import { USE_MOCK_API } from '../../services/env';
import type { Course } from '../../mocks/mockCourses';
import type { CourseDraft } from '../../services/courseStorage';

export function CreateCourseRoute() {
  const navigate = useNavigate();
  return <CreateCoursePage onSaved={() => navigate('/trainer/courses')} />;
}

export function CourseDetailsRoute() {
  const navigate = useNavigate();
  const { courseId } = useParams();
  const { user, hasRole } = useAuth();
  const parsedCourseId = Number(courseId);
  if (!Number.isSafeInteger(parsedCourseId) || parsedCourseId <= 0) {
    return <Navigate to="/courses" replace />;
  }
  if (!USE_MOCK_API) {
    return (
      <LiveCourseDetails
        key={parsedCourseId}
        id={parsedCourseId}
        onBack={() => navigate('/courses')}
        learnerId={hasRole('LEARNER') ? user?.id : undefined}
      />
    );
  }
  const course = getPublishedCourseById(parsedCourseId);

  if (!course) {
    return <Navigate to="/courses" replace />;
  }

  return (
    <CourseDetailsPage
      course={course}
      onBack={() => navigate('/courses')}
      learnerId={hasRole('LEARNER') ? user?.id : undefined}
    />
  );
}

function LiveCourseDetails({
  id,
  onBack,
  learnerId,
}: {
  id: number;
  onBack: () => void;
  learnerId?: number;
}) {
  const [course, setCourse] = useState<Course>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    void liveCourseService.published(id).then(
      (result) => {
        if (active) setCourse(result);
      },
      () => {
        if (active) setFailed(true);
      },
    );
    return () => {
      active = false;
    };
  }, [id]);

  if (course) return <CourseDetailsPage course={course} onBack={onBack} learnerId={learnerId} />;
  if (failed)
    return (
      <p role="alert">
        Course could not be loaded. <button onClick={onBack}>Back to Courses</button>
      </p>
    );
  return <p role="status">Loading course…</p>;
}

export function TrainerCoursesRoute() {
  const navigate = useNavigate();
  return (
    <TrainerCoursesPage
      onEdit={(courseId) => navigate(`/trainer/courses/${courseId}/edit`)}
      onCreate={() => navigate('/courses/create')}
    />
  );
}

export function EditCourseRoute() {
  const navigate = useNavigate();
  const { courseId } = useParams();
  const parsedCourseId = Number(courseId);

  if (!Number.isInteger(parsedCourseId) || parsedCourseId <= 0) {
    return <Navigate to="/trainer/courses" replace />;
  }

  const onBack = () => navigate('/trainer/courses');
  if (!USE_MOCK_API)
    return <LiveCourseEditor key={parsedCourseId} id={parsedCourseId} onBack={onBack} />;
  return <EditCoursePage key={parsedCourseId} courseId={parsedCourseId} onBack={onBack} />;
}

function LiveCourseEditor({ id, onBack }: { id: number; onBack: () => void }) {
  const [courses, setCourses] = useState<CourseDraft[]>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    void liveCourseService.managed().then(
      (result) => {
        if (active) setCourses(result);
      },
      () => {
        if (active) setFailed(true);
      },
    );
    return () => {
      active = false;
    };
  }, []);

  if (failed)
    return (
      <p role="alert">
        Course could not be loaded. <button onClick={onBack}>Back to Courses</button>
      </p>
    );
  if (!courses) return <p role="status">Loading course…</p>;
  const draft = courses.find((course) => course.id === id && course.status === 'DRAFT');
  return <EditCoursePage courseId={id} onBack={onBack} initialCourse={draft} />;
}
