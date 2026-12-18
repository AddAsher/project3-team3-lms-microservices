import { useState } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { Alert, Button, ErrorReference, Spinner } from '../../components/atoms';
import { FormField, PasswordField } from '../../components/molecules';
import { useAuth } from '../../context/AuthContext';
import { useForm } from '../../hooks/useForm';
import { DEMO_ACCOUNTS } from '../../mocks/identity';
import { isRoleAllowed } from '../../routes/access';
import { IS_DEV } from '../../services/env';
import { errorNotice, loginErrorMessage } from './authMessages';
import type { ErrorNotice, LoginLocationState } from './authMessages';
import { validateLogin } from './validation';

const linkClass = 'font-medium text-primary-600 hover:text-primary-700 hover:underline';

export default function LoginPage() {
  const { login, user, isAuthenticated, isInitializing, sessionExpired, sessionEndReason } =
    useAuth();
  const location = useLocation();
  const state = (location.state ?? {}) as LoginLocationState;

  const form = useForm({ email: state.email ?? '', password: '' }, validateLogin);
  const [serverError, setServerError] = useState<ErrorNotice | null>(null);

  if (isInitializing) {
    return (
      <div className="flex justify-center py-6">
        <Spinner label="Restoring your session…" />
      </div>
    );
  }
  // Already signed in (or just signed in): back to the remembered page only if this user's role
  // may open it (the same rule as ProtectedRoute); otherwise the dashboard, never /unauthorized.
  if (isAuthenticated) {
    const { from } = state;
    const target =
      from && isRoleAllowed(user?.roles, state.roles)
        ? `${from.pathname}${from.search ?? ''}${from.hash ?? ''}`
        : '/';
    return <Navigate to={target} replace />;
  }

  const onSubmit = form.handleSubmit(async ({ email, password }) => {
    setServerError(null);
    try {
      await login(email, password);
    } catch (error) {
      setServerError(errorNotice(error, loginErrorMessage(error)));
    }
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-gray-900">Sign in</h1>
        <p className="mt-1 text-sm text-gray-600">Welcome back! Please sign in to continue.</p>
      </div>

      {state.registered && <Alert variant="success">Account created — please log in.</Alert>}
      {sessionEndReason === 'revoked' ? (
        <Alert variant="info">Your access was changed. Please sign in again.</Alert>
      ) : (
        sessionExpired && (
          <Alert variant="warning">Your session expired. Please sign in again.</Alert>
        )
      )}
      {serverError && (
        <div>
          <Alert variant="error">{serverError.message}</Alert>
          <ErrorReference traceId={serverError.traceId} />
        </div>
      )}

      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <FormField
          label="Email"
          type="email"
          autoComplete="username"
          required
          {...form.field('email')}
        />
        <PasswordField
          label="Password"
          autoComplete="current-password"
          required
          {...form.field('password')}
        />
        <Button type="submit" size="lg" className="w-full" disabled={form.submitting}>
          {form.submitting ? (
            <>
              <Spinner size="sm" inverse label="Signing in…" />
              <span aria-hidden="true">Signing in…</span>
            </>
          ) : (
            'Sign in'
          )}
        </Button>
      </form>

      <p className="text-center text-sm text-gray-600">
        New here?{' '}
        <Link to="/register" className={linkClass}>
          Create an account
        </Link>
      </p>

      {/* Dev server only (never in a build): the seed users of docs/SEED_USERS.md. */}
      {IS_DEV && (
        <section
          aria-labelledby="demo-accounts-heading"
          className="rounded-md border border-dashed border-amber-400 bg-amber-50 p-4"
        >
          <h2 id="demo-accounts-heading" className="text-sm font-semibold text-amber-800">
            Demo accounts (dev only)
          </h2>
          <p className="mt-1 text-xs text-amber-800">
            Fills the form — press Sign in to log in. Demo password: {DEMO_ACCOUNTS[0].password}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {DEMO_ACCOUNTS.map((account) => (
              <Button
                key={account.role}
                variant="secondary"
                size="sm"
                aria-label={`Use the ${account.label} demo account`}
                onClick={() => {
                  setServerError(null);
                  form.reset({ email: account.email, password: account.password });
                }}
              >
                {account.label}
              </Button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
