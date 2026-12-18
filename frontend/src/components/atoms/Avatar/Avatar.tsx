import { initials } from './initials';

export interface AvatarProps {
  /** Full name; the avatar shows its initials. */
  name: string;
  /** Defaults to `md` (40px). */
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const sizeClasses = {
  sm: 'h-8 w-8 text-xs',
  md: 'h-10 w-10 text-sm',
  lg: 'h-16 w-16 text-xl',
};

/** Initials in a soft primary circle. Decorative: put the name in visible text next to it. */
export const Avatar = ({ name, size = 'md', className }: AvatarProps) => (
  <span
    aria-hidden="true"
    className={[
      'inline-flex shrink-0 items-center justify-center rounded-full bg-primary-100 font-semibold text-primary-700',
      sizeClasses[size],
      className,
    ]
      .filter(Boolean)
      .join(' ')}
  >
    {initials(name)}
  </span>
);
