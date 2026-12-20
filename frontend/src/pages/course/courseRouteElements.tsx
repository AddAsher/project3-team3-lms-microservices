import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import CourseDetailsPage from './CourseDetailsPage/CourseDetailsPage';
import CreateCoursePage from './CreateCoursePage/CreateCoursePage';
import EditCoursePage from './EditCoursePage/EditCoursePage';
import TrainerCoursesPage from './TrainerCoursesPage/TrainerCoursesPage';
import { getPublishedCourseById } from '../../services/courseCatalogue';
import { MOCK_COURSE, MOCK_ENROLMENT } from '../../services/env';
import {
  LiveCourseDetail,
  LiveCourseEditor,
  LiveCourseForm,
  LiveTrainerCourses,
} from './LiveCoursePages';

export function CreateCourseRoute() {
  const navigate = useNavigate();
  return MOCK_COURSE ? (
    <CreateCoursePage onSaved={() => navigate('/trainer/courses')} />
  ) : (
    <LiveCourseForm />
  );
}

export function CourseDetailsRoute() {
  const navigate = useNavigate();
  const { courseId } = useParams();
  const { user, hasRole } = useAuth();
  const parsedCourseId = Number(courseId);
  const isMockEnrolmentLink = MOCK_ENROLMENT && Number.isSafeInteger(parsedCourseId);
  if (!MOCK_COURSE && !isMockEnrolmentLink && courseId) {
    return <LiveCourseDetail key={courseId} id={courseId} />;
  }
  if (!Number.isSafeInteger(parsedCourseId) || parsedCourseId <= 0) {
    return <Navigate to="/courses" replace />;
  }
  const course = getPublishedCourseById(parsedCourseId);
  if (!course) return <Navigate to="/courses" replace />;

  return (
    <CourseDetailsPage
      course={course}
      onBack={() => navigate('/courses')}
      learnerId={hasRole('LEARNER') ? user?.id : undefined}
    />
  );
}

export function TrainerCoursesRoute() {
  const navigate = useNavigate();
  if (!MOCK_COURSE) return <LiveTrainerCourses />;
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
  if (!MOCK_COURSE && courseId) return <LiveCourseEditor key={courseId} id={courseId} />;

  const parsedCourseId = Number(courseId);
  if (!Number.isInteger(parsedCourseId) || parsedCourseId <= 0) {
    return <Navigate to="/trainer/courses" replace />;
  }
  return (
    <EditCoursePage
      key={parsedCourseId}
      courseId={parsedCourseId}
      onBack={() => navigate('/trainer/courses')}
    />
  );
}
