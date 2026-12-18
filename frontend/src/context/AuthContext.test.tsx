import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DEMO_PASSWORD } from '../mocks/identity';
import { notifyUnauthorized } from '../services/apiClient';
import { identityService, SESSION_DURATION_MS } from '../services/identityService';
import { tokenStorage } from '../services/tokenStorage';
import { clearSession, signInAs } from '../test-utils/session';
import { AuthProvider, useAuth } from './AuthContext';

let mockIsDev = true;
let mockUseMockApi = true;
jest.mock('../services/env', () => ({
  __esModule: true,
  API_BASE_URL: 'http://localhost:8080/api/v1',
  MOCK_LATENCY_MS: 0,
  get USE_MOCK_API() {
    return mockUseMockApi;
  },
  get IS_DEV() {
    return mockIsDev;
  },
}));

function Probe() {
  const {
    user,
    isAuthenticated,
    isInitializing,
    sessionExpired,
    sessionEndReason,
    login,
    logout,
    hasRole,
    updateUser,
    devLoginAs,
  } = useAuth();
  return (
    <div>
      <p>{isInitializing ? 'Restoring' : 'Ready'}</p>
      <p>{isAuthenticated ? `Signed in: ${user?.firstName} (${user?.role})` : 'Signed out'}</p>
      <p>{hasRole('ADMIN', 'TRAINER') ? 'staff' : 'not staff'}</p>
      <p>{sessionExpired ? 'Session expired' : 'Session ok'}</p>
      <p>Reason: {sessionEndReason ?? 'none'}</p>
      <p>{devLoginAs ? 'dev helper on' : 'dev helper off'}</p>
      <button onClick={() => login('admin1@lms.test', DEMO_PASSWORD)}>login admin</button>
      <button onClick={() => login('learner1@lms.test', DEMO_PASSWORD)}>login learner</button>
      <button
        onClick={() =>
          login('learner1@lms.test', 'wrong').catch((caught: { code: string }) => {
            document.title = caught.code;
          })
        }
      >
        login wrong
      </button>
      <button onClick={logout}>logout</button>
      <button onClick={() => user && updateUser({ ...user, firstName: 'Renamed' })}>rename</button>
      <button onClick={() => devLoginAs?.('TRAINER')}>dev trainer</button>
    </div>
  );
}

const renderProbe = () =>
  render(
    <AuthProvider>
      <Probe />
    </AuthProvider>,
  );

