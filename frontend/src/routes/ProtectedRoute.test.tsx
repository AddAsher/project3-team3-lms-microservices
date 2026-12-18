import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from '../context/AuthContext';
import type { LoginLocationState } from '../pages/identity/authMessages';
import { endSession } from '../api/client';
import type { SessionEndReason } from '../api/client';
import { clearSession, signInAs } from '../test-utils/session';
import type { Role } from '../types/auth';
import { ProtectedRoute } from './ProtectedRoute';

function LoginProbe() {
  const state = useLocation().state as LoginLocationState | null;
  const roles = state?.roles?.length ? `, roles ${state.roles.join('/')}` : '';
  return (
    <h1>
      Login page (from {state?.from?.pathname ?? 'nowhere'}
      {roles})
    </h1>
  );
}

function LogoutButton() {
  const { logout } = useAuth();
  return (
    <button type="button" onClick={logout}>
      Log out
    </button>
  );
}

function renderAt(roles?: Role[]) {
  render(
    <AuthProvider>
      <MemoryRouter initialEntries={['/secret']}>
        <Routes>
          <Route
            path="/secret"
            element={
              <ProtectedRoute roles={roles}>
                <h1>Secret page</h1>
                <LogoutButton />
              </ProtectedRoute>
            }
          />
          <Route path="/login" element={<LoginProbe />} />
          <Route path="/unauthorized" element={<h1>Unauthorized page</h1>} />
        </Routes>
      </MemoryRouter>
    </AuthProvider>,
  );
}

describe('ProtectedRoute', () => {
  afterEach(clearSession);

  test('redirects to /login, remembering the requested page, when not authenticated', () => {
    renderAt();
    expect(screen.getByRole('heading', { name: 'Login page (from /secret)' })).toBeInTheDocument();
  });

  test('shows a spinner while the session is being restored', async () => {
    signInAs('LEARNER');
    renderAt();
    expect(screen.getByRole('status')).toHaveTextContent('Restoring your session…');
    expect(await screen.findByRole('heading', { name: 'Secret page' })).toBeInTheDocument();
  });

  test('renders children for any logged-in user when no roles are given', async () => {
    signInAs('LEARNER');
    renderAt([]);
    expect(await screen.findByRole('heading', { name: 'Secret page' })).toBeInTheDocument();
  });

  test('renders children when the user has a required role', async () => {
    signInAs('ADMIN');
    renderAt(['ADMIN']);
    expect(await screen.findByRole('heading', { name: 'Secret page' })).toBeInTheDocument();
  });

  test('redirects to /unauthorized when the user lacks the role', async () => {
    signInAs('LEARNER');
    renderAt(['ADMIN']);
    expect(await screen.findByRole('heading', { name: 'Unauthorized page' })).toBeInTheDocument();
  });

  test("remembers the page's roles too, so the login page can check the next user's role", () => {
    renderAt(['TRAINER', 'ADMIN']);
    expect(
      screen.getByRole('heading', { name: 'Login page (from /secret, roles TRAINER/ADMIN)' }),
    ).toBeInTheDocument();
  });

  test('a normal logout on the page does not remember it', async () => {
    signInAs('ADMIN');
    renderAt(['ADMIN']);
    await screen.findByRole('heading', { name: 'Secret page' });
    await userEvent.click(screen.getByRole('button', { name: 'Log out' }));
    expect(
      await screen.findByRole('heading', { name: 'Login page (from nowhere)' }),
    ).toBeInTheDocument();
  });

  test.each<SessionEndReason>(['expired', 'revoked'])(
    'a session that ended on its own (%s) remembers the page',
    async (reason) => {
      signInAs('ADMIN');
      renderAt(['ADMIN']);
      await screen.findByRole('heading', { name: 'Secret page' });
      act(() => endSession(reason));
      expect(
        await screen.findByRole('heading', { name: 'Login page (from /secret, roles ADMIN)' }),
      ).toBeInTheDocument();
    },
  );
});
