import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { endSession } from '../api/client';
import { createApiError } from '../api/errors';
import { tokenStorage } from '../auth/tokenStorage';
import { DEMO_PASSWORD } from '../mocks/identity';
import { ACCESS_TOKEN_TTL_MS, identityService } from '../services/identityService';
import { clearSession, makeUser, signInAs } from '../test-utils/session';
import { AuthProvider, REFRESH_MARGIN_MS, useAuth } from './AuthContext';

let mockIsDev = true;
let mockIdentity = true;
jest.mock('../services/env', () => ({
  __esModule: true,
  API_BASE_URL: 'http://localhost:8080',
  MOCK_LATENCY_MS: 0,
  get MOCK_IDENTITY() {
    return mockIdentity;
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
      <p>
        {isAuthenticated
          ? `Signed in: ${user?.firstName} (${user?.roles.join(',')})`
          : 'Signed out'}
      </p>
      <p>{hasRole('ADMIN', 'TRAINER') ? 'staff' : 'not staff'}</p>
      <p>{sessionExpired ? 'Session ended' : 'Session ok'}</p>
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
      <button onClick={() => void logout()}>logout</button>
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
    mockIdentity = true;
    document.title = '';
  });

  test('starts signed out and ready when nothing is stored', () => {
    renderProbe();
    expect(screen.getByText('Ready')).toBeInTheDocument();
    expect(screen.getByText('Signed out')).toBeInTheDocument();
    expect(screen.getByText('not staff')).toBeInTheDocument();
  });

  test('login keeps the access token in memory and only the refresh token in sessionStorage', async () => {
    renderProbe();
    await userEvent.click(screen.getByRole('button', { name: 'login admin' }));
    expect(await screen.findByText('Signed in: Priya (ADMIN)')).toBeInTheDocument();
    expect(screen.getByText('staff')).toBeInTheDocument();

    const accessToken = tokenStorage.getAccessToken()!;
    expect(accessToken).toMatch(/^mock\./);
    const stored = JSON.stringify({ ...sessionStorage });
    expect(stored).toContain(tokenStorage.getRefreshToken()!);
    expect(stored).not.toContain(accessToken);
    expect(localStorage.length).toBe(0);
  });

  test('hasRole is true for any of the given roles, false when the user has none of them', async () => {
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
    expect(tokenStorage.getRefreshToken()).toBeNull();
  });

  test('logout sends the refresh token to /auth/logout, then clears everything', async () => {
    const logout = jest.spyOn(identityService, 'logout');
    renderProbe();
    await userEvent.click(screen.getByRole('button', { name: 'login admin' }));
    await screen.findByText('Signed in: Priya (ADMIN)');
    const refreshToken = tokenStorage.getRefreshToken();

    await userEvent.click(screen.getByRole('button', { name: 'logout' }));
    expect(await screen.findByText('Signed out')).toBeInTheDocument();
    expect(logout).toHaveBeenCalledWith(refreshToken);
    expect(tokenStorage.getAccessToken()).toBeNull();
    expect(tokenStorage.getRefreshToken()).toBeNull();
    // The refresh token no longer works.
    await expect(identityService.refresh(refreshToken!)).rejects.toMatchObject({
      code: 'INVALID_REFRESH_TOKEN',
    });
  });

  test('logout still signs out when /auth/logout fails, and skips the call without a token', async () => {
    const logout = jest
      .spyOn(identityService, 'logout')
      .mockRejectedValue(createApiError(0, 'NETWORK_ERROR', 'offline', '/auth/logout'));
    renderProbe();
    await userEvent.click(screen.getByRole('button', { name: 'login admin' }));
    await screen.findByText('Signed in: Priya (ADMIN)');
    await userEvent.click(screen.getByRole('button', { name: 'logout' }));
    expect(await screen.findByText('Signed out')).toBeInTheDocument();
    expect(tokenStorage.getRefreshToken()).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: 'logout' }));
    expect(logout).toHaveBeenCalledTimes(1);
  });

  test('reload: swaps the stored refresh token for new tokens, then loads /users/me', async () => {
    const before = signInAs('LEARNER');
    const oldRefresh = tokenStorage.getRefreshToken();
    // A reload loses the access token (memory only).
    tokenStorage.setSession({
      accessToken: '',
      expiresAt: 0,
      refreshToken: oldRefresh!,
      refreshExpiresAt: Date.now() + 60_000,
    });
    const refresh = jest.spyOn(identityService, 'refresh');
    const getMe = jest.spyOn(identityService, 'getMe');

    renderProbe();
    expect(screen.getByText('Restoring')).toBeInTheDocument();
    expect(await screen.findByText(`Signed in: ${before.firstName} (LEARNER)`)).toBeInTheDocument();
    expect(screen.getByText('Ready')).toBeInTheDocument();
    expect(refresh).toHaveBeenCalledWith(oldRefresh);
    expect(getMe).toHaveBeenCalledTimes(1);
    expect(tokenStorage.getRefreshToken()).not.toBe(oldRefresh);
    expect(tokenStorage.getAccessToken()).toMatch(/^mock\./);
  });

  test('reload with a refresh token the server refuses: signed out, session expired', async () => {
    tokenStorage.setSession({
      accessToken: '',
      expiresAt: 0,
      refreshToken: 'mock-refresh-unknown',
      refreshExpiresAt: Date.now() + 60_000,
    });
    renderProbe();
    expect(await screen.findByText('Ready')).toBeInTheDocument();
    expect(screen.getByText('Signed out')).toBeInTheDocument();
    expect(screen.getByText('Reason: expired')).toBeInTheDocument();
    expect(tokenStorage.getRefreshToken()).toBeNull();
  });

  test('reload while the server is unreachable: starts signed out', async () => {
    signInAs('LEARNER');
    jest
      .spyOn(identityService, 'refresh')
      .mockRejectedValue(createApiError(0, 'NETWORK_ERROR', 'offline', '/auth/refresh'));
    renderProbe();
    expect(await screen.findByText('Ready')).toBeInTheDocument();
    expect(screen.getByText('Signed out')).toBeInTheDocument();
    expect(tokenStorage.getRefreshToken()).toBeNull();
  });

  test('does not update state if unmounted while restoring', async () => {
    signInAs('LEARNER');
    let resolve!: (value: Awaited<ReturnType<typeof identityService.getMe>>) => void;
    jest.spyOn(identityService, 'getMe').mockReturnValue(new Promise((done) => (resolve = done)));
    const errorSpy = jest.spyOn(console, 'error');
    const { unmount } = renderProbe();
    await act(async () => undefined);
    unmount();
    await act(async () => resolve(makeUser()));
    expect(errorSpy).not.toHaveBeenCalled();
  });

  test.each([
    ['expired', 'Reason: expired'],
    ['revoked', 'Reason: revoked'],
  ] as const)('a session ended by apiClient (%s) signs out and says why', async (reason, text) => {
    renderProbe();
    await userEvent.click(screen.getByRole('button', { name: 'login admin' }));
    await screen.findByText('Signed in: Priya (ADMIN)');

    act(() => endSession(reason));
    expect(screen.getByText('Signed out')).toBeInTheDocument();
    expect(screen.getByText('Session ended')).toBeInTheDocument();
    expect(screen.getByText(text)).toBeInTheDocument();
    expect(tokenStorage.getAccessToken()).toBeNull();

    // Logging in again clears the reason.
    await userEvent.click(screen.getByRole('button', { name: 'login learner' }));
    expect(await screen.findByText('Session ok')).toBeInTheDocument();
    expect(screen.getByText('Reason: none')).toBeInTheDocument();
  });

  test('logout also clears the reason', async () => {
    renderProbe();
    await userEvent.click(screen.getByRole('button', { name: 'login learner' }));
    await screen.findByText('Signed in: Elena (LEARNER)');
    act(() => endSession('revoked'));
    await userEvent.click(screen.getByRole('button', { name: 'logout' }));
    expect(await screen.findByText('Reason: none')).toBeInTheDocument();
  });

  test('stops listening after unmounting and unregisters the refresh handler', async () => {
    const { unmount } = renderProbe();
    await userEvent.click(screen.getByRole('button', { name: 'login admin' }));
    await screen.findByText('Signed in: Priya (ADMIN)');
    const errorSpy = jest.spyOn(console, 'error');
    unmount();
    act(() => endSession('expired'));
    expect(errorSpy).not.toHaveBeenCalled();
  });

  test('refreshes the tokens shortly before the access token expires; the user stays signed in', async () => {
    jest.useFakeTimers({ now: new Date('2026-12-03T10:00:00Z') });
    const refresh = jest.spyOn(identityService, 'refresh');
    renderProbe();
    fireEvent.click(screen.getByRole('button', { name: 'login learner' }));
    expect(await screen.findByText('Signed in: Elena (LEARNER)')).toBeInTheDocument();
    const firstRefresh = tokenStorage.getRefreshToken();
    expect(tokenStorage.getAccessExpiresAt()).toBe(Date.now() + ACCESS_TOKEN_TTL_MS);

    await act(async () => jest.advanceTimersByTime(ACCESS_TOKEN_TTL_MS - REFRESH_MARGIN_MS - 1));
    expect(refresh).not.toHaveBeenCalled();

    await act(async () => jest.advanceTimersByTime(1));
    expect(refresh).toHaveBeenCalledWith(firstRefresh);
    expect(tokenStorage.getRefreshToken()).not.toBe(firstRefresh);
    expect(tokenStorage.getAccessExpiresAt()).toBe(Date.now() + ACCESS_TOKEN_TTL_MS);
    expect(screen.getByText('Signed in: Elena (LEARNER)')).toBeInTheDocument();

    // And again before the new token expires.
    await act(async () => jest.advanceTimersByTime(ACCESS_TOKEN_TTL_MS - REFRESH_MARGIN_MS));
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  test('a refused timed refresh ends the session as expired', async () => {
    jest.useFakeTimers({ now: new Date('2026-12-03T10:00:00Z') });
    jest
      .spyOn(identityService, 'refresh')
      .mockRejectedValue(createApiError(401, 'INVALID_REFRESH_TOKEN', 'x', '/auth/refresh'));
    renderProbe();
    fireEvent.click(screen.getByRole('button', { name: 'login learner' }));
    await screen.findByText('Signed in: Elena (LEARNER)');

    await act(async () => jest.advanceTimersByTime(ACCESS_TOKEN_TTL_MS));
    expect(screen.getByText('Signed out')).toBeInTheDocument();
    expect(screen.getByText('Reason: expired')).toBeInTheDocument();
  });

  test('a timed refresh that fails on the network keeps the user signed in', async () => {
    jest.useFakeTimers({ now: new Date('2026-12-03T10:00:00Z') });
    jest
      .spyOn(identityService, 'refresh')
      .mockRejectedValue(createApiError(0, 'NETWORK_ERROR', 'offline', '/auth/refresh'));
    renderProbe();
    fireEvent.click(screen.getByRole('button', { name: 'login learner' }));
    await screen.findByText('Signed in: Elena (LEARNER)');

    await act(async () => jest.advanceTimersByTime(ACCESS_TOKEN_TTL_MS));
    expect(screen.getByText('Signed in: Elena (LEARNER)')).toBeInTheDocument();
  });

  test('the refresh handler refuses when the refresh token is gone', async () => {
    jest.useFakeTimers({ now: new Date('2026-12-03T10:00:00Z') });
    renderProbe();
    fireEvent.click(screen.getByRole('button', { name: 'login learner' }));
    await screen.findByText('Signed in: Elena (LEARNER)');
    sessionStorage.clear();
    tokenStorage.clear();

    await act(async () => jest.advanceTimersByTime(ACCESS_TOKEN_TTL_MS));
    expect(screen.getByText('Signed out')).toBeInTheDocument();
    expect(screen.getByText('Reason: expired')).toBeInTheDocument();
  });

  test('ignores the old M0 localStorage role', () => {
    localStorage.setItem('lms.mockRole', 'ADMIN');
    renderProbe();
    expect(screen.getByText('Signed out')).toBeInTheDocument();
    expect(localStorage.getItem('lms.mockRole')).toBeNull();
  });

  test('updateUser replaces the current user', async () => {
    renderProbe();
    await userEvent.click(screen.getByRole('button', { name: 'login learner' }));
    await screen.findByText('Signed in: Elena (LEARNER)');
    await userEvent.click(screen.getByRole('button', { name: 'rename' }));
    expect(screen.getByText('Signed in: Renamed (LEARNER)')).toBeInTheDocument();
  });

  test('devLoginAs logs in as the demo account for a role (dev + identity mock only)', async () => {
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

  test('devLoginAs is not available with the real identity API', () => {
    mockIdentity = false;
    renderProbe();
    expect(screen.getByText('dev helper off')).toBeInTheDocument();
  });

  test('useAuth throws a clear error outside the provider', () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => render(<Probe />)).toThrow('useAuth must be used inside <AuthProvider>.');
  });
});
