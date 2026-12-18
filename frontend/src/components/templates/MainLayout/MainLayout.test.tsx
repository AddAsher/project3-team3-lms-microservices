import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AuthProvider } from '../../../context/AuthContext';
import { clearSession, signInAs } from '../../../test-utils/session';
import { MainLayout } from './MainLayout';

describe('MainLayout', () => {
  beforeEach(() => signInAs('LEARNER'));
  afterEach(clearSession);

  test('renders the Sidebar, the Topbar and its children inside <main>', async () => {
    render(
      <AuthProvider>
        <MemoryRouter>
          <MainLayout>
            <h1>Child page</h1>
          </MainLayout>
        </MemoryRouter>
      </AuthProvider>,
    );
    expect(await screen.findByRole('navigation', { name: 'Main' })).toBeInTheDocument();
    expect(screen.getByRole('banner')).toBeInTheDocument();
    expect(screen.getByRole('main')).toContainElement(
      screen.getByRole('heading', { name: 'Child page' }),
    );
  });

  test('the hamburger opens the drawer and Escape closes it', async () => {
    render(
      <AuthProvider>
        <MemoryRouter>
          <MainLayout>
            <h1>Child page</h1>
          </MainLayout>
        </MemoryRouter>
      </AuthProvider>,
    );
    const hamburger = await screen.findByRole('button', { name: 'Open menu' });
    await userEvent.click(hamburger);
    expect(screen.getByTestId('sidebar-backdrop')).toBeInTheDocument();
    expect(hamburger).toHaveAttribute('aria-expanded', 'true');
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByTestId('sidebar-backdrop')).not.toBeInTheDocument();
    expect(hamburger).toHaveFocus();
  });

  test('renders nested routes through <Outlet /> when given no children', async () => {
    render(
      <AuthProvider>
        <MemoryRouter initialEntries={['/nested']}>
          <Routes>
            <Route element={<MainLayout />}>
              <Route path="/nested" element={<h1>Nested page</h1>} />
            </Route>
          </Routes>
        </MemoryRouter>
      </AuthProvider>,
    );
    expect(await screen.findByRole('main')).toHaveTextContent('Nested page');
  });
});
