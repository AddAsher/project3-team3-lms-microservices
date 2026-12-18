import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AuthProvider } from '../../context/AuthContext';
import { clearSession, signInAs } from '../../test-utils/session';
import UnauthorizedPage from './UnauthorizedPage';

const renderPage = () =>
  render(
    <AuthProvider>
      <MemoryRouter>
        <UnauthorizedPage />
      </MemoryRouter>
    </AuthProvider>,
  );

describe('UnauthorizedPage', () => {
  afterEach(clearSession);

  test('explains which role was denied and links home', async () => {
    signInAs('LEARNER');
    renderPage();
    expect(screen.getByRole('heading', { name: 'Access denied' })).toBeInTheDocument();
    expect(await screen.findByText(/Your role \(LEARNER\)/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to home' })).toHaveAttribute('href', '/');
  });

  test('still renders without a user', () => {
    renderPage();
    expect(screen.getByRole('alert')).toHaveTextContent("Your role doesn't have access");
  });
});
