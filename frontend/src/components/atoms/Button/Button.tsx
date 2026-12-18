import type { ComponentProps } from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps extends ComponentProps<'button'> {
  /** Visual style. Defaults to `primary`. */
  variant?: ButtonVariant;
  /** Padding / font size. Defaults to `md`. */
  size?: ButtonSize;
}

const base =
  'inline-flex items-center justify-center gap-2 rounded-md font-medium transition-colors ' +
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400 ' +
  'focus-visible:ring-offset-2 disabled:cursor-not-allowed';

const variantClasses: Record<ButtonVariant, string> = {
  primary:
    'bg-primary-600 text-white shadow-sm hover:bg-primary-700 active:bg-primary-800 ' +
    'disabled:bg-primary-300',
  secondary:
    'border border-gray-300 bg-surface text-gray-800 hover:bg-gray-50 ' +
    'disabled:opacity-50 disabled:hover:bg-surface',
  danger: 'bg-red-600 text-white hover:bg-red-700 disabled:opacity-50 disabled:hover:bg-red-600',
  ghost:
    'bg-transparent text-gray-700 hover:bg-gray-100 disabled:opacity-50 ' +
    'disabled:hover:bg-transparent',
};

const sizeClasses: Record<ButtonSize, string> = {
  sm: 'px-2.5 py-1 text-sm',
  md: 'px-4 py-2 text-sm',
  lg: 'px-5 py-2.5 text-base',
};

export const Button = ({
  children,
  type = 'button',
  variant = 'primary',
  size = 'md',
  className,
  ...props
}: ButtonProps) => (
  <button
    type={type}
    className={[base, variantClasses[variant], sizeClasses[size], className]
      .filter(Boolean)
      .join(' ')}
    {...props}
  >
    {children}
  </button>
);
