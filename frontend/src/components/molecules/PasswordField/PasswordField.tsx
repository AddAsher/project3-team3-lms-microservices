import { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { FormField } from '../FormField/FormField';
import type { FormFieldProps } from '../FormField/FormField';

export type PasswordFieldProps = Omit<FormFieldProps, 'type' | 'trailing'>;

/** FormField for passwords with a show/hide toggle button. */
export const PasswordField = ({ label, ...props }: PasswordFieldProps) => {
  const [visible, setVisible] = useState(false);
  const Icon = visible ? EyeOff : Eye;

  return (
    <FormField
      label={label}
      type={visible ? 'text' : 'password'}
      trailing={
        <button
          type="button"
          aria-label={`${visible ? 'Hide' : 'Show'} ${label.toLowerCase()}`}
          aria-pressed={visible}
          onClick={() => setVisible((shown) => !shown)}
          className="rounded p-1 text-gray-400 hover:text-gray-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400"
        >
          <Icon aria-hidden="true" className="h-4 w-4" />
        </button>
      }
      {...props}
    />
  );
};
