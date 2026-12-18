import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AuthProvider, useAuth } from '../../context/AuthContext';
import { DEMO_PASSWORD } from '../../mocks/identity';
import { endSession } from '../../api/client';
import { createApiError } from '../../api/errors';
import { identityService } from '../../services/identityService';
import { clearSession, makeUser, signInAs } from '../../test-utils/session';
import ProfilePage from './ProfilePage';

function TopbarName() {
  const { user } = useAuth();
  return <p>Topbar: {user ? `${user.firstName} ${user.lastName}` : '-'}</p>;
}

const renderProfile = () =>
  render(
    <AuthProvider>
      <TopbarName />
      <ProfilePage />
    </AuthProvider>,
  );

const nameForm = () => screen.getByRole('form', { name: 'Edit name' });
const passwordForm = () => screen.getByRole('form', { name: 'Change password' });
const pw = (label: RegExp) => within(passwordForm()).getByLabelText(label);

describe('ProfilePage', () => {
  afterEach(() => {
    clearSession();
    jest.restoreAllMocks();
  });

  test('shows the current user details', async () => {
    signInAs('TRAINER');
    renderProfile();
    expect(await screen.findByRole('heading', { name: 'My profile' })).toBeInTheDocument();
    expect(screen.getByText('Marcus Okafor')).toBeInTheDocument();
    expect(screen.getByText('trainer1@lms.test')).toBeInTheDocument();
    expect(screen.getByText('TRAINER')).toHaveClass('bg-blue-100');
    expect(screen.getByText('Active')).toBeInTheDocument();
    expect(screen.getByText('Member since September 4, 2026')).toBeInTheDocument();
  });

  test('shows every role (in a fixed order), the inactive status and the last sign-in', async () => {
    signInAs('LEARNER');
    jest.spyOn(identityService, 'getMe').mockResolvedValue(
      makeUser({
        roles: ['TRAINER', 'LEARNER', 'ADMIN'],
        status: 'INACTIVE',
        lastLoginAt: '2026-12-01T09:30:00Z',
      }),
    );
    renderProfile();
    expect(await screen.findByText('Inactive')).toBeInTheDocument();
    expect(
      screen.getAllByText(/^(ADMIN|TRAINER|LEARNER)$/).map((badge) => badge.textContent),
    ).toEqual(['ADMIN', 'TRAINER', 'LEARNER']);
    expect(screen.getByText(/^Last sign-in /)).toBeInTheDocument();
  });

  test('hides the last sign-in when there is none', async () => {
    signInAs('LEARNER');
    jest.spyOn(identityService, 'getMe').mockResolvedValue(makeUser({ lastLoginAt: null }));
    renderProfile();
    expect(await screen.findByText('Active')).toBeInTheDocument();
    expect(screen.queryByText(/Last sign-in/)).not.toBeInTheDocument();
  });

  test('renders nothing without a user', () => {
    const { container } = render(
      <AuthProvider>
        <ProfilePage />
      </AuthProvider>,
    );
    expect(container).toBeEmptyDOMElement();
  });

  describe('edit name', () => {
    test('validates with the registration name rules', async () => {
      signInAs('LEARNER');
      renderProfile();
      const first = await screen.findByRole('textbox', { name: 'First name' });
      await userEvent.clear(first);
      await userEvent.click(within(nameForm()).getByRole('button', { name: 'Save name' }));
      expect(first).toHaveAccessibleDescription('First name is required');
    });

    test('saves, refreshes the name everywhere and shows a success alert', async () => {
      signInAs('LEARNER');
      renderProfile();
      const first = await screen.findByRole('textbox', { name: 'First name' });
      await userEvent.clear(first);
      await userEvent.type(first, 'Ella');
      await userEvent.click(within(nameForm()).getByRole('button', { name: 'Save name' }));
      expect(await within(nameForm()).findByRole('alert')).toHaveTextContent(
        'Your name was updated.',
      );
      expect(screen.getByText('Topbar: Ella Novak')).toBeInTheDocument();
      expect(first).toHaveValue('Ella');
    });

    test('shows a failed save', async () => {
      signInAs('LEARNER');
      jest.spyOn(identityService, 'updateProfile').mockRejectedValue(new Error('offline'));
      renderProfile();
      await screen.findByRole('textbox', { name: 'First name' });
      await userEvent.click(within(nameForm()).getByRole('button', { name: 'Save name' }));
      expect(await within(nameForm()).findByRole('alert')).toHaveTextContent(
        'Something went wrong',
      );
    });

    test('shows server field errors (400) on the name fields', async () => {
      signInAs('LEARNER');
      jest.spyOn(identityService, 'updateProfile').mockRejectedValue(
        createApiError(400, 'VALIDATION_FAILED', 'Please fix the highlighted fields', '/p', {
          firstName: 'First name must be 2–50 characters',
        }),
      );
      renderProfile();
      await screen.findByRole('textbox', { name: 'First name' });
      await userEvent.click(within(nameForm()).getByRole('button', { name: 'Save name' }));
      expect(
        await within(nameForm()).findByText('First name must be 2–50 characters'),
      ).toBeVisible();
      expect(within(nameForm()).queryByRole('alert')).not.toBeInTheDocument();
    });

    test('shows "Can\'t reach the server" when the backend is down', async () => {
      signInAs('LEARNER');
      const message = "Can't reach the server. Check that the backend is running and try again.";
      jest.spyOn(identityService, 'updateProfile').mockRejectedValue({
        ...createApiError(0, 'NETWORK_ERROR', message, '/p'),
        fieldErrors: {},
      });
      renderProfile();
      await screen.findByRole('textbox', { name: 'First name' });
      await userEvent.click(within(nameForm()).getByRole('button', { name: 'Save name' }));
      expect(await within(nameForm()).findByRole('alert')).toHaveTextContent(message);
    });

    test('disables the button while saving', async () => {
      signInAs('LEARNER');
      jest.spyOn(identityService, 'updateProfile').mockReturnValue(new Promise(() => {}));
      renderProfile();
      await screen.findByRole('textbox', { name: 'First name' });
      await userEvent.click(within(nameForm()).getByRole('button', { name: 'Save name' }));
      expect(within(nameForm()).getByRole('button', { name: /Saving/ })).toBeDisabled();
    });
  });

  describe('change password', () => {
    test('validates: required fields, password rules, new must differ, confirm must match', async () => {
      signInAs('LEARNER');
      renderProfile();
      await screen.findByRole('form', { name: 'Change password' });
      const change = within(passwordForm()).getByRole('button', { name: 'Change password' });
      await userEvent.click(change);
      expect(pw(/^Current password/)).toHaveAccessibleDescription('Current password is required');
      expect(pw(/^New password/)).toHaveAccessibleDescription('Password is required');
      expect(pw(/^Confirm new password/)).toHaveAccessibleDescription(
        'Please confirm your password',
      );

      await userEvent.type(pw(/^Current password/), DEMO_PASSWORD);
      await userEvent.type(pw(/^New password/), DEMO_PASSWORD);
      await userEvent.type(pw(/^Confirm new password/), 'Other123');
      expect(pw(/^New password/)).toHaveAccessibleDescription(
        'New password must be different from the current one',
      );
      expect(pw(/^Confirm new password/)).toHaveAccessibleDescription('Passwords do not match');
    });

    test('shows a wrong current password (400 INVALID_CURRENT_PASSWORD) on that field', async () => {
      signInAs('LEARNER');
      renderProfile();
      await screen.findByRole('form', { name: 'Change password' });
      await userEvent.type(pw(/^Current password/), 'NotMine123');
      await userEvent.type(pw(/^New password/), 'NewPass456');
      await userEvent.type(pw(/^Confirm new password/), 'NewPass456');
      await userEvent.click(
        within(passwordForm()).getByRole('button', { name: 'Change password' }),
      );
      expect(
        await within(passwordForm()).findByText('Current password is incorrect'),
      ).toBeVisible();
      expect(pw(/^Current password/)).toHaveAttribute('aria-invalid', 'true');
    });

    test('changes the password, clears the form and shows a success alert', async () => {
      signInAs('LEARNER');
      renderProfile();
      await screen.findByRole('form', { name: 'Change password' });
      await userEvent.type(pw(/^Current password/), DEMO_PASSWORD);
      await userEvent.type(pw(/^New password/), 'NewPass456');
      await userEvent.type(pw(/^Confirm new password/), 'NewPass456');
      await userEvent.click(
        within(passwordForm()).getByRole('button', { name: 'Change password' }),
      );
      expect(await within(passwordForm()).findByRole('alert')).toHaveTextContent(
        'Your password was changed.',
      );
      expect(pw(/^Current password/)).toHaveValue('');
      await expect(identityService.login('learner1@lms.test', 'NewPass456')).resolves.toBeTruthy();
    });

    const submitPasswords = async () => {
      await screen.findByRole('form', { name: 'Change password' });
      await userEvent.type(pw(/^Current password/), DEMO_PASSWORD);
      await userEvent.type(pw(/^New password/), 'NewPass456');
      await userEvent.type(pw(/^Confirm new password/), 'NewPass456');
      await userEvent.click(
        within(passwordForm()).getByRole('button', { name: 'Change password' }),
      );
    };

    test('shows a server newPassword error on the new-password field', async () => {
      signInAs('LEARNER');
      jest.spyOn(identityService, 'changePassword').mockRejectedValue(
        createApiError(400, 'VALIDATION_FAILED', 'Please fix the highlighted fields', '/p', {
          newPassword: 'New password must be different from the current one',
        }),
      );
      renderProfile();
      await submitPasswords();
      expect(
        await within(passwordForm()).findByText(
          'New password must be different from the current one',
        ),
      ).toBeVisible();
      expect(pw(/^New password/)).toHaveAttribute('aria-invalid', 'true');
      expect(pw(/^Current password/)).not.toHaveAttribute('aria-invalid', 'true');
    });

    test('a 401 is not a field error: the session ends and the page goes away', async () => {
      signInAs('LEARNER');
      jest.spyOn(identityService, 'changePassword').mockImplementation(async () => {
        endSession('expired'); // what apiClient does when a 401 can't be recovered
        throw createApiError(401, 'INVALID_TOKEN', 'The access token is invalid', '/p');
      });
      renderProfile();
      await submitPasswords();
      expect(await screen.findByText('Topbar: -')).toBeInTheDocument();
      expect(screen.queryByRole('form', { name: 'Change password' })).not.toBeInTheDocument();
      expect(screen.queryByText('Current password is incorrect')).not.toBeInTheDocument();
    });

    test('shows the backend reference under an error alert', async () => {
      signInAs('LEARNER');
      jest.spyOn(identityService, 'changePassword').mockRejectedValue({
        ...createApiError(500, 'INTERNAL_ERROR', 'Unexpected error', '/p'),
        traceId: 'abc-123',
      });
      renderProfile();
      await submitPasswords();
      expect(await within(passwordForm()).findByRole('alert')).toHaveTextContent(
        'Unexpected error',
      );
      expect(within(passwordForm()).getByText('abc-123')).toBeInTheDocument();
    });

    test('shows other failures in an alert', async () => {
      signInAs('LEARNER');
      jest.spyOn(identityService, 'changePassword').mockRejectedValue(new Error('offline'));
      renderProfile();
      await screen.findByRole('form', { name: 'Change password' });
      await userEvent.type(pw(/^Current password/), DEMO_PASSWORD);
      await userEvent.type(pw(/^New password/), 'NewPass456');
      await userEvent.type(pw(/^Confirm new password/), 'NewPass456');
      await userEvent.click(
        within(passwordForm()).getByRole('button', { name: 'Change password' }),
      );
      expect(await within(passwordForm()).findByRole('alert')).toHaveTextContent(
        'Something went wrong',
      );
    });
  });
});
