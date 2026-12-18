import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from '../../context/AuthContext';
import { DEMO_PASSWORD } from '../../mocks/identity';
import { ProtectedRoute } from '../../routes/ProtectedRoute';
import { endSession } from '../../api/client';
import { createApiError } from '../../api/errors';
import { ACCESS_TOKEN_TTL_MS, identityService } from '../../services/identityService';
import { clearSession, signInAs } from '../../test-utils/session';
import LoginPage from './LoginPage';

let mockIsDev = true;
jest.mock('../../services/env', () => ({
  __esModule: true,
  API_BASE_URL: 'http://localhost:8080',
  MOCK_LATENCY_MS: 0,
  MOCK_IDENTITY: true,
  get IS_DEV() {
    return mockIsDev;
  },
}));

function Landing() {
  const { user } = useAuth();
  const location = useLocation();
  return (
    <h1>
      {location.pathname}
      {location.search} as {user?.roles.join(',')}
    </h1>
  );
}

function renderLogin(state?: unknown) {
  render(
    <AuthProvider>
      <MemoryRouter initialEntries={[{ pathname: '/login', state }]}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route
            path="*"
            element={
              <ProtectedRoute>
                <Landing />
              </ProtectedRoute>
            }
          />
        </Routes>
      </MemoryRouter>
    </AuthProvider>,
  );
}

const email = () => screen.getByRole('textbox', { name: 'Email' });
// Required labels end with an aria-hidden '*', so match the start of the label text.
const password = () => screen.getByLabelText(/^Password/);
const submit = () => screen.getByRole('button', { name: 'Sign in' });

async function fillAndSubmit(emailValue: string, passwordValue: string) {
  await userEvent.type(email(), emailValue);
  await userEvent.type(password(), passwordValue);
  await userEvent.click(submit());
}

