import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider } from '../../context/AuthContext';
import { createApiError } from '../../api/errors';
import { identityService } from '../../services/identityService';
import { clearSession, signInAs } from '../../test-utils/session';
import RegisterPage from './RegisterPage';

function LoginProbe() {
  const state = useLocation().state as { registered?: boolean; email?: string };
  return <h1>Login page {state.registered ? `registered ${state.email}` : ''}</h1>;
}

function renderRegister() {
  render(
    <AuthProvider>
      <MemoryRouter initialEntries={['/register']}>
        <Routes>
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/login" element={<LoginProbe />} />
          <Route path="/" element={<h1>Home</h1>} />
        </Routes>
      </MemoryRouter>
    </AuthProvider>,
  );
}

const textbox = (name: string) => screen.getByRole('textbox', { name });
const passwordInput = () => screen.getByLabelText(/^Password/);
const confirmInput = () => screen.getByLabelText(/^Confirm password/);

async function fillForm(overrides: Partial<Record<string, string>> = {}) {
  const values = {
    firstName: 'Robin',
    lastName: 'Hale',
    email: 'robin.hale@lms.test',
    password: 'Secret123',
    confirmPassword: 'Secret123',
    ...overrides,
  };
  if (values.firstName) await userEvent.type(textbox('First name'), values.firstName);
  if (values.lastName) await userEvent.type(textbox('Last name'), values.lastName);
  if (values.email) await userEvent.type(textbox('Email'), values.email);
  if (values.password) await userEvent.type(passwordInput(), values.password);
  if (values.confirmPassword) await userEvent.type(confirmInput(), values.confirmPassword);
}

const submit = () => userEvent.click(screen.getByRole('button', { name: 'Create account' }));

describe('RegisterPage', () => {
  afterEach(() => {
    clearSession();
    jest.restoreAllMocks();
  });

  test('has the five fields, no role picker and a link back to sign in', () => {
    renderRegister();
    expect(
      screen.getByRole('heading', { level: 1, name: 'Create an account' }),
    ).toBeInTheDocument();
    ['First name', 'Last name', 'Email'].forEach((name) => expect(textbox(name)).toBeRequired());
    expect(passwordInput()).toHaveAttribute('type', 'password');
    expect(confirmInput()).toHaveAttribute('type', 'password');
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login');
  });

  test('shows every validation error on submit without calling the service', async () => {
    const register = jest.spyOn(identityService, 'register');
    renderRegister();
    await submit();
    expect(textbox('First name')).toHaveAccessibleDescription('First name is required');
    expect(textbox('Last name')).toHaveAccessibleDescription('Last name is required');
    expect(textbox('Email')).toHaveAccessibleDescription('Email is required');
    expect(passwordInput()).toHaveAccessibleDescription('Password is required');
    expect(confirmInput()).toHaveAccessibleDescription('Please confirm your password');
    expect(register).not.toHaveBeenCalled();
  });

  test('validates rules inline on blur', async () => {
    renderRegister();
    await userEvent.type(textbox('First name'), 'R');
    await userEvent.tab();
    expect(textbox('First name')).toHaveAccessibleDescription('First name must be 2–50 characters');
    await userEvent.type(passwordInput(), 'abcdefgh');
    await userEvent.tab();
    expect(passwordInput()).toHaveAccessibleDescription(
      'Password must contain at least one letter and one number',
    );
    await userEvent.type(confirmInput(), 'abcdefgX');
    await userEvent.tab();
    expect(confirmInput()).toHaveAccessibleDescription('Passwords do not match');
  });

  test('registers a learner, signs them in with the same password and goes home', async () => {
    const register = jest.spyOn(identityService, 'register');
    const login = jest.spyOn(identityService, 'login');
    renderRegister();
    await fillForm();
    await submit();
    expect(await screen.findByRole('heading', { name: 'Home' })).toBeInTheDocument();
    expect(register).toHaveBeenCalledWith({
      firstName: 'Robin',
      lastName: 'Hale',
      email: 'robin.hale@lms.test',
      password: 'Secret123',
    });
    expect(login).toHaveBeenCalledWith('robin.hale@lms.test', 'Secret123');
  });

  test('if the automatic sign-in fails, goes to /login with the success state', async () => {
    jest
      .spyOn(identityService, 'login')
      .mockRejectedValue(createApiError(503, 'SERVICE_UNAVAILABLE', 'Down', '/auth/login'));
    renderRegister();
    await fillForm();
    await submit();
    expect(
      await screen.findByRole('heading', { name: 'Login page registered robin.hale@lms.test' }),
    ).toBeInTheDocument();
  });

  test('shows 409 on the email field and clears it when the email changes', async () => {
    renderRegister();
    await fillForm({ email: 'learner1@lms.test' });
    await submit();
    expect(await screen.findByText('An account with this email already exists')).toBeVisible();
    expect(textbox('Email')).toHaveAccessibleDescription(
      'An account with this email already exists',
    );
    await userEvent.type(textbox('Email'), 'x');
    expect(textbox('Email')).not.toHaveAttribute('aria-invalid');
  });

  test('maps server field errors onto the fields', async () => {
    jest
      .spyOn(identityService, 'register')
      .mockRejectedValue(
        createApiError(400, 'VALIDATION_FAILED', 'Invalid', '/x', { lastName: 'Too rude' }),
      );
    renderRegister();
    await fillForm();
    await submit();
    expect(await screen.findByText('Too rude')).toBeVisible();
  });

  test('shows "Can\'t reach the server" in an alert (empty fieldErrors are not field errors)', async () => {
    const message = "Can't reach the server. Check that the backend is running and try again.";
    jest
      .spyOn(identityService, 'register')
      .mockRejectedValue({ ...createApiError(0, 'NETWORK_ERROR', message, '/x'), fieldErrors: {} });
    renderRegister();
    await fillForm();
    await submit();
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
  });

  test('a 400 with field errors for other fields only falls back to the alert, with its reference', async () => {
    jest.spyOn(identityService, 'register').mockRejectedValue({
      ...createApiError(400, 'VALIDATION_FAILED', 'Please fix the highlighted fields', '/x', {
        role: 'Unexpected',
      }),
      traceId: 'ref-42',
    });
    renderRegister();
    await fillForm();
    await submit();
    expect(await screen.findByRole('alert')).toHaveTextContent('Please fix the highlighted fields');
    expect(screen.getByText('ref-42')).toBeInTheDocument();
  });

  test('shows other failures in an alert', async () => {
    jest.spyOn(identityService, 'register').mockRejectedValue(new Error('offline'));
    renderRegister();
    await fillForm();
    await submit();
    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong');
  });

  test('disables the button while creating the account', async () => {
    jest.spyOn(identityService, 'register').mockReturnValue(new Promise(() => {}));
    renderRegister();
    await fillForm();
    await submit();
    expect(screen.getByRole('button', { name: /Creating account/ })).toBeDisabled();
  });

  test('sends a signed-in user home', async () => {
    signInAs('LEARNER');
    renderRegister();
    expect(await screen.findByRole('heading', { name: 'Home' })).toBeInTheDocument();
  });
});
