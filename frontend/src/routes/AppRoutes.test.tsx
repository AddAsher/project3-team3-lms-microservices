import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { AuthProvider } from '../context/AuthContext';
import { DEMO_PASSWORD } from '../mocks/identity';
import { clearSession, signInAs } from '../test-utils/session';
import type { Role } from '../types/auth';
import { AppRoutes } from './AppRoutes';

jest.mock('../services/api', () => ({
  notificationApi: { list: jest.fn().mockResolvedValue([]), markRead: jest.fn() },
  reportApi: {
    summary: jest.fn().mockResolvedValue({
      totalCourses: null,
      totalLearningContent: null,
      totalEnrollments: null,
      completedCourses: null,
      activeLearners: null,
      courseCompletionRate: null,
    }),
  },
}));

function renderAt(path: string, role?: Role) {
  if (role) signInAs(role);
  render(
    <AuthProvider>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </AuthProvider>,
  );
}

const navLabels = async () =>
  within(await screen.findByRole('navigation', { name: 'Main' }))
    .getAllByRole('link')
    .map((link) => link.textContent);

describe('AppRoutes', () => {
  afterEach(() => {
    clearSession();
    jest.clearAllMocks();
  });

  test('sends a logged-out user from / to the login page (auth layout, no app shell)', async () => {
    renderAt('/');
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.queryByRole('banner')).not.toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Main' })).not.toBeInTheDocument();
  });

  test('logging in from /login shows the dashboard inside the app shell', async () => {
    renderAt('/login');
    await userEvent.type(screen.getByRole('textbox', { name: 'Email' }), 'admin1@lms.test');
    await userEvent.type(screen.getByLabelText(/^Password/), DEMO_PASSWORD);
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Welcome back, Priya' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('banner')).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Main' })).toBeInTheDocument();
  });

  test('register is public', async () => {
    renderAt('/register');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Create an account' }),
    ).toBeInTheDocument();
  });

  test.each<[Role, string[]]>([
    [
      'ADMIN',
      [
        'Dashboard',
        'Courses',
        'Manage Courses',
        'Knowledge Assistant',
        'Reviews',
        'Review Moderation',
        'Notifications',
        'Reports',
        'Users',
        'Profile',
      ],
    ],
    [
      'TRAINER',
      [
        'Dashboard',
        'Courses',
        'Manage Courses',
        'Learn',
        'Knowledge Assistant',
        'Assessments',
        'Reviews',
        'Notifications',
        'Reports',
        'Profile',
      ],
    ],
    [
      'LEARNER',
      [
        'Dashboard',
        'Courses',
        'Learn',
        'Knowledge Assistant',
        'Enrollments',
        'Assessments',
        'Reviews',
        'Notifications',
        'Profile',
      ],
    ],
  ])('shows only the %s links in the Sidebar', async (role, expected) => {
    renderAt('/', role);
    expect(await navLabels()).toEqual(expected);
  });

  test('a LEARNER opening /admin/users is sent to /unauthorized', async () => {
    renderAt('/admin/users', 'LEARNER');
    expect(await screen.findByRole('heading', { name: 'Access denied' })).toBeInTheDocument();
  });

  test('an ADMIN can open /admin/users', async () => {
    renderAt('/admin/users', 'ADMIN');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'User administration' }),
    ).toBeInTheDocument();
  });

  test('a logged-out user is sent to /login and returned to the page after logging in', async () => {
    renderAt('/profile');
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    await userEvent.type(screen.getByRole('textbox', { name: 'Email' }), 'learner1@lms.test');
    await userEvent.type(screen.getByLabelText(/^Password/), DEMO_PASSWORD);
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(
      await screen.findByRole('heading', { level: 1, name: 'My profile' }),
    ).toBeInTheDocument();
  });

  test('a trainer can show only Module 6 after signing in without an admin account', async () => {
    renderAt('/dashboard?showcase=module6');

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    await userEvent.type(screen.getByRole('textbox', { name: 'Email' }), 'trainer1@lms.test');
    await userEvent.type(screen.getByLabelText(/^Password/), DEMO_PASSWORD);
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('heading', { name: 'Reports dashboard' })).toBeInTheDocument();
    const nav = await screen.findByRole('navigation', { name: 'Main' });
    expect(within(nav).getAllByRole('link').map((link) => link.textContent)).toEqual([
      'Notifications',
      'Reports',
    ]);
    expect(within(nav).getByRole('link', { name: 'Notifications' })).toHaveAttribute(
      'href',
      '/notifications?showcase=module6',
    );
    expect(within(nav).getByRole('link', { name: 'Reports' })).toHaveAttribute(
      'href',
      '/dashboard?showcase=module6',
    );
    expect(screen.getByRole('link', { name: 'Module 6' })).toHaveAttribute(
      'href',
      '/dashboard?showcase=module6',
    );
    expect(screen.queryByRole('combobox', { name: 'Dev role' })).not.toBeInTheDocument();

    await userEvent.click(within(nav).getByRole('link', { name: 'Notifications' }));
    expect(await screen.findByRole('heading', { name: 'Notifications' })).toBeInTheDocument();
    expect(
      within(await screen.findByRole('navigation', { name: 'Main' }))
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual(['Notifications', 'Reports']);
  });

  test('an unknown URL shows NotFound', async () => {
    renderAt('/does-not-exist', 'LEARNER');
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
  });

  test.each([
    ['/enrollments', 'My enrollments'],
    ['/assignments', 'Assessments'],
  ])("renders M4's page at %s for a LEARNER", async (path, heading) => {
    renderAt(path, 'LEARNER');
    expect(await screen.findByRole('heading', { level: 1, name: heading })).toBeInTheDocument();
  });

  test.each([
    ['/profile', 'My profile'],
    ['/courses', 'Explore Courses'],
    ['/learn', 'Learn'],
    ['/reviews', 'Reviews'],
    ['/notifications', 'Notifications'],
    ['/dashboard', 'Reports dashboard'],
  ])('renders %s for a TRAINER', async (path, heading) => {
    renderAt(path, 'TRAINER');
    expect(await screen.findByRole('heading', { level: 1, name: heading })).toBeInTheDocument();
  });

  test.each(['/courses/create', '/trainer/courses', '/trainer/courses/1/edit'])(
    'denies a learner access to %s',
    async (path) => {
      renderAt(path, 'LEARNER');
      expect(await screen.findByRole('heading', { name: 'Access denied' })).toBeInTheDocument();
    },
  );

  test('opens a published course from a direct link', async () => {
    renderAt('/courses/1', 'LEARNER');
    expect(await screen.findByRole('heading', { name: 'Java Fundamentals' })).toBeInTheDocument();
  });

  test('returns to the catalogue for an unknown course', async () => {
    renderAt('/courses/99999', 'LEARNER');
    expect(await screen.findByRole('heading', { name: 'Explore Courses' })).toBeInTheDocument();
  });
});
