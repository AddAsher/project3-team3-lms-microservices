// Live courses (UUID ids) with mock enrolments (VITE_MOCK_ENROLMENT=true): the mock enrolments point at
// the demo catalogue's number ids, so the M4 pages must read that catalogue, not course-service.
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { apiClient } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { makeUser } from '../../test-utils/session';
import AssignmentsPage from '../assignments/AssignmentsPage';
import EnrollmentsPage from '../enrollments/EnrollmentsPage';
import { LiveCourseDetail } from './LiveCoursePages';

jest.mock('../../services/env', () => ({
  API_BASE_URL: 'http://localhost:8080',
  MOCK_COURSE: false,
  MOCK_CONTENT: true,
  MOCK_ENROLMENT: true,
  MOCK_LATENCY_MS: 0,
}));
jest.mock('../../context/AuthContext', () => ({ useAuth: jest.fn() }));

const course = {
  id: '00000000-0000-4000-8100-000000000001',
  title: 'Java Fundamentals',
  description: 'Build an inventory tracker.',
  level: 'BEGINNER',
  status: 'PUBLISHED',
};

beforeEach(() => {
  localStorage.clear();
  jest.mocked(useAuth).mockReturnValue({
    user: makeUser({ id: '00000000-0000-4000-8000-000000000008', roles: ['LEARNER'] }),
    isAuthenticated: true,
    login: jest.fn(),
    logout: jest.fn(),
    hasRole: (...roles) => roles.includes('LEARNER'),
    updateUser: jest.fn(),
    isInitializing: false,
    sessionExpired: false,
  });
});
afterEach(() => {
  localStorage.clear();
  jest.restoreAllMocks();
});

test('the enrolments and assessments pages use the demo catalogue without calling the backend', async () => {
  const get = jest.spyOn(apiClient, 'get').mockRejectedValue(new Error('offline'));
  const enrolments = render(
    <MemoryRouter>
      <EnrollmentsPage />
    </MemoryRouter>,
  );
  expect(await screen.findByRole('link', { name: 'Access Java Fundamentals' })).toHaveAttribute(
    'href',
    '/courses/1/learn',
  );
  enrolments.unmount();

  render(<AssignmentsPage />);
  expect(await screen.findByRole('tab', { name: 'Java Fundamentals' })).toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(get).not.toHaveBeenCalled();
});

test('a live course does not offer a mock enrolment', async () => {
  jest.spyOn(apiClient, 'get').mockResolvedValue({ data: course });
  render(
    <MemoryRouter>
      <LiveCourseDetail id={course.id} />
    </MemoryRouter>,
  );
  expect(await screen.findByRole('heading', { name: course.title })).toBeInTheDocument();
  expect(screen.queryByText('Course enrollment')).not.toBeInTheDocument();
});
