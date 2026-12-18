import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BookOpen } from 'lucide-react';
import { MemoryRouter } from 'react-router-dom';
import { AuthProvider } from '../../context/AuthContext';
import { navItems } from '../../routes/routeRegistry';
import { identityService } from '../../services/identityService';
import { clearSession, signInAs } from '../../test-utils/session';
import type { Role } from '../../types/auth';
import DashboardPage from './DashboardPage';

function renderDashboard(role?: Role) {
  if (role) signInAs(role);
  return render(
    <AuthProvider>
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>
    </AuthProvider>,
  );
}

/** The StatCard whose label is `label`. */
const statValue = (label: string) => screen.getByText(label).nextElementSibling;

describe('DashboardPage', () => {
  afterEach(() => {
    clearSession();
    jest.restoreAllMocks();
  });

  test.each<[Role, string, string]>([
    ['ADMIN', 'Priya', 'overview of the people'],
    ['TRAINER', 'Marcus', 'courses and learners'],
    ['LEARNER', 'Elena', 'pick up where you left off'],
  ])('welcomes a %s by first name with a role-specific line', async (role, name, line) => {
    renderDashboard(role);
    expect(
      await screen.findByRole('heading', { level: 1, name: `Welcome back, ${name}` }),
    ).toBeInTheDocument();
    expect(screen.getByText(new RegExp(line))).toBeInTheDocument();
  });

  test('admin: shows user statistics from identityService', async () => {
    renderDashboard('ADMIN');
    expect(await screen.findByRole('status')).toHaveTextContent('Loading statistics…');
    expect(await screen.findByText('Total users')).toBeInTheDocument();
    expect(statValue('Total users')).toHaveTextContent('27');
    expect(statValue('Active users')).toHaveTextContent('25');
    expect(screen.getByText('2 inactive')).toBeInTheDocument();
    expect(statValue('Trainers')).toHaveTextContent('5');
    expect(statValue('Learners')).toHaveTextContent('20');
    expect(screen.getByRole('link', { name: 'Manage users' })).toHaveAttribute(
      'href',
      '/admin/users',
    );
  });

  test('admin: shows an error with a working Retry', async () => {
    jest.spyOn(identityService, 'listUsers').mockRejectedValueOnce(new Error('offline'));
    renderDashboard('ADMIN');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      "Couldn't load the user statistics.",
    );
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Total users')).toBeInTheDocument();
  });

  test('admin: ignores results that arrive after leaving the page', async () => {
    const pending: (() => void)[] = [];
    jest.spyOn(identityService, 'listUsers').mockImplementation(
      () =>
        new Promise((done) => {
          pending.push(() =>
            done({ content: [], page: 0, size: 1, totalElements: 1, totalPages: 1 }),
          );
        }),
    );
    const errorSpy = jest.spyOn(console, 'error');
    const { unmount } = renderDashboard('ADMIN');
    await screen.findByText('Loading statistics…');
    unmount();
    pending.forEach((resolve) => resolve());
    await new Promise((settle) => setTimeout(settle, 0));
    expect(pending).toHaveLength(4);
    expect(errorSpy).not.toHaveBeenCalled();
  });

  test('admin: ignores a failure that arrives after leaving the page', async () => {
    let reject!: () => void;
    jest
      .spyOn(identityService, 'listUsers')
      .mockImplementation(() => new Promise((_, fail) => (reject = () => fail(new Error('x')))));
    const { unmount } = renderDashboard('ADMIN');
    await screen.findByText('Loading statistics…');
    unmount();
    reject();
    await Promise.resolve();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  test.each<[Role, [string, string][]]>([
    [
      'LEARNER',
      [
        ['Courses', '/courses'],
        ['Learn', '/learn'],
        ['Enrollments', '/enrollments'],
        ['Notifications', '/notifications'],
      ],
    ],
    [
      'TRAINER',
      [
        ['Courses', '/courses'],
        ['Learn', '/learn'],
        ['Notifications', '/notifications'],
        ['Reports', '/dashboard'],
      ],
    ],
  ])('%s: shows quick links instead of numbers', async (role, expected) => {
    const listUsers = jest.spyOn(identityService, 'listUsers');
    renderDashboard(role);
    const nav = await screen.findByRole('navigation', { name: 'Quick links' });
    const links = within(nav).getAllByRole('link');
    expect(
      links.map((link) => [
        link.querySelector('.text-2xl')?.textContent,
        link.getAttribute('href'),
      ]),
    ).toEqual(expected);
    expect(listUsers).not.toHaveBeenCalled();
  });

  test('quick links use the route icon when set and skip routes the role cannot open', async () => {
    const courses = navItems.find((item) => item.path === '/courses')!;
    const enrollments = navItems.find((item) => item.path === '/enrollments')!;
    const originalRoles = enrollments.roles;
    courses.icon = BookOpen;
    enrollments.roles = ['ADMIN'];
    try {
      renderDashboard('LEARNER');
      const nav = await screen.findByRole('navigation', { name: 'Quick links' });
      expect(
        within(nav)
          .getAllByRole('link')
          .map((link) => link.getAttribute('href')),
      ).toEqual(['/courses', '/learn', '/notifications']);
      const coursesLink = within(nav).getByRole('link', { name: /Courses/ });
      expect(coursesLink.querySelector('svg.lucide-book-open')).not.toBeNull();
    } finally {
      delete courses.icon;
      enrollments.roles = originalRoles;
    }
  });

  test('renders nothing without a user', () => {
    const { container } = renderDashboard();
    expect(container).toBeEmptyDOMElement();
  });
});
