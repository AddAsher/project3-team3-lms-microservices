import type { HTMLAttributes } from 'react';

export type AlertVariant = 'info' | 'success' | 'warning' | 'error';

export interface AlertProps extends HTMLAttributes<HTMLDivElement> {
  /** Colour scheme (status colours from index.css). Defaults to `info`. */
  variant?: AlertVariant;
}

const variantClasses: Record<AlertVariant, string> = {
  info: 'border-sky-200 bg-sky-50 text-sky-800',
  success: 'border-green-200 bg-green-50 text-green-800',
  warning: 'border-amber-200 bg-amber-50 text-amber-800',
  error: 'border-red-200 bg-red-50 text-red-800',
};

export const Alert = ({ variant = 'info', className, children, ...props }: AlertProps) => (
  <div
    role="alert"
    className={['rounded-md border px-4 py-3 text-sm', variantClasses[variant], className]
      .filter(Boolean)
      .join(' ')}
    {...props}
  >
    {children}
  </div>
);
