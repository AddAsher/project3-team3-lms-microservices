import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AuthProvider } from '../context/AuthContext';
import { clearSession, signInAs } from '../test-utils/session';
import type { Role } from '../types/auth';
import { AppRoutes } from './AppRoutes';

// Opens a URL in the real app, logged in as `role`.
const renderAt = (path: string, role: Role) => {
  signInAs(role);
  render(
    <AuthProvider>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </AuthProvider>,
  );
};

describe('M3 content routes', () => {
  afterEach(clearSession);

  test('a LEARNER can open a course to learn', async () => {
    renderAt('/courses/1/learn', 'LEARNER');
    expect(await screen.findByRole('heading', { name: 'Java Basics' })).toBeInTheDocument();
    expect(screen.getByText('25% complete · 1 h left')).toBeInTheDocument();
  });

  test('a TRAINER can open the content editor', async () => {
    renderAt('/trainer/courses/1/content', 'TRAINER');
    expect(await screen.findByRole('heading', { name: 'Edit course content' })).toBeInTheDocument();
  });

  test('a LEARNER cannot open the content editor', async () => {
    renderAt('/trainer/courses/1/content', 'LEARNER');
    expect(await screen.findByRole('heading', { name: 'Access denied' })).toBeInTheDocument();
  });

  test('a TRAINER cannot open the learner view', async () => {
    renderAt('/courses/1/learn', 'TRAINER');
    expect(await screen.findByRole('heading', { name: 'Access denied' })).toBeInTheDocument();
  });
});
