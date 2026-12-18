import { commonRoutes } from './commonRoutes';
import { contentRoutes } from './contentRoutes';
import { courseRoutes } from './courseRoutes';
import { enrollmentRoutes } from './enrollmentRoutes';
import { identityRoutes } from './identityRoutes';
import { notificationRoutes } from './notificationRoutes';
import { reviewRoutes } from './reviewRoutes';
import type { Role } from '../types/auth';
import type { AppRoute, NavItem } from './types';

/** Every module's routes. Add routes in your module's file, not here. */
export const allRoutes: AppRoute[] = [
  ...commonRoutes,
  ...identityRoutes,
  ...courseRoutes,
  ...contentRoutes,
  ...enrollmentRoutes,
  ...reviewRoutes,
  ...notificationRoutes,
];

/** Sidebar links (routes with `nav`), sorted by `order`; routes without an order go last. */
export function buildNavItems(routes: AppRoute[]): NavItem[] {
  return routes
    .filter((route): route is AppRoute & { nav: NonNullable<AppRoute['nav']> } => !!route.nav)
    .map((route) => ({
      path: route.path,
      label: route.nav.label,
      order: route.nav.order ?? Number.MAX_SAFE_INTEGER,
      roles: route.roles,
      icon: route.nav.icon,
    }))
    .sort((a, b) => a.order - b.order);
}

/**
 * The links a user may see: items without `roles` (or with an empty list) are for every
 * logged-in user; the rest only for the listed roles. Signed out (`role` null) = no links.
 * This only hides links — ProtectedRoute (and, in Sprint 2, the backend) enforce access.
 */
export function navItemsForRole(items: NavItem[], role: Role | null | undefined): NavItem[] {
  if (!role) return [];
  return items.filter(
    (item) => !item.roles || item.roles.length === 0 || item.roles.includes(role),
  );
}

export const navItems: NavItem[] = buildNavItems(allRoutes);

/** Navigation links owned by Module 6, used by its focused presentation mode. */
export const module6NavItems: NavItem[] = buildNavItems(notificationRoutes);