describe('LoginPage', () => {
  afterEach(() => {
    clearSession();
    jest.restoreAllMocks();
    jest.useRealTimers();
    mockIsDev = true;
  });

  test('shows the form, a password toggle and a link to register', () => {
    renderLogin();
    expect(screen.getByRole('heading', { level: 1, name: 'Sign in' })).toBeInTheDocument();
    expect(email()).toBeRequired();
    expect(password()).toHaveAttribute('type', 'password');
    expect(screen.getByRole('button', { name: 'Show password' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Create an account' })).toHaveAttribute(
      'href',
      '/register',
    );
  });

  test('validates on submit without calling the service', async () => {
    const login = jest.spyOn(identityService, 'login');
    renderLogin();
    await userEvent.click(submit());
    expect(email()).toHaveAccessibleDescription('Email is required');
    expect(password()).toHaveAccessibleDescription('Password is required');
    expect(login).not.toHaveBeenCalled();
  });

  test('validates the email format on blur', async () => {
    renderLogin();
    await userEvent.type(email(), 'learner1');
    await userEvent.tab();
    expect(email()).toHaveAccessibleDescription('Enter a valid email address');
    expect(password()).not.toHaveAttribute('aria-invalid');
  });

  test('logs in and goes to the dashboard by default', async () => {
    renderLogin();
    await fillAndSubmit('learner1@lms.test', DEMO_PASSWORD);
    expect(await screen.findByRole('heading', { name: '/ as LEARNER' })).toBeInTheDocument();
  });

  test('returns to the page the user originally asked for', async () => {
    renderLogin({ from: { pathname: '/profile', search: '?tab=1', hash: '' } });
    await fillAndSubmit('admin1@lms.test', DEMO_PASSWORD);
    expect(
      await screen.findByRole('heading', { name: '/profile?tab=1 as ADMIN' }),
    ).toBeInTheDocument();
  });

  test('returns to a remembered page that has no query string or hash', async () => {
    renderLogin({ from: { pathname: '/profile' } });
    await fillAndSubmit('learner1@lms.test', DEMO_PASSWORD);
    expect(await screen.findByRole('heading', { name: '/profile as LEARNER' })).toBeInTheDocument();
  });

  test('shows a spinner and disables the button while signing in', async () => {
    let finish!: () => void;
    jest
      .spyOn(identityService, 'login')
      .mockImplementation(
        () => new Promise((_, reject) => (finish = () => reject(new Error('x')))),
      );
    renderLogin();
    await fillAndSubmit('learner1@lms.test', DEMO_PASSWORD);
    const busy = screen.getByRole('button', { name: /Signing in/ });
    expect(busy).toBeDisabled();
    expect(screen.getByRole('status')).toHaveTextContent('Signing in…');
    await act(async () => finish());
    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeEnabled();
  });

  test.each([
    ['learner1@lms.test', 'WrongPass1'],
    ['nobody@lms.test', DEMO_PASSWORD],
  ])('shows the same generic error for %s (401) and stays on the page', async (user, pass) => {
    renderLogin();
    await fillAndSubmit(user, pass);
    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid email or password');
    expect(screen.getByRole('heading', { level: 1, name: 'Sign in' })).toBeInTheDocument();
  });

  test('says the account is inactive (403)', async () => {
    renderLogin();
    await fillAndSubmit('learner19@lms.test', DEMO_PASSWORD);
    expect(await screen.findByRole('alert')).toHaveTextContent('This account is inactive');
  });

  test('shows "Can\'t reach the server" when the backend is down', async () => {
    const message = "Can't reach the server. Check that the backend is running and try again.";
    jest
      .spyOn(identityService, 'login')
      .mockRejectedValue({ ...createApiError(0, 'NETWORK_ERROR', message, '/p'), fieldErrors: {} });
    renderLogin();
    await fillAndSubmit('learner1@lms.test', DEMO_PASSWORD);
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(screen.queryByText(/Reference:/)).not.toBeInTheDocument();
  });

  test('shows the backend reference under the error, outside the alert text', async () => {
    jest.spyOn(identityService, 'login').mockRejectedValue({
      ...createApiError(401, 'INVALID_CREDENTIALS', 'Invalid email or password', '/p'),
      traceId: 'b398aa1f',
    });
    renderLogin();
    await fillAndSubmit('learner1@lms.test', 'WrongPass1');
    expect(await screen.findByRole('alert')).toHaveTextContent(/^Invalid email or password$/);
    expect(screen.getByText('b398aa1f')).toBeInTheDocument();
  });

  test('a session that ends on a later request returns to /login with "session expired"', async () => {
    renderLogin();
    await fillAndSubmit('learner1@lms.test', DEMO_PASSWORD);
    await screen.findByRole('heading', { name: '/ as LEARNER' });
    act(() => endSession('expired'));
    expect(await screen.findByText('Your session expired. Please sign in again.')).toBeVisible();
    expect(screen.getByRole('heading', { level: 1, name: 'Sign in' })).toBeInTheDocument();
  });

  test('401 TOKEN_REVOKED returns to /login with "Your access was changed" instead', async () => {
    renderLogin();
    await fillAndSubmit('learner1@lms.test', DEMO_PASSWORD);
    await screen.findByRole('heading', { name: '/ as LEARNER' });
    act(() => endSession('revoked'));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/^Your access was changed\. Please sign in again\.$/);
    expect(alert).toHaveClass('bg-sky-50'); // info, not the amber "expired" warning
    expect(
      screen.queryByText('Your session expired. Please sign in again.'),
    ).not.toBeInTheDocument();

    // Logging in again (the new token carries the new roles) clears the message.
    await fillAndSubmit('learner1@lms.test', DEMO_PASSWORD);
    expect(await screen.findByRole('heading', { name: '/ as LEARNER' })).toBeInTheDocument();
  });

  describe('where a login lands', () => {
    function LogoutButton() {
      const { logout } = useAuth();
      return (
        <button type="button" onClick={() => void logout()}>
          Log out
        </button>
      );
    }

    /** "/trainer/courses" is for TRAINER/ADMIN only, like the real route registry. */
    function renderApp(path: string) {
      render(
        <AuthProvider>
          <MemoryRouter initialEntries={[path]}>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route
                path="/trainer/courses"
                element={
                  <ProtectedRoute roles={['TRAINER', 'ADMIN']}>
                    <Landing />
                    <LogoutButton />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/"
                element={
                  <ProtectedRoute>
                    <Landing />
                  </ProtectedRoute>
                }
              />
              <Route path="/unauthorized" element={<h1>Unauthorized page</h1>} />
            </Routes>
          </MemoryRouter>
        </AuthProvider>,
      );
    }

    test('an allowed remembered page: the user is returned there', async () => {
      renderApp('/trainer/courses');
      await fillAndSubmit('trainer1@lms.test', DEMO_PASSWORD);
      expect(
        await screen.findByRole('heading', { name: '/trainer/courses as TRAINER' }),
      ).toBeInTheDocument();
    });

    test('a remembered page the new role may not open: the user goes to "/"', async () => {
      renderApp('/trainer/courses');
      await fillAndSubmit('learner1@lms.test', DEMO_PASSWORD);
      expect(await screen.findByRole('heading', { name: '/ as LEARNER' })).toBeInTheDocument();
      expect(screen.queryByText('Unauthorized page')).not.toBeInTheDocument();
    });

    test('after a normal logout the next login starts at "/", even for the same role', async () => {
      renderApp('/trainer/courses');
      await fillAndSubmit('trainer1@lms.test', DEMO_PASSWORD);
      await screen.findByRole('heading', { name: '/trainer/courses as TRAINER' });

      await userEvent.click(screen.getByRole('button', { name: 'Log out' }));
      expect(await screen.findByRole('heading', { level: 1, name: 'Sign in' })).toBeInTheDocument();

      await fillAndSubmit('trainer1@lms.test', DEMO_PASSWORD);
      expect(await screen.findByRole('heading', { name: '/ as TRAINER' })).toBeInTheDocument();
    });

    test('after TOKEN_REVOKED the page is kept only if the new roles may open it', async () => {
      renderApp('/trainer/courses');
      await fillAndSubmit('trainer1@lms.test', DEMO_PASSWORD);
      await screen.findByRole('heading', { name: '/trainer/courses as TRAINER' });

      act(() => endSession('revoked'));
      expect(
        await screen.findByText('Your access was changed. Please sign in again.'),
      ).toBeVisible();

      await fillAndSubmit('learner1@lms.test', DEMO_PASSWORD);
      expect(await screen.findByRole('heading', { name: '/ as LEARNER' })).toBeInTheDocument();
    });

    test('after an expired session the same role returns to the page it was on', async () => {
      renderApp('/trainer/courses');
      await fillAndSubmit('trainer1@lms.test', DEMO_PASSWORD);
      await screen.findByRole('heading', { name: '/trainer/courses as TRAINER' });

      act(() => endSession('expired'));
      expect(await screen.findByText('Your session expired. Please sign in again.')).toBeVisible();

      await fillAndSubmit('trainer1@lms.test', DEMO_PASSWORD);
      expect(
        await screen.findByRole('heading', { name: '/trainer/courses as TRAINER' }),
      ).toBeInTheDocument();
    });
  });

  test('shows a success message (and the email) after registration', () => {
    renderLogin({ registered: true, email: 'robin@lms.test' });
    expect(screen.getByRole('alert')).toHaveTextContent('Account created — please log in.');
    expect(email()).toHaveValue('robin@lms.test');
  });

  test('423 ACCOUNT_LOCKED: "Too many attempts" with the minutes from Retry-After', async () => {
    renderLogin();
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await identityService.login('learner2@lms.test', 'WrongPass1').catch(() => undefined);
    }
    await fillAndSubmit('learner2@lms.test', DEMO_PASSWORD);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Too many attempts, try again in 15 minutes.',
    );
  });

  test('says the session expired when the background refresh is refused', async () => {
    jest.useFakeTimers();
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    renderLogin();
    await user.type(email(), 'learner1@lms.test');
    await user.type(password(), DEMO_PASSWORD);
    await user.click(submit());
    await screen.findByRole('heading', { name: '/ as LEARNER' });
    // The refresh token was revoked elsewhere: the timed refresh fails, ProtectedRoute sends the
    // user back to /login with the message.
    jest
      .spyOn(identityService, 'refresh')
      .mockRejectedValueOnce(createApiError(401, 'INVALID_REFRESH_TOKEN', 'x', '/auth/refresh'));
    await act(async () => jest.advanceTimersByTime(ACCESS_TOKEN_TTL_MS));
    expect(await screen.findByText('Your session expired. Please sign in again.')).toBeVisible();
    expect(screen.getByRole('heading', { level: 1, name: 'Sign in' })).toBeInTheDocument();
    // Logging in again returns to where they were and clears the message.
    await user.type(email(), 'learner1@lms.test');
    await user.type(password(), DEMO_PASSWORD);
    await user.click(submit());
    expect(await screen.findByRole('heading', { name: '/ as LEARNER' })).toBeInTheDocument();
  });

  test('redirects an already signed-in user away from /login', async () => {
    signInAs('TRAINER');
    renderLogin();
    expect(screen.getByRole('status')).toHaveTextContent('Restoring your session…');
    expect(await screen.findByRole('heading', { name: '/ as TRAINER' })).toBeInTheDocument();
  });

  test('dev panel fills (but does not submit) a demo account and clears old errors', async () => {
    const login = jest.spyOn(identityService, 'login');
    renderLogin();
    await fillAndSubmit('learner1@lms.test', 'WrongPass1');
    await screen.findByRole('alert');
    login.mockClear();

    await userEvent.click(screen.getByRole('button', { name: 'Use the Admin demo account' }));
    expect(email()).toHaveValue('admin1@lms.test');
    expect(password()).toHaveValue(DEMO_PASSWORD);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(login).not.toHaveBeenCalled();

    await userEvent.click(submit());
    expect(await screen.findByRole('heading', { name: '/ as ADMIN' })).toBeInTheDocument();
  });

  test('hides the demo accounts panel outside dev', () => {
    mockIsDev = false;
    renderLogin();
    expect(screen.queryByRole('heading', { name: /Demo accounts/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /demo account/ })).not.toBeInTheDocument();
  });
});
