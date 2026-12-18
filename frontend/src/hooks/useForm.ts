import { useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';

export type FormErrors<Values> = Partial<Record<keyof Values, string>>;

/**
 * Small form helper used by the identity pages:
 * - client errors from `validate` show after a field is blurred or after the first submit,
 * - server errors (e.g. 409 on email) can be set per field and clear when that field changes,
 * - `submitting` is true while the submit handler runs.
 */
export function useForm<Values extends { [Field in keyof Values]: string }>(
  initialValues: Values,
  validate: (values: Values) => FormErrors<Values>,
) {
  const [values, setValues] = useState(initialValues);
  const [touched, setTouched] = useState<Partial<Record<keyof Values, boolean>>>({});
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [serverErrors, setServerErrors] = useState<FormErrors<Values>>({});

  const errors = validate(values);

  const fieldError = (field: keyof Values): string | undefined =>
    serverErrors[field] ?? (submitted || touched[field] ? errors[field] : undefined);

  /** Spread onto a FormField / PasswordField: name, value, onChange, onBlur, error. */
  const field = (name: keyof Values & string) => ({
    name,
    value: values[name],
    error: fieldError(name),
    onChange: (event: ChangeEvent<HTMLInputElement>) => {
      const { value } = event.target;
      setValues((current) => ({ ...current, [name]: value }));
      setServerErrors((current) => ({ ...current, [name]: undefined }));
    },
    onBlur: () => setTouched((current) => ({ ...current, [name]: true })),
  });

  /** Wraps a submit handler: validates first, and only calls `onValid` when there are no errors. */
  const handleSubmit =
    (onValid: (values: Values) => Promise<void> | void) => async (event: FormEvent) => {
      event.preventDefault();
      setSubmitted(true);
      if (Object.keys(errors).length > 0) return;
      setSubmitting(true);
      try {
        await onValid(values);
      } finally {
        setSubmitting(false);
      }
    };

  const reset = (nextValues: Values = initialValues) => {
    setValues(nextValues);
    setTouched({});
    setSubmitted(false);
    setServerErrors({});
  };

  return { values, setValues, errors, field, handleSubmit, submitting, setServerErrors, reset };
}
