import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Card } from '../../atoms';

export type StatCardTone = 'primary' | 'green' | 'amber' | 'sky';

export interface StatCardProps {
  /** A `lucide-react` icon component, e.g. `Users`. Decorative (hidden from screen readers). */
  icon: LucideIcon;
  /** Short caption above the value, e.g. "Total users". */
  label: string;
  /** The big number or text. */
  value: ReactNode;
  /** Optional small line under the value, e.g. "2 inactive". */
  subText?: ReactNode;
  /** Colour of the icon circle. Defaults to `primary`. */
  tone?: StatCardTone;
  className?: string;
}

const toneClasses: Record<StatCardTone, string> = {
  primary: 'bg-primary-100 text-primary-600',
  green: 'bg-green-100 text-green-600',
  amber: 'bg-amber-100 text-amber-600',
  sky: 'bg-sky-100 text-sky-600',
};

/** Dashboard tile: tinted icon circle, label, big value, optional sub-text. */
export const StatCard = ({
  icon: Icon,
  label,
  value,
  subText,
  tone = 'primary',
  className,
}: StatCardProps) => (
  <Card className={['flex items-center gap-4', className].filter(Boolean).join(' ')}>
    <span
      data-testid="stat-card-icon"
      className={[
        'flex h-12 w-12 shrink-0 items-center justify-center rounded-full',
        toneClasses[tone],
      ].join(' ')}
    >
      <Icon aria-hidden="true" className="h-6 w-6" />
    </span>
    <div className="min-w-0">
      <p className="text-sm font-medium text-gray-600">{label}</p>
      <p className="text-2xl font-semibold text-gray-900">{value}</p>
      {subText && <p className="text-xs text-gray-400">{subText}</p>}
    </div>
  </Card>
);
