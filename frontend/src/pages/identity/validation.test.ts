// TDD (Task 12): written before validation.ts was implemented.
import {
  hasErrors,
  validateConfirmPassword,
  validateEmail,
  validateLogin,
  validateName,
  validatePassword,
  validatePasswordChange,
  validateProfileName,
  validateRegistration,
} from './validation';

describe('validateEmail', () => {
  test.each(['learner1@lms.test', '  a.b+c@school.example.org  ', 'X@Y.IO'])(
    'accepts %j',
    (email) => {
      expect(validateEmail(email)).toBeUndefined();
    },
  );

  test.each(['', '   '])('requires an email (%j)', (email) => {
    expect(validateEmail(email)).toBe('Email is required');
  });

  test.each(['learner1', 'learner1@', '@lms.test', 'a@b', 'a b@lms.test', 'a@@lms.test'])(
    'rejects the malformed email %j',
    (email) => {
      expect(validateEmail(email)).toBe('Enter a valid email address');
    },
  );
});

describe('validateName', () => {
  test.each(['Al', 'Elena', ' Jo ', 'x'.repeat(50)])('accepts %j', (name) => {
    expect(validateName(name, 'First name')).toBeUndefined();
  });

  test('requires a name, using the field label', () => {
    expect(validateName('  ', 'Last name')).toBe('Last name is required');
  });

  test.each(['A', ' B ', 'x'.repeat(51)])('rejects %j (must be 2–50 characters)', (name) => {
    expect(validateName(name, 'First name')).toBe('First name must be 2–50 characters');
  });
});

describe('validatePassword', () => {
  test.each(['Password123!', 'abcdefg1', '1234567a'])('accepts %j', (password) => {
    expect(validatePassword(password)).toBeUndefined();
  });

  test('requires a password', () => {
    expect(validatePassword('')).toBe('Password is required');
  });

  test('needs at least 8 characters', () => {
    expect(validatePassword('abc123')).toBe('Password must be at least 8 characters');
  });

  test.each(['abcdefgh', '12345678', '!!!!!!!!'])(
    'needs at least one letter and one number (%j)',
    (password) => {
      expect(validatePassword(password)).toBe(
        'Password must contain at least one letter and one number',
      );
    },
  );
});

describe('validateConfirmPassword', () => {
  test('accepts a matching confirmation', () => {
    expect(validateConfirmPassword('Password123!', 'Password123!')).toBeUndefined();
  });

  test('requires the confirmation', () => {
    expect(validateConfirmPassword('Password123!', '')).toBe('Please confirm your password');
  });

  test('must match exactly', () => {
    expect(validateConfirmPassword('Password123!', 'password123!')).toBe('Passwords do not match');
  });
});

describe('validateRegistration', () => {
  const valid = {
    firstName: 'Robin',
    lastName: 'Hale',
    email: 'robin.hale@lms.test',
    password: 'Secret123',
    confirmPassword: 'Secret123',
  };

  test('returns no errors for valid input', () => {
    expect(validateRegistration(valid)).toEqual({});
    expect(hasErrors(validateRegistration(valid))).toBe(false);
  });

  test('returns one message per invalid field', () => {
    const errors = validateRegistration({
      firstName: 'R',
      lastName: '',
      email: 'robin',
      password: 'short',
      confirmPassword: 'other',
    });
    expect(errors).toEqual({
      firstName: 'First name must be 2–50 characters',
      lastName: 'Last name is required',
      email: 'Enter a valid email address',
      password: 'Password must be at least 8 characters',
      confirmPassword: 'Passwords do not match',
    });
    expect(hasErrors(errors)).toBe(true);
  });
});

describe('validateLogin', () => {
  test('only checks that both fields are filled and the email is well-formed', () => {
    expect(validateLogin({ email: 'learner1@lms.test', password: 'x' })).toEqual({});
    expect(validateLogin({ email: '', password: '' })).toEqual({
      email: 'Email is required',
      password: 'Password is required',
    });
    expect(validateLogin({ email: 'nope', password: 'x' })).toEqual({
      email: 'Enter a valid email address',
    });
  });
});

describe('validateProfileName', () => {
  test('uses the same name rules as registration', () => {
    expect(validateProfileName({ firstName: 'Elena', lastName: 'Novak' })).toEqual({});
    expect(validateProfileName({ firstName: '', lastName: 'N' })).toEqual({
      firstName: 'First name is required',
      lastName: 'Last name must be 2–50 characters',
    });
  });
});

describe('validatePasswordChange', () => {
  test('accepts a valid new password that differs from the current one', () => {
    expect(
      validatePasswordChange({
        currentPassword: 'Password123!',
        newPassword: 'NewPass456',
        confirmPassword: 'NewPass456',
      }),
    ).toEqual({});
  });

  test('requires every field and applies the password rules', () => {
    expect(
      validatePasswordChange({ currentPassword: '', newPassword: 'abc', confirmPassword: '' }),
    ).toEqual({
      currentPassword: 'Current password is required',
      newPassword: 'Password must be at least 8 characters',
      confirmPassword: 'Please confirm your password',
    });
  });

  test('the new password must differ from the current one', () => {
    expect(
      validatePasswordChange({
        currentPassword: 'Password123!',
        newPassword: 'Password123!',
        confirmPassword: 'Password123!',
      }),
    ).toEqual({ newPassword: 'New password must be different from the current one' });
  });
});
