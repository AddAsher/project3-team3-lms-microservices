import type { ComponentProps } from 'react';

export interface InputProps extends ComponentProps<'input'> {
  /** Shows a red border (pair with `aria-invalid`, which FormField sets for you). */
  hasError?: boolean;
}

export const Input = ({ hasError = false, className, ...props }: InputProps) => (
  <input
    className={[
      'block w-full rounded-md border bg-surface px-3 py-2 text-sm text-gray-900 shadow-sm',
      'placeholder:text-gray-400 focus:outline-none focus:ring-2',
      'disabled:cursor-not-allowed disabled:bg-gray-100',
      hasError
        ? 'border-red-500 focus:border-red-500 focus:ring-red-200'
        : 'border-gray-300 focus:border-primary-400 focus:ring-primary-400',
      className,
    ]
      .filter(Boolean)
      .join(' ')}
    {...props}
  />
);