describe('AuthContext', () => {
  afterEach(() => {
    clearSession();
    jest.restoreAllMocks();
    jest.useRealTimers();
    mockIsDev = true;
    mockUseMockApi = true;
    document.title = '';
  });

  test('starts signed out and ready when nothing is stored', () => {
    renderProbe();
    expect(screen.getByText('Ready')).toBeInTheDocument();
    expect(screen.getByText('Signed out')).toBeInTheDocument();
    expect(screen.getByText('not staff')).toBeInTheDocument();
  });

  test('login(email, password) signs in and stores the token in sessionStorage only', async () => {
    renderProbe();
    await userEvent.click(screen.getByRole('button', { name: 'login admin' }));
    expect(await screen.findByText('Signed in: Priya (ADMIN)')).toBeInTheDocument();
    expect(screen.getByText('staff')).toBeInTheDocument();
    expect(tokenStorage.get()).toMatch(/^mock\.1\.\d+\.ADMIN$/);
    expect(sessionStorage.getItem('lms.session')).toContain('mock.1.');
    expect(localStorage.length).toBe(0);
  });

  test('hasRole is false when the user lacks every given role', async () => {
    renderProbe();
    await userEvent.click(screen.getByRole('button', { name: 'login learner' }));
    await screen.findByText('Signed in: Elena (LEARNER)');
    expect(screen.getByText('not staff')).toBeInTheDocument();
  });

  test('a failed login rejects with the ApiError and stays signed out', async () => {
    renderProbe();
    await userEvent.click(screen.getByRole('button', { name: 'login wrong' }));
    await screen.findByText('Signed out');
    expect(document.title).toBe('INVALID_CREDENTIALS');
    expect(tokenStorage.get()).toBeNull();
  });

  test('logout clears the user and the stored token', async () => {
    renderProbe();
    await userEvent.click(screen.getByRole('button', { name: 'login admin' }));
    await screen.findByText('Signed in: Priya (ADMIN)');
    await userEvent.click(screen.getByRole('button', { name: 'logout' }));
    expect(screen.getByText('Signed out')).toBeInTheDocument();
    expect(tokenStorage.get()).toBeNull();
  });

  test('restores a stored session after a refresh via getMe()', async () => {
    signInAs('LEARNER');
    const getMe = jest.spyOn(identityService, 'getMe');
    renderProbe();
    expect(screen.getByText('Restoring')).toBeInTheDocument();
    expect(await screen.findByText('Signed in: Elena (LEARNER)')).toBeInTheDocument();
    expect(screen.getByText('Ready')).toBeInTheDocument();
    expect(getMe).toHaveBeenCalledTimes(1);
  });

  test('drops a stored token the server rejects', async () => {
    tokenStorage.set('mock.999.99999999999999', 99_999_999_999_999);
    renderProbe();
    expect(await screen.findByText('Ready')).toBeInTheDocument();
    expect(screen.getByText('Signed out')).toBeInTheDocument();
    expect(tokenStorage.get()).toBeNull();
  });

  test('a 401 reported by apiClient logs out and flags sessionExpired', async () => {
    renderProbe();
    await userEvent.click(screen.getByRole('button', { name: 'login admin' }));
    await screen.findByText('Signed in: Priya (ADMIN)');

    act(() => notifyUnauthorized());
    expect(screen.getByText('Signed out')).toBeInTheDocument();
    expect(screen.getByText('Session expired')).toBeInTheDocument();
    expect(screen.getByText('Reason: expired')).toBeInTheDocument();
    expect(tokenStorage.get()).toBeNull();

    // Logging in again clears the flag.
    await userEvent.click(screen.getByRole('button', { name: 'login learner' }));
    expect(await screen.findByText('Session ok')).toBeInTheDocument();
    expect(screen.getByText('Reason: none')).toBeInTheDocument();
  });

  test('a 401 ROLE_CHANGED ends the session with reason role_changed (sessionExpired stays true)', async () => {
    renderProbe();
    await userEvent.click(screen.getByRole('button', { name: 'login learner' }));
    await screen.findByText('Signed in: Elena (LEARNER)');

    act(() => notifyUnauthorized('ROLE_CHANGED'));
    expect(screen.getByText('Signed out')).toBeInTheDocument();
    expect(screen.getByText('Session expired')).toBeInTheDocument();
    expect(screen.getByText('Reason: role_changed')).toBeInTheDocument();

    // Any other 401 code is reported as an expired session.
    await userEvent.click(screen.getByRole('button', { name: 'login learner' }));
    await screen.findByText('Signed in: Elena (LEARNER)');
    act(() => notifyUnauthorized('TOKEN_EXPIRED'));
    expect(screen.getByText('Reason: expired')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'logout' }));
    expect(screen.getByText('Session ok')).toBeInTheDocument();
    expect(screen.getByText('Reason: none')).toBeInTheDocument();
  });

  test('stops listening for 401s after unmounting', async () => {
    const { unmount } = renderProbe();
    await userEvent.click(screen.getByRole('button', { name: 'login admin' }));
    await screen.findByText('Signed in: Priya (ADMIN)');
    const listening = jest.spyOn(tokenStorage, 'clear');
    unmount();

    notifyUnauthorized();
    // Only notifyUnauthorized's own clear(): the provider's listener is gone.
    expect(listening).toHaveBeenCalledTimes(1);
  });

  test('ignores the old M0 localStorage role', () => {
    localStorage.setItem('lms.mockRole', 'ADMIN');
    renderProbe();
    expect(screen.getByText('Signed out')).toBeInTheDocument();
    expect(localStorage.getItem('lms.mockRole')).toBeNull();
  });

  test('does not update state if unmounted while restoring', async () => {
    signInAs('LEARNER');
    let resolve!: (value: Awaited<ReturnType<typeof identityService.getMe>>) => void;
    jest.spyOn(identityService, 'getMe').mockReturnValue(new Promise((done) => (resolve = done)));
    const errorSpy = jest.spyOn(console, 'error');
    const { unmount } = renderProbe();
    unmount();
    await act(async () => resolve({ ...signInAs('LEARNER') }));
    expect(errorSpy).not.toHaveBeenCalled();
  });

  test('logs out automatically when the token expires and flags sessionExpired', async () => {
    jest.useFakeTimers({ now: new Date('2026-12-03T10:00:00Z') });
    renderProbe();
    fireEvent.click(screen.getByRole('button', { name: 'login learner' }));
    expect(await screen.findByText('Signed in: Elena (LEARNER)')).toBeInTheDocument();
    expect(tokenStorage.getExpiresAt()).toBe(Date.now() + SESSION_DURATION_MS);

    act(() => jest.advanceTimersByTime(SESSION_DURATION_MS - 1));
    expect(screen.getByText('Signed in: Elena (LEARNER)')).toBeInTheDocument();

    act(() => jest.advanceTimersByTime(1));
    expect(screen.getByText('Signed out')).toBeInTheDocument();
    expect(screen.getByText('Session expired')).toBeInTheDocument();
    expect(screen.getByText('Reason: expired')).toBeInTheDocument();
    expect(tokenStorage.get()).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'login learner' }));
    expect(await screen.findByText('Session ok')).toBeInTheDocument();
  });

  test('a token with no known expiry schedules no auto-logout', async () => {
    jest.useFakeTimers();
    tokenStorage.set('mock.8.99999999999999.LEARNER');
    renderProbe();
    expect(await screen.findByText('Signed in: Elena (LEARNER)')).toBeInTheDocument();
    expect(jest.getTimerCount()).toBe(0);
  });

  test('updateUser replaces the current user', async () => {
    signInAs('LEARNER');
    renderProbe();
    await screen.findByText('Signed in: Elena (LEARNER)');
    await userEvent.click(screen.getByRole('button', { name: 'rename' }));
    expect(screen.getByText('Signed in: Renamed (LEARNER)')).toBeInTheDocument();
  });

  test('devLoginAs logs in as the demo account for a role (dev only)', async () => {
    renderProbe();
    expect(screen.getByText('dev helper on')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'dev trainer' }));
    expect(await screen.findByText('Signed in: Marcus (TRAINER)')).toBeInTheDocument();
  });

  test('devLoginAs is not available in production builds', () => {
    mockIsDev = false;
    renderProbe();
    expect(screen.getByText('dev helper off')).toBeInTheDocument();
  });

  test('devLoginAs is only for mock mode: with the real API, roles change by logging in again', () => {
    mockUseMockApi = false;
    renderProbe();
    expect(screen.getByText('dev helper off')).toBeInTheDocument();
  });

  test('useAuth throws a clear error outside the provider', () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => render(<Probe />)).toThrow('useAuth must be used inside <AuthProvider>.');
  });
});
