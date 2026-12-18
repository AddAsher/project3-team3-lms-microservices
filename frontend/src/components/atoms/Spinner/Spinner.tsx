export interface SpinnerProps {
  /** Text read by screen readers. Defaults to "Loading…". */
  label?: string;
  /** `sm` fits inside a button. Defaults to `md`. */
  size?: 'sm' | 'md';
  /** White ring for use on a coloured background (e.g. a primary button). */
  inverse?: boolean;
  className?: string;
}

export const Spinner = ({
  label = 'Loading…',
  size = 'md',
  inverse = false,
  className,
}: SpinnerProps) => (
  <div role="status" className={['inline-flex items-center', className].filter(Boolean).join(' ')}>
    <span
      aria-hidden="true"
      className={[
        'animate-spin rounded-full border-2',
        size === 'sm' ? 'h-4 w-4' : 'h-6 w-6',
        inverse ? 'border-white/40 border-t-white' : 'border-gray-300 border-t-primary-600',
      ].join(' ')}
    />
    <span className="sr-only">{label}</span>
  </div>
);
