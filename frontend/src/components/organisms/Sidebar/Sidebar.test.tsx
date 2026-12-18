import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Circle } from 'lucide-react';
import { MemoryRouter } from 'react-router-dom';
import { AuthProvider } from '../../../context/AuthContext';
import type { NavItem } from '../../../routes/types';
import { clearSession, signInAs } from '../../../test-utils/session';
import type { Role } from '../../../types/auth';
import { Sidebar } from './Sidebar';
import type { SidebarProps } from './Sidebar';

const items: NavItem[] = [
  { path: '/', label: 'Dashboard', order: 0, icon: Circle },
  { path: '/courses', label: 'Courses', order: 10 },
  { path: '/learn', label: 'Learn', order: 20, roles: ['LEARNER', 'TRAINER'] },
  { path: '/admin/users', label: 'Users', order: 30, roles: ['ADMIN'] },
  { path: '/open', label: 'Open', order: 40, roles: [] },
];

function renderSidebar(role?: Role, props: Partial<SidebarProps> = {}, path = '/courses') {
  if (role) signInAs(role);
  const onClose = jest.fn();
  render(
    <AuthProvider>
      <MemoryRouter initialEntries={[path]}>
        <button>outside</button>
        <Sidebar open={false} onClose={onClose} items={items} {...props} />
      </MemoryRouter>
    </AuthProvider>,
  );
  return { onClose };
}

const navLinks = async () =>
  within(await screen.findByRole('navigation', { name: 'Main' }))
    .getAllByRole('link')
    .map((link) => link.textContent);

describe('Sidebar', () => {
  afterEach(clearSession);

  test.each<[Role, string[]]>([
    ['LEARNER', ['Dashboard', 'Courses', 'Learn', 'Open']],
    ['TRAINER', ['Dashboard', 'Courses', 'Learn', 'Open']],
    ['ADMIN', ['Dashboard', 'Courses', 'Users', 'Open']],
  ])('shows only the links a %s may open', async (role, expected) => {
    renderSidebar(role);
    expect(await navLinks()).toEqual(expected);
  });

  test('shows the app name linking home', async () => {
    renderSidebar('LEARNER');
    expect(await screen.findByRole('link', { name: 'LMS' })).toHaveAttribute('href', '/');
  });

  test('marks only the current page link as active (Dashboard matches "/" exactly)', async () => {
    renderSidebar('ADMIN');
    const nav = await screen.findByRole('navigation', { name: 'Main' });
    expect(within(nav).getByRole('link', { name: 'Courses' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(within(nav).getByRole('link', { name: 'Dashboard' })).not.toHaveAttribute(
      'aria-current',
    );
  });

  test('uses the given icon, or LayoutGrid by default', async () => {
    renderSidebar('ADMIN');
    const nav = await screen.findByRole('navigation', { name: 'Main' });
    expect(
      within(nav).getByRole('link', { name: 'Dashboard' }).querySelector('svg.lucide-circle'),
    ).not.toBeNull();
    expect(
      within(nav).getByRole('link', { name: 'Courses' }).querySelector('svg.lucide-layout-grid'),
    ).not.toBeNull();
  });

  test('shows no navigation when signed out', () => {
    renderSidebar();
    expect(screen.queryByRole('navigation', { name: 'Main' })).not.toBeInTheDocument();
  });

  test('uses the route registry by default', async () => {
    signInAs('ADMIN');
    render(
      <AuthProvider>
        <MemoryRouter>
          <Sidebar open={false} onClose={jest.fn()} />
        </MemoryRouter>
      </AuthProvider>,
    );
    const labels = await navLinks();
    expect(labels).toContain('Users');
    expect(labels).not.toContain('Learn');
  });

  describe('mobile drawer', () => {
    test('closed: no backdrop and hidden off-screen on small screens', async () => {
      renderSidebar('LEARNER');
      await navLinks();
      expect(screen.queryByTestId('sidebar-backdrop')).not.toBeInTheDocument();
      expect(screen.getByRole('complementary', { name: 'Sidebar' })).toHaveClass(
        'invisible',
        '-translate-x-full',
        'lg:visible',
      );
    });

    test('open: shown, focuses the close button and closes on the close button', async () => {
      const { onClose } = renderSidebar('LEARNER', { open: true });
      await navLinks();
      expect(screen.getByRole('complementary', { name: 'Sidebar' })).toHaveClass('translate-x-0');
      const close = screen.getByRole('button', { name: 'Close menu' });
      expect(close).toHaveFocus();
      await userEvent.click(close);
      expect(onClose).toHaveBeenCalled();
    });

    test('closes on Escape', async () => {
      const { onClose } = renderSidebar('LEARNER', { open: true });
      await navLinks();
      await userEvent.keyboard('{Escape}');
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    test('closes on backdrop click', async () => {
      const { onClose } = renderSidebar('LEARNER', { open: true });
      await navLinks();
      await userEvent.click(screen.getByTestId('sidebar-backdrop'));
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    test('closes when a link is followed', async () => {
      const { onClose } = renderSidebar('LEARNER', { open: true });
      await navLinks();
      await userEvent.click(screen.getByRole('link', { name: 'Learn' }));
      expect(onClose).toHaveBeenCalled();
      expect(screen.getByRole('link', { name: 'Learn' })).toHaveAttribute('aria-current', 'page');
    });

    test('keeps Tab focus inside the open drawer', async () => {
      renderSidebar('LEARNER', { open: true });
      await navLinks();
      await userEvent.tab({ shift: true });
      expect(screen.getByRole('link', { name: 'LMS' })).toHaveFocus();
      await userEvent.tab({ shift: true });
      expect(screen.getByRole('link', { name: 'Open' })).toHaveFocus();
    });
  });
});
