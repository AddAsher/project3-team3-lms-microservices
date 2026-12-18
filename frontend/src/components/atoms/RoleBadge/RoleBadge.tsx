import type { Role } from '../../../types/auth';
import { Badge } from '../Badge/Badge';
import type { BadgeVariant } from '../Badge/Badge';

/** Documented exceptions in index.css: ADMIN purple, TRAINER blue, LEARNER green. */
const roleVariant: Record<Role, BadgeVariant> = {
  ADMIN: 'purple',
  TRAINER: 'blue',
  LEARNER: 'green',
};

export interface RoleBadgeProps {
  role: Role;
  className?: string;
}

/** Badge showing a user's role in its role colour. */
export const RoleBadge = ({ role, className }: RoleBadgeProps) => (
  <Badge variant={roleVariant[role]} className={className}>
    {role}
  </Badge>
);
