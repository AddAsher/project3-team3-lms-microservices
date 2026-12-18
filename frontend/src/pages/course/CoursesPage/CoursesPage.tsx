import { useNavigate } from 'react-router-dom';
import CourseCataloguePage from '../CourseCataloguePage/CourseCataloguePage';
import { useAuth } from '../../../context/AuthContext';

export default function CoursesPage() {
  const navigate = useNavigate();
  const { user, hasRole } = useAuth();

  return (
    <CourseCataloguePage
      onViewDetails={(course) => navigate(`/courses/${course.id}`)}
      learnerId={hasRole('LEARNER') ? user?.id : undefined}
    />
  );
}
