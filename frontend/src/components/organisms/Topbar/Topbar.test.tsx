import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from '../../../context/AuthContext';
import { clearSession, signInAs } from '../../../test-utils/session';
import type { Role } from '../../../types/auth';
import { Topbar } from './Topbar';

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

function WhoAmI() {
  const { user } = useAuth();
  return <p>Signed in as: {user?.roles.join(',') ?? 'nobody'}</p>;
}

function renderTopbar(role?: Role, menuOpen = false) {
  if (role) signInAs(role);
  const onMenuClick = jest.fn();
  render(
    <AuthProvider>
      <MemoryRouter initialEntries={['/courses']}>
        <Topbar onMenuClick={onMenuClick} menuOpen={menuOpen} sidebarId="sb" />
        <WhoAmI />
        <Routes>
          <Route path="/login" element={<h1>Login page</h1>} />
          <Route path="/profile" element={<h1>Profile page</h1>} />
          <Route path="*" element={null} />
        </Routes>
      </MemoryRouter>
    </AuthProvider>,
  );
  return { onMenuClick };
}

const openUserMenu = async () =>
  userEvent.click(await screen.findByRole('button', { name: 'User menu' }));

describe('Topbar', () => {
  afterEach(() => {
    clearSession();
    mockIsDev = true;
    mockUseMockApi = true;
  });

  test('the hamburger opens the drawer and reports its state', async () => {
    const { onMenuClick } = renderTopbar('LEARNER', true);
    const hamburger = screen.getByRole('button', { name: 'Open menu' });
    expect(hamburger).toHaveAttribute('aria-expanded', 'true');
    expect(hamburger).toHaveAttribute('aria-controls', 'sb');
    await userEvent.click(hamburger);
    expect(onMenuClick).toHaveBeenCalledTimes(1);
  });

  test('defaults: menu reported closed and controlling app-sidebar', async () => {
    signInAs('LEARNER');
    render(
      <AuthProvider>
        <MemoryRouter>
          <Topbar onMenuClick={jest.fn()} />
        </MemoryRouter>
      </AuthProvider>,
    );
    const hamburger = screen.getByRole('button', { name: 'Open menu' });
    expect(hamburger).toHaveAttribute('aria-expanded', 'false');
    expect(hamburger).toHaveAttribute('aria-controls', 'app-sidebar');
    expect(await screen.findByRole('button', { name: 'User menu' })).toBeInTheDocument();
  });

  test('shows the user name, role badge and a notifications link', async () => {
    renderTopbar('TRAINER');
    expect(await screen.findByText('TRAINER', { selector: 'span' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Notifications' })).toHaveAttribute(
      'href',
      '/notifications',
    );
    expect(screen.getByRole('button', { name: 'User menu' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
  });

  test('the user menu links to Profile and closes after choosing it', async () => {
    renderTopbar('LEARNER');
    await openUserMenu();
    expect(screen.getByRole('button', { name: 'User menu' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    await userEvent.click(screen.getByRole('link', { name: 'Profile' }));
    expect(screen.getByRole('heading', { name: 'Profile page' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Profile' })).not.toBeInTheDocument();
  });

  test('the user menu closes on Escape, on outside click, and toggles on its button', async () => {
    renderTopbar('LEARNER');
    await openUserMenu();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('button', { name: 'Logout' })).not.toBeInTheDocument();

    await openUserMenu();
    await userEvent.keyboard('a');
    await userEvent.click(screen.getByText(/Signed in as/));
    expect(screen.queryByRole('button', { name: 'Logout' })).not.toBeInTheDocument();

    await openUserMenu();
    await userEvent.click(screen.getByRole('button', { name: 'User menu' }));
    expect(screen.queryByRole('button', { name: 'Logout' })).not.toBeInTheDocument();
  });

  test('clicking inside the open menu keeps it open', async () => {
    renderTopbar('LEARNER');
    await openUserMenu();
    fireEvent.mouseDown(screen.getByRole('button', { name: 'Logout' }).closest('ul')!);
    expect(screen.getByRole('button', { name: 'Logout' })).toBeInTheDocument();
  });

  test('logout clears the user and goes to /login', async () => {
    renderTopbar('ADMIN');
    await openUserMenu();
    await userEvent.click(screen.getByRole('button', { name: 'Logout' }));
    expect(screen.getByRole('heading', { name: 'Login page' })).toBeInTheDocument();
    expect(screen.getByText('Signed in as: nobody')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Log in' })).toHaveAttribute('href', '/login');
  });

  test('shows no Log in link while a saved session is being restored', async () => {
    renderTopbar('LEARNER');
    expect(screen.queryByRole('link', { name: 'Log in' })).not.toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'User menu' })).toBeInTheDocument();
  });

  test('shows the DevRoleSwitcher in dev with the mock API', async () => {
    renderTopbar('LEARNER');
    expect(await screen.findByRole('combobox', { name: 'Dev role' })).toBeInTheDocument();
  });

  // Logged out, so no real identity request is made. With the real API the only way to change
  // role is log out → log in (each login issues a new JWT).
  test('hides the DevRoleSwitcher in dev with the real API', () => {
    mockUseMockApi = false;
    renderTopbar();
    expect(screen.getByRole('link', { name: 'Log in' })).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Dev role' })).not.toBeInTheDocument();
    expect(screen.queryByText('Dev role')).not.toBeInTheDocument();
  });

  test('hides the DevRoleSwitcher outside dev', async () => {
    mockIsDev = false;
    renderTopbar('LEARNER');
    await screen.findByRole('button', { name: 'User menu' });
    expect(screen.queryByRole('combobox', { name: 'Dev role' })).not.toBeInTheDocument();
  });

  // Rendered logged out, so no identity request is made whichever implementation is selected.
  test('shows the mock badge in dev when the mock is on', () => {
    renderTopbar();
    expect(screen.getByText('Mock: identity')).toBeInTheDocument();
  });

  test('hides the mock badge when the real API is used', () => {
    mockUseMockApi = false;
    renderTopbar();
    expect(screen.queryByText('Mock: identity')).not.toBeInTheDocument();
  });

  test('never shows the mock badge outside dev', () => {
    mockIsDev = false;
    renderTopbar();
    expect(screen.queryByText('Mock: identity')).not.toBeInTheDocument();
  });
});
