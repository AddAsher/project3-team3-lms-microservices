import type { LabelHTMLAttributes } from 'react';

export interface LabelProps extends LabelHTMLAttributes<HTMLLabelElement> {
  /** Shows a red asterisk. Also set `required` on the input itself. */
  required?: boolean;
}

export const Label = ({ required = false, className, children, ...props }: LabelProps) => (
  <label
    className={['block text-sm font-medium text-gray-700', className].filter(Boolean).join(' ')}
    {...props}
  >
    {children}
    {required && (
      <span className="ml-0.5 text-red-600" aria-hidden="true">
        *
      </span>
    )}
  </label>
);
