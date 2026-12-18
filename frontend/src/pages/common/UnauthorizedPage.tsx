import { Link } from 'react-router-dom';
import { Alert } from '../../components/atoms';
import { useAuth } from '../../context/AuthContext';

export default function UnauthorizedPage() {
  const { user } = useAuth();

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold text-gray-900">Access denied</h1>
      <Alert variant="error">
        Your role{user ? ` (${user.roles.join(', ')})` : ''} doesn't have access to that page.
      </Alert>
      <Link to="/" className="font-medium text-primary-600 hover:text-primary-700 hover:underline">
        Go to home
      </Link>
    </div>
  );
}
