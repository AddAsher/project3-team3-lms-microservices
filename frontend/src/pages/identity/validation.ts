/*
 * Form rules shared by the identity pages (login, register, profile). Pure functions, so they're
 * easy to unit-test and the backend's rules (Sprint 2) can be mirrored here 1:1.
 * Each validator returns an error message, or undefined when the value is fine.
 */
export type FieldErrors<Field extends string> = Partial<Record<Field, string>>;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const NAME_MIN = 2;
const NAME_MAX = 50;
const PASSWORD_MIN = 8;

export function validateEmail(email: string): string | undefined {
  const value = email.trim();
  if (!value) return 'Email is required';
  if (!EMAIL_PATTERN.test(value)) return 'Enter a valid email address';
  return undefined;
}

/** `label` is the field's visible label, e.g. "First name". */
export function validateName(name: string, label: string): string | undefined {
  const value = name.trim();
  if (!value) return `${label} is required`;
  if (value.length < NAME_MIN || value.length > NAME_MAX) {
    return `${label} must be ${NAME_MIN}–${NAME_MAX} characters`;
  }
  return undefined;
}

export function validatePassword(password: string): string | undefined {
  if (!password) return 'Password is required';
  if (password.length < PASSWORD_MIN) return `Password must be at least ${PASSWORD_MIN} characters`;
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    return 'Password must contain at least one letter and one number';
  }
  return undefined;
}

export function validateConfirmPassword(password: string, confirm: string): string | undefined {
  if (!confirm) return 'Please confirm your password';
  if (confirm !== password) return 'Passwords do not match';
  return undefined;
}

/** Drops fields without an error, so `{}` means "valid". */
function collect<Field extends string>(
  errors: Record<Field, string | undefined>,
): FieldErrors<Field> {
  return Object.fromEntries(
    Object.entries(errors).filter(([, message]) => message !== undefined),
  ) as FieldErrors<Field>;
}

export function hasErrors(errors: FieldErrors<string>): boolean {
  return Object.keys(errors).length > 0;
}

export interface LoginValues {
  email: string;
  password: string;
}

/** Login only checks presence and email format — never reveal password rules here. */
export function validateLogin({ email, password }: LoginValues): FieldErrors<keyof LoginValues> {
  return collect({
    email: validateEmail(email),
    password: password ? undefined : 'Password is required',
  });
}

export interface RegistrationValues {
  firstName: string;
  lastName: string;
  email: string;
  password: string;
  confirmPassword: string;
}

export function validateRegistration(
  values: RegistrationValues,
): FieldErrors<keyof RegistrationValues> {
  return collect({
    firstName: validateName(values.firstName, 'First name'),
    lastName: validateName(values.lastName, 'Last name'),
    email: validateEmail(values.email),
    password: validatePassword(values.password),
    confirmPassword: validateConfirmPassword(values.password, values.confirmPassword),
  });
}

export interface ProfileNameValues {
  firstName: string;
  lastName: string;
}

export function validateProfileName({
  firstName,
  lastName,
}: ProfileNameValues): FieldErrors<keyof ProfileNameValues> {
  return collect({
    firstName: validateName(firstName, 'First name'),
    lastName: validateName(lastName, 'Last name'),
  });
}

export interface PasswordChangeValues {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
}

export function validatePasswordChange({
  currentPassword,
  newPassword,
  confirmPassword,
}: PasswordChangeValues): FieldErrors<keyof PasswordChangeValues> {
  return collect({
    currentPassword: currentPassword ? undefined : 'Current password is required',
    newPassword:
      validatePassword(newPassword) ??
      (newPassword === currentPassword
        ? 'New password must be different from the current one'
        : undefined),
    confirmPassword: validateConfirmPassword(newPassword, confirmPassword),
  });
}
