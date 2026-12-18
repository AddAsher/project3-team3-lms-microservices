import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Role } from '../types/auth';

export interface AppRoute {
  path: string;
  element: ReactNode;
  roles?: Role[]; // omit = any logged-in user
  /** present = show in the Sidebar. `icon` is an optional lucide-react icon (default: LayoutGrid). */
  nav?: { label: string; order?: number; icon?: LucideIcon };
  public?: boolean; // true = no login required (e.g. /login)
  layout?: 'main' | 'auth'; // default 'main'
}

/** A Sidebar link, derived from an AppRoute that has `nav`. */
export interface NavItem {
  path: string;
  label: string;
  order: number;
  roles?: Role[];
  icon?: LucideIcon;
}
