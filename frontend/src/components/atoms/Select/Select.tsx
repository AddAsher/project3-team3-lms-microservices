import type { ComponentProps } from 'react';

export type SelectProps = ComponentProps<'select'>;

/** Native <select> styled like Input. Pair with a <Label> or aria-label. */
export const Select = ({ className, children, ...props }: SelectProps) => (
  <select
    className={[
      'block rounded-md border border-gray-300 bg-surface px-3 py-2 text-sm text-gray-900 shadow-sm',
      'focus:border-primary-400 focus:ring-2 focus:ring-primary-400 focus:outline-none',
      'disabled:cursor-not-allowed disabled:bg-gray-100 disabled:text-gray-400',
      className,
    ]
      .filter(Boolean)
      .join(' ')}
    {...props}
  >
    {children}
  </select>
);
