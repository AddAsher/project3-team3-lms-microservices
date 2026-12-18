import { Link } from 'react-router-dom';

export default function NotFoundPage() {
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold text-gray-900">Page not found</h1>
      <p className="text-gray-600">We couldn't find the page you asked for.</p>
      <Link to="/" className="font-medium text-primary-600 hover:text-primary-700 hover:underline">
        Go to home
      </Link>
    </div>
  );
}
