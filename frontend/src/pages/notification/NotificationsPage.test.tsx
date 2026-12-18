import { makeUser } from '../../test-utils/session';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import NotificationsPage from './NotificationsPage';
import { useAuth } from '../../context/AuthContext';
import { notificationApi } from '../../services/api';
import type { AuthContextValue } from '../../context/AuthContext';
import type { LmsNotification } from '../../services/api';

jest.mock('../../context/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('../../services/api', () => ({
  notificationApi: { list: jest.fn(), markRead: jest.fn() },
  reportApi: { summary: jest.fn() },
}));

const user = makeUser({
  id: '00000000-0000-4000-8000-000000000042',
  firstName: 'Sam',
  lastName: 'Learner',
  email: 'sam@example.test',
});

const authValue: AuthContextValue = {
  user,
  isAuthenticated: true,
  login: async () => {},
  logout: async () => {},
  hasRole: () => true,
  updateUser: () => {},
  isInitializing: false,
  sessionExpired: false,
};

const unreadNotification: LmsNotification = {
  id: 'notice-1',
  recipientId: '00000000-0000-4000-8000-000000000042',
  type: 'ENROLLMENT',
  message: 'Enrollment confirmed',
  createdAt: '2026-01-02T10:00:00Z',
  read: false,
};

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(useAuth).mockReturnValue(authValue);
});

test('loads notifications for the signed-in user and marks one as read', async () => {
  jest.mocked(notificationApi.list).mockResolvedValue([unreadNotification]);
  jest.mocked(notificationApi.markRead).mockResolvedValue({
    ...unreadNotification,
    read: true,
  });

  render(<NotificationsPage />);

  expect(await screen.findByText('Enrollment confirmed')).toBeInTheDocument();
  expect(notificationApi.list).toHaveBeenCalledWith('00000000-0000-4000-8000-000000000042');
  expect(screen.getByText('ENROLLMENT')).toBeInTheDocument();
  expect(screen.getByText('Unread notifications')).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Mark as read' }));

  await waitFor(() => {
    expect(notificationApi.markRead).toHaveBeenCalledWith(
      'notice-1',
      '00000000-0000-4000-8000-000000000042',
    );
    expect(screen.getByText('Read')).toBeInTheDocument();
  });
});

test('shows an empty state when the user has no notifications', async () => {
  jest.mocked(notificationApi.list).mockResolvedValue([]);

  render(<NotificationsPage />);

  expect(await screen.findByText('No notifications yet.')).toBeInTheDocument();
});

test('allows retrying after notifications fail to load', async () => {
  jest
    .mocked(notificationApi.list)
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce([]);

  render(<NotificationsPage />);

  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Could not load notifications. Check your backend connection.',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

  expect(await screen.findByText('No notifications yet.')).toBeInTheDocument();
  expect(notificationApi.list).toHaveBeenCalledTimes(2);
});
