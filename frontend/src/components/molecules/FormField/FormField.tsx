import { useId } from 'react';
import type { ReactNode } from 'react';
import { Input, Label } from '../../atoms';
import type { InputProps } from '../../atoms';

export interface FormFieldProps extends Omit<InputProps, 'hasError'> {
  /** Visible label text. */
  label: string;
  /** Error message; when set, the input is marked invalid and described by it. */
  error?: string;
  /** Optional control shown inside the input on the right (e.g. PasswordField's show/hide). */
  trailing?: ReactNode;
}

export const FormField = ({
  label,
  error,
  id,
  required,
  className,
  trailing,
  ...inputProps
}: FormFieldProps) => {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const errorId = `${inputId}-error`;

  const input = (
    <Input
      id={inputId}
      required={required}
      hasError={Boolean(error)}
      aria-invalid={error ? true : undefined}
      aria-describedby={error ? errorId : undefined}
      className={trailing ? 'pr-10' : undefined}
      {...inputProps}
    />
  );

  return (
    <div className={['space-y-1', className].filter(Boolean).join(' ')}>
      <Label htmlFor={inputId} required={required}>
        {label}
      </Label>
      {trailing ? (
        <div className="relative">
          {input}
          <div className="absolute inset-y-0 right-0 flex items-center pr-2">{trailing}</div>
        </div>
      ) : (
        input
      )}
      {error && (
        <p id={errorId} className="text-sm text-red-600">
          {error}
        </p>
      )}
    </div>
  );
};
