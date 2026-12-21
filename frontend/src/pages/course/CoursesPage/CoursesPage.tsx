import { useNavigate } from 'react-router-dom';
import CourseCataloguePage from '../CourseCataloguePage/CourseCataloguePage';
import { LiveCatalogue } from '../LiveCoursePages';
import { MOCK_COURSE } from '../../../services/env';
import { useAuth } from '../../../context/AuthContext';

export default function CoursesPage() {
  const navigate = useNavigate();
  const { user, hasRole } = useAuth();

  if (!MOCK_COURSE) return <LiveCatalogue />;

  return (
    <CourseCataloguePage
      onViewDetails={(course) => navigate(`/courses/${course.id}`)}
      learnerId={hasRole('LEARNER') ? user?.id : undefined}
    />
  );
}
