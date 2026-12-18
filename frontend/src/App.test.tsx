import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import App from './App';
import { AuthProvider } from './context/AuthContext';
import { clearSession, signInAs } from './test-utils/session';

const renderApp = (path = '/') =>
  render(
    <AuthProvider>
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </AuthProvider>,
  );

describe('App', () => {
  afterEach(clearSession);

  test('shows the login page when signed out', async () => {
    renderApp();
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
  });

  test('shows the app shell and the dashboard when signed in', async () => {
    signInAs('LEARNER');
    renderApp();
    expect(
      await screen.findByRole('heading', { level: 1, name: /Welcome.*Elena/ }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'LMS' })).toBeInTheDocument();
  });
});
