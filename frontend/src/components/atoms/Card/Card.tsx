import type { HTMLAttributes, ReactNode } from 'react';

export interface CardProps extends Omit<HTMLAttributes<HTMLDivElement>, 'title'> {
  /** Optional heading shown at the top of the card. */
  title?: ReactNode;
}

export const Card = ({ title, className, children, ...props }: CardProps) => (
  <div
    className={['rounded-card bg-surface p-6 shadow-card', className].filter(Boolean).join(' ')}
    {...props}
  >
    {title && <h2 className="mb-4 text-lg font-semibold text-gray-900">{title}</h2>}
    {children}
  </div>
);
