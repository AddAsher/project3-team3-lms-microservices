import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AuthProvider } from '../../context/AuthContext';
import { createApiError } from '../../services/apiError';
import { identityService } from '../../services/identityService';
import { clearSession, signInAs } from '../../test-utils/session';
import type { PageResponse } from '../../types/api';
import type { User } from '../../types/auth';
import UsersPage from './UsersPage';

function renderUsers() {
  signInAs('ADMIN');
  render(
    <AuthProvider>
      <UsersPage />
    </AuthProvider>,
  );
}

const showing = (text: string) => screen.findByText(`Showing ${text}`);
const rows = () => within(screen.getByRole('table')).getAllByRole('row').slice(1);
const rowFor = (name: string) =>
  screen.getByRole('rowheader', { name: new RegExp(name) }).closest('tr')!;

describe('UsersPage', () => {
  afterEach(() => {
    clearSession();
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  test('shows a spinner, then the first page of users', async () => {
    renderUsers();
    expect(screen.getByRole('heading', { level: 1, name: 'User administration' })).toBeVisible();
    expect(screen.getByRole('status')).toHaveTextContent('Loading users…');
    expect(await showing('1–10 of 27')).toBeVisible();
    expect(rows()).toHaveLength(10);
    expect(within(rowFor('Elena Novak')).getByText('learner1@lms.test')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();
  });

  test('pages through the server-side pages', async () => {
    renderUsers();
    await showing('1–10 of 27');
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(await showing('11–20 of 27')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(await showing('21–27 of 27')).toBeVisible();
    expect(rows()).toHaveLength(7);
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Previous' }));
    expect(await showing('11–20 of 27')).toBeVisible();
  });

  test('keeps the old rows (busy) and disables paging while the next page loads', async () => {
    renderUsers();
    await showing('1–10 of 27');
    let release!: (page: PageResponse<User>) => void;
    const real = identityService.listUsers.bind(identityService);
    jest.spyOn(identityService, 'listUsers').mockImplementationOnce(async (params) => {
      const page = await real(params);
      return new Promise((resolve) => (release = () => resolve(page)));
    });
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByRole('table').parentElement).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
    await act(async () => release({} as PageResponse<User>));
    expect(await showing('11–20 of 27')).toBeVisible();
  });

  test('debounces the search (300 ms) and starts again at page 0', async () => {
    jest.useFakeTimers();
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const listUsers = jest.spyOn(identityService, 'listUsers');
    renderUsers();
    await showing('1–10 of 27');
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await showing('11–20 of 27');
    listUsers.mockClear();

    await user.type(screen.getByRole('searchbox', { name: 'Search' }), 'learner');
    act(() => jest.advanceTimersByTime(299));
    expect(listUsers).not.toHaveBeenCalled();
    act(() => jest.advanceTimersByTime(1));
    expect(await showing('1–10 of 20')).toBeVisible();
    expect(listUsers).toHaveBeenCalledTimes(1);
    expect(listUsers).toHaveBeenCalledWith({ page: 0, size: 10, search: 'learner' });
  });

  test('filters by role and status (resetting to page 0)', async () => {
    renderUsers();
    await showing('1–10 of 27');
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    await showing('11–20 of 27');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Role' }), 'TRAINER');
    expect(await showing('1–5 of 5')).toBeVisible();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Role' }), '');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Status' }), 'inactive');
    expect(await showing('1–2 of 2')).toBeVisible();
    expect(within(rowFor('Ivy Turner')).getByText('Inactive')).toBeVisible();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Status' }), 'active');
    expect(await showing('1–10 of 25')).toBeVisible();
  });

  test('shows an empty state when nothing matches', async () => {
    renderUsers();
    await showing('1–10 of 27');
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search' }), 'zzz');
    expect(await screen.findByText('No users match your filters.')).toBeVisible();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Next' })).not.toBeInTheDocument();
  });

  test('shows a load error with a working Retry', async () => {
    jest
      .spyOn(identityService, 'listUsers')
      .mockRejectedValueOnce(createApiError(500, 'SERVER_ERROR', 'Server unavailable', '/x'));
    renderUsers();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      "Couldn't load users: Server unavailable",
    );
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await showing('1–10 of 27')).toBeVisible();
  });

  test('shows "Can\'t reach the server" (with its reference, if any) and Retry', async () => {
    const message = "Can't reach the server. Check that the backend is running and try again.";
    jest.spyOn(identityService, 'listUsers').mockRejectedValueOnce({
      ...createApiError(0, 'NETWORK_ERROR', message, '/api/v1/users'),
      fieldErrors: {},
    });
    renderUsers();
    expect(await screen.findByRole('alert')).toHaveTextContent(`Couldn't load users: ${message}`);
    expect(screen.queryByText(/Reference:/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await showing('1–10 of 27')).toBeVisible();
  });

  test('shows the reference of a failed load', async () => {
    jest.spyOn(identityService, 'listUsers').mockRejectedValueOnce({
      ...createApiError(500, 'INTERNAL_ERROR', 'Unexpected error', '/api/v1/users'),
      traceId: 'list-trace',
    });
    renderUsers();
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't load users");
    expect(screen.getByText('list-trace')).toBeInTheDocument();
  });

  test('ignores a response that arrives after the filters changed', async () => {
    let resolveFirst!: (value: PageResponse<User>) => void;
    let rejectSecond!: (reason: unknown) => void;
    const spy = jest.spyOn(identityService, 'listUsers');
    spy
      .mockImplementationOnce(() => new Promise((resolve) => (resolveFirst = resolve)))
      .mockImplementationOnce(() => new Promise((_, reject) => (rejectSecond = reject)));
    renderUsers();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Role' }), 'TRAINER');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Role' }), 'ADMIN');
    expect(await showing('1–2 of 2')).toBeVisible();
    await act(async () => {
      resolveFirst({ content: [], page: 0, size: 10, totalElements: 0, totalPages: 0 });
      rejectSecond(new Error('late'));
    });
    expect(screen.getByText('Showing 1–2 of 2')).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  test('changes a role and updates the row', async () => {
    renderUsers();
    await showing('1–10 of 27');
    const select = within(rowFor('Elena Novak')).getByRole('combobox', {
      name: 'Role for Elena Novak',
    });
    await userEvent.selectOptions(select, 'TRAINER');
    expect(await screen.findByRole('alert')).toHaveTextContent('Elena Novak is now TRAINER.');
    expect(select).toHaveValue('TRAINER');
    expect(select).toBeEnabled();
  });

  test('shows a failed role change', async () => {
    jest
      .spyOn(identityService, 'updateUserRole')
      .mockRejectedValue(createApiError(403, 'FORBIDDEN', 'You do not have permission', '/x'));
    renderUsers();
    await showing('1–10 of 27');
    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: 'Role for Noah Kim' }),
      'ADMIN',
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('You do not have permission');
  });

  test('explains CANNOT_MODIFY_SELF from the server (role), with its reference', async () => {
    jest.spyOn(identityService, 'updateUserRole').mockRejectedValue({
      ...createApiError(400, 'CANNOT_MODIFY_SELF', 'You cannot change your own role', '/x', {
        role: 'You cannot change your own role',
      }),
      traceId: 'self-trace',
    });
    renderUsers();
    await showing('1–10 of 27');
    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: 'Role for Noah Kim' }),
      'ADMIN',
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      "You can't change your own role. Ask another admin to do it.",
    );
    expect(screen.getByText('self-trace')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Role for Noah Kim' })).toHaveValue('LEARNER');
  });

  test('explains LAST_ADMIN for a role change and for a deactivation', async () => {
    const lastAdmin = createApiError(
      409,
      'LAST_ADMIN',
      "The last active admin can't be demoted or deactivated",
      '/x',
    );
    jest.spyOn(identityService, 'updateUserRole').mockRejectedValue(lastAdmin);
    jest.spyOn(identityService, 'setUserActive').mockRejectedValue(lastAdmin);
    renderUsers();
    await showing('1–10 of 27');

    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: 'Role for Daniel Brooks' }),
      'TRAINER',
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      "Daniel Brooks is the last active admin, so they can't be demoted or deactivated.",
    );

    await userEvent.click(screen.getByRole('button', { name: 'Deactivate Daniel Brooks' }));
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Deactivate' }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('Make another user an admin first.');
    expect(within(rowFor('Daniel Brooks')).getByText('Active')).toBeVisible();
  });

  test('explains CANNOT_MODIFY_SELF from the server (status)', async () => {
    jest.spyOn(identityService, 'setUserActive').mockRejectedValue(
      createApiError(400, 'CANNOT_MODIFY_SELF', 'You cannot deactivate yourself', '/x', {
        active: 'You cannot deactivate yourself',
      }),
    );
    renderUsers();
    await showing('1–10 of 27');
    await userEvent.click(screen.getByRole('button', { name: 'Deactivate Noah Kim' }));
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Deactivate' }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      "You can't deactivate or reactivate your own account.",
    );
  });

  test('an admin cannot change their own role or deactivate themselves', async () => {
    renderUsers();
    await showing('1–10 of 27');
    const me = rowFor('Priya Sharma');
    expect(within(me).getByText('You')).toBeVisible();
    const role = within(me).getByRole('combobox', { name: 'Role for Priya Sharma' });
    expect(role).toBeDisabled();
    expect(role).toHaveAttribute('title', "You can't change your own role");
    const deactivate = within(me).getByRole('button', { name: 'Deactivate Priya Sharma' });
    expect(deactivate).toBeDisabled();
    expect(deactivate).toHaveAttribute('title', "You can't deactivate yourself");
    expect(
      within(rowFor('Daniel Brooks')).getByRole('combobox', { name: 'Role for Daniel Brooks' }),
    ).not.toHaveAttribute('title');
  });

  test('deactivates a user after confirming', async () => {
    renderUsers();
    await showing('1–10 of 27');
    await userEvent.click(screen.getByRole('button', { name: 'Deactivate Elena Novak' }));
    const dialog = screen.getByRole('dialog', { name: 'Deactivate Elena Novak?' });
    expect(dialog).toHaveTextContent('soft delete');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Deactivate' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Elena Novak was deactivated.');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(within(rowFor('Elena Novak')).getByText('Inactive')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Activate Elena Novak' })).toBeVisible();
  });

  test('cancelling the confirmation changes nothing', async () => {
    const setUserActive = jest.spyOn(identityService, 'setUserActive');
    renderUsers();
    await showing('1–10 of 27');
    await userEvent.click(screen.getByRole('button', { name: 'Deactivate Noah Kim' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(setUserActive).not.toHaveBeenCalled();
  });

  test('activates an inactive user after confirming', async () => {
    renderUsers();
    await showing('1–10 of 27');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Status' }), 'inactive');
    await showing('1–2 of 2');
    await userEvent.click(screen.getByRole('button', { name: 'Activate Ivy Turner' }));
    const dialog = screen.getByRole('dialog', { name: 'Activate Ivy Turner?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Activate' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Ivy Turner was activated.');
    expect(within(rowFor('Ivy Turner')).getByText('Active')).toBeVisible();
  });

  test('shows a failed status change and closes the dialog', async () => {
    jest.spyOn(identityService, 'setUserActive').mockRejectedValue(new Error('offline'));
    renderUsers();
    await showing('1–10 of 27');
    await userEvent.click(screen.getByRole('button', { name: 'Deactivate Noah Kim' }));
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Deactivate' }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
