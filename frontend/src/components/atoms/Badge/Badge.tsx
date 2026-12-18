import type { HTMLAttributes } from 'react';

/**
 * `blue` / `purple` exist only for the documented role-badge exceptions (TRAINER / ADMIN);
 * `yellow` is kept for backward compatibility and renders the same as `amber`.
 */
export type BadgeVariant =
  'gray' | 'primary' | 'green' | 'amber' | 'yellow' | 'red' | 'sky' | 'blue' | 'purple';

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  /** Colour, e.g. for a role or course status. Defaults to `gray`. */
  variant?: BadgeVariant;
}

const variantClasses: Record<BadgeVariant, string> = {
  gray: 'bg-gray-100 text-gray-700',
  primary: 'bg-primary-100 text-primary-700',
  green: 'bg-green-100 text-green-700',
  amber: 'bg-amber-100 text-amber-700',
  yellow: 'bg-amber-100 text-amber-700',
  red: 'bg-red-100 text-red-700',
  sky: 'bg-sky-100 text-sky-700',
  blue: 'bg-blue-100 text-blue-700',
  purple: 'bg-purple-100 text-purple-700',
};

export const Badge = ({ variant = 'gray', className, children, ...props }: BadgeProps) => (
  <span
    className={[
      'inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium',
      variantClasses[variant],
      className,
    ]
      .filter(Boolean)
      .join(' ')}
    {...props}
  >
    {children}
  </span>
);
