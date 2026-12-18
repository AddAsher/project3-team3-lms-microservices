import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import CoursesPage from './CoursesPage';
import { AuthProvider } from '../../../context/AuthContext';
import { clearSession } from '../../../test-utils/session';

afterEach(clearSession);

test('renders published courses in the catalogue', async () => {
  render(
    <AuthProvider>
      <MemoryRouter>
        <CoursesPage />
      </MemoryRouter>
    </AuthProvider>,
  );
  expect(
    await screen.findByRole('heading', { level: 1, name: 'Explore Courses' }),
  ).toBeInTheDocument();
  expect(await screen.findByText('Java Fundamentals')).toBeInTheDocument();
  expect(await screen.findByText('React Development')).toBeInTheDocument();
  expect(screen.queryByText('Advanced Spring Boot')).not.toBeInTheDocument();
});
