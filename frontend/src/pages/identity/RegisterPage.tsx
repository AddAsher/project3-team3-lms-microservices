import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { Alert, Button, ErrorReference, Spinner } from '../../components/atoms';
import { FormField, PasswordField } from '../../components/molecules';
import { useAuth } from '../../context/AuthContext';
import { useForm } from '../../hooks/useForm';
import { isApiError } from '../../services/apiError';
import { identityService } from '../../services/identityService';
import type { ErrorNotice, LoginLocationState } from './authMessages';
import { errorNotice, formFieldErrors } from './authMessages';
import { validateRegistration } from './validation';
import type { RegistrationValues } from './validation';

const linkClass = 'font-medium text-primary-600 hover:text-primary-700 hover:underline';

const emptyForm: RegistrationValues = {
  firstName: '',
  lastName: '',
  email: '',
  password: '',
  confirmPassword: '',
};

/** Fields the backend can report errors for (confirmPassword is checked here only). */
const registrationFields = ['firstName', 'lastName', 'email', 'password'] as const;

/** Public sign-up. New accounts are always LEARNERs; admins change roles in user management. */
export default function RegisterPage() {
  const { isAuthenticated } = useAuth();
  const navigate = useNavigate();
  const form = useForm(emptyForm, validateRegistration);
  const [serverError, setServerError] = useState<ErrorNotice | null>(null);

  if (isAuthenticated) return <Navigate to="/" replace />;

  const onSubmit = form.handleSubmit(async ({ firstName, lastName, email, password }) => {
    setServerError(null);
    try {
      const user = await identityService.register({ firstName, lastName, email, password });
      const state: LoginLocationState = { registered: true, email: user.email };
      navigate('/login', { state });
    } catch (error) {
      const fieldErrors = formFieldErrors(error, registrationFields);
      if (isApiError(error) && error.status === 409) {
        form.setServerErrors({ email: 'An account with this email already exists' });
      } else if (fieldErrors) {
        form.setServerErrors(fieldErrors);
      } else {
        // e.g. NETWORK_ERROR: "Can't reach the server…"
        setServerError(errorNotice(error));
      }
    }
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-gray-900">Create an account</h1>
        <p className="mt-1 text-sm text-gray-600">
          Sign up as a learner. An admin can give you another role later.
        </p>
      </div>

      {serverError && (
        <div>
          <Alert variant="error">{serverError.message}</Alert>
          <ErrorReference traceId={serverError.traceId} />
        </div>
      )}

      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            label="First name"
            autoComplete="given-name"
            required
            {...form.field('firstName')}
          />
          <FormField
            label="Last name"
            autoComplete="family-name"
            required
            {...form.field('lastName')}
          />
        </div>
        <FormField
          label="Email"
          type="email"
          autoComplete="email"
          required
          {...form.field('email')}
        />
        <PasswordField
          label="Password"
          autoComplete="new-password"
          required
          {...form.field('password')}
        />
        <p className="-mt-2 text-xs text-gray-400">
          At least 8 characters, with a letter and a number.
        </p>
        <PasswordField
          label="Confirm password"
          autoComplete="new-password"
          required
          {...form.field('confirmPassword')}
        />
        <Button type="submit" size="lg" className="w-full" disabled={form.submitting}>
          {form.submitting ? (
            <>
              <Spinner size="sm" inverse label="Creating account…" />
              <span aria-hidden="true">Creating account…</span>
            </>
          ) : (
            'Create account'
          )}
        </Button>
      </form>

      <p className="text-center text-sm text-gray-600">
        Already have an account?{' '}
        <Link to="/login" className={linkClass}>
          Sign in
        </Link>
      </p>
    </div>
  );
}
