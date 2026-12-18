import { useState } from 'react';
import {
  Alert,
  Avatar,
  Badge,
  Button,
  Card,
  ErrorReference,
  RoleBadge,
  Spinner,
} from '../../components/atoms';
import { FormField, PasswordField } from '../../components/molecules';
import { sortRoles } from '../../auth/roles';
import { useAuth } from '../../context/AuthContext';
import { useForm } from '../../hooks/useForm';
import { identityService } from '../../services/identityService';
import type { User } from '../../types/auth';
import { errorNotice, formFieldErrors } from './authMessages';
import type { ErrorNotice } from './authMessages';
import { validatePasswordChange, validateProfileName } from './validation';

interface FormStatus extends ErrorNotice {
  ok: boolean;
}

/** Success or error Alert for a form, with the error's "Reference: …" under it. */
function StatusAlert({ status }: { status: FormStatus | null }) {
  if (!status) return null;
  return (
    <div>
      <Alert variant={status.ok ? 'success' : 'error'}>{status.message}</Alert>
      <ErrorReference traceId={status.traceId} />
    </div>
  );
}

const memberSince = (iso: string) =>
  new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(iso));

const lastSignIn = (iso: string) =>
  new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(iso),
  );

function SubmitButton({
  busy,
  label,
  busyLabel,
}: {
  busy: boolean;
  label: string;
  busyLabel: string;
}) {
  return (
    <Button type="submit" disabled={busy}>
      {busy ? (
        <>
          <Spinner size="sm" inverse label={busyLabel} />
          <span aria-hidden="true">{busyLabel}</span>
        </>
      ) : (
        label
      )}
    </Button>
  );
}

function EditNameForm({ user, onSaved }: { user: User; onSaved: (user: User) => void }) {
  const form = useForm({ firstName: user.firstName, lastName: user.lastName }, validateProfileName);
  const [status, setStatus] = useState<FormStatus | null>(null);

  const onSubmit = form.handleSubmit(async (values) => {
    setStatus(null);
    try {
      const updated = await identityService.updateProfile(values);
      onSaved(updated);
      form.reset({ firstName: updated.firstName, lastName: updated.lastName });
      setStatus({ ok: true, message: 'Your name was updated.' });
    } catch (error) {
      const fieldErrors = formFieldErrors(error, ['firstName', 'lastName'] as const);
      if (fieldErrors) form.setServerErrors(fieldErrors);
      else setStatus({ ok: false, ...errorNotice(error) });
    }
  });

  return (
    <Card title="Edit name">
      <form onSubmit={onSubmit} noValidate className="space-y-4" aria-label="Edit name">
        <StatusAlert status={status} />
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
        <SubmitButton busy={form.submitting} label="Save name" busyLabel="Saving…" />
      </form>
    </Card>
  );
}

const emptyPasswords = { currentPassword: '', newPassword: '', confirmPassword: '' };

function ChangePasswordForm() {
  const form = useForm(emptyPasswords, validatePasswordChange);
  const [status, setStatus] = useState<FormStatus | null>(null);

  const onSubmit = form.handleSubmit(async ({ currentPassword, newPassword }) => {
    setStatus(null);
    try {
      await identityService.changePassword({ currentPassword, newPassword });
      form.reset();
      setStatus({
        ok: true,
        message: 'Your password was changed. Your other sessions were signed out.',
      });
    } catch (error) {
      // 400 INVALID_CURRENT_PASSWORD → currentPassword; unchanged/weak password → newPassword.
      // A 401 is not a field error: the session is gone and the app logs out by itself.
      const fieldErrors = formFieldErrors(error, ['currentPassword', 'newPassword'] as const);
      if (fieldErrors) form.setServerErrors(fieldErrors);
      else setStatus({ ok: false, ...errorNotice(error) });
    }
  });

  return (
    <Card title="Change password">
      <form onSubmit={onSubmit} noValidate className="space-y-4" aria-label="Change password">
        <StatusAlert status={status} />
        <PasswordField
          label="Current password"
          autoComplete="current-password"
          required
          {...form.field('currentPassword')}
        />
        <PasswordField
          label="New password"
          autoComplete="new-password"
          required
          {...form.field('newPassword')}
        />
        <PasswordField
          label="Confirm new password"
          autoComplete="new-password"
          required
          {...form.field('confirmPassword')}
        />
        <SubmitButton busy={form.submitting} label="Change password" busyLabel="Changing…" />
      </form>
    </Card>
  );
}

/** /profile — any signed-in user: view details, edit name, change password. */
export default function ProfilePage() {
  const { user, updateUser } = useAuth();

  if (!user) return null;

  const fullName = `${user.firstName} ${user.lastName}`;

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold text-gray-900">My profile</h1>
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="h-fit text-center">
          <Avatar name={fullName} size="lg" className="mx-auto" />
          <p className="mt-3 text-lg font-semibold text-gray-900">{fullName}</p>
          <p className="text-sm break-all text-gray-600">{user.email}</p>
          <div className="mt-3 flex justify-center gap-2">
            {sortRoles(user.roles).map((role) => (
              <RoleBadge key={role} role={role} />
            ))}
            <Badge variant={user.status === 'ACTIVE' ? 'green' : 'red'}>
              {user.status === 'ACTIVE' ? 'Active' : 'Inactive'}
            </Badge>
          </div>
          <p className="mt-4 text-xs text-gray-400">Member since {memberSince(user.createdAt)}</p>
          {user.lastLoginAt && (
            <p className="mt-1 text-xs text-gray-400">
              Last sign-in {lastSignIn(user.lastLoginAt)}
            </p>
          )}
        </Card>
        <div className="space-y-6 lg:col-span-2">
          <EditNameForm key={user.id} user={user} onSaved={updateUser} />
          <ChangePasswordForm />
        </div>
      </div>
    </div>
  );
}
