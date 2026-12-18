import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AuthLayout } from './AuthLayout';

describe('AuthLayout', () => {
  test('renders the app name and its children in a card, without navigation', () => {
    render(
      <AuthLayout>
        <h1>Sign in</h1>
      </AuthLayout>,
    );
    const main = screen.getByRole('main');
    expect(main).toHaveTextContent('LMS');
    expect(main).toHaveClass('bg-page');
    expect(screen.getByRole('heading', { name: 'Sign in' }).parentElement).toHaveClass(
      'rounded-card',
    );
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
  });

  test('renders nested routes through <Outlet /> when given no children', () => {
    render(
      <MemoryRouter initialEntries={['/login']}>
        <Routes>
          <Route element={<AuthLayout />}>
            <Route path="/login" element={<h1>Login form</h1>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByRole('heading', { name: 'Login form' })).toBeInTheDocument();
  });
});
