import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AuthProvider, useAuth } from '../../../context/AuthContext';
import { identityService } from '../../../services/identityService';
import { clearSession, signInAs } from '../../../test-utils/session';
import { DevRoleSwitcher } from './DevRoleSwitcher';

let mockIsDev = true;
let mockUseMockApi = true;
jest.mock('../../../services/env', () => ({
  __esModule: true,
  API_BASE_URL: 'http://localhost:8080',
  MOCK_LATENCY_MS: 0,
  get MOCK_IDENTITY() {
    return mockUseMockApi;
  },
  get IS_DEV() {
    return mockIsDev;
  },
}));

function CurrentUser() {
  const { user } = useAuth();
  return <p>Current: {user ? `${user.email} (${user.roles.join(',')})` : 'none'}</p>;
}

const renderSwitcher = () =>
  render(
    <AuthProvider>
      <DevRoleSwitcher />
      <CurrentUser />
    </AuthProvider>,
  );

describe('DevRoleSwitcher', () => {
  afterEach(() => {
    clearSession();
    jest.restoreAllMocks();
    mockIsDev = true;
    mockUseMockApi = true;
  });

  test('shows the current role and switches to that role’s demo account', async () => {
    signInAs('LEARNER');
    renderSwitcher();
    await screen.findByText('Current: learner1@lms.test (LEARNER)');
    const select = screen.getByRole('combobox', { name: 'Dev role' });
    expect(select).toHaveValue('LEARNER');

    await userEvent.selectOptions(select, 'ADMIN');
    expect(await screen.findByText('Current: admin1@lms.test (ADMIN)')).toBeInTheDocument();
    expect(select).toHaveValue('ADMIN');
  });

  test('offers a placeholder and logs in when nobody is signed in', async () => {
    renderSwitcher();
    expect(screen.getByRole('option', { name: 'Choose…' })).toBeDisabled();
    await userEvent.selectOptions(screen.getByRole('combobox'), 'TRAINER');
    expect(await screen.findByText('Current: trainer1@lms.test (TRAINER)')).toBeInTheDocument();
  });

  test('shows why a switch failed', async () => {
    jest
      .spyOn(identityService, 'login')
      .mockRejectedValueOnce({
        status: 403,
        code: 'ACCOUNT_INACTIVE',
        message: 'This account is inactive',
      })
      .mockRejectedValueOnce(new Error('network down'));
    renderSwitcher();
    await userEvent.selectOptions(screen.getByRole('combobox'), 'LEARNER');
    expect(await screen.findByRole('alert')).toHaveTextContent('This account is inactive');
    await userEvent.selectOptions(screen.getByRole('combobox'), 'ADMIN');
    expect(await screen.findByRole('alert')).toHaveTextContent('Switch failed');
  });

  test('renders nothing in production builds', () => {
    mockIsDev = false;
    renderSwitcher();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
  });

  test('renders nothing in dev with the real API (log out and log in to change role)', () => {
    mockUseMockApi = false;
    renderSwitcher();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
  });
});
