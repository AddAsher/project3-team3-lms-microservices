import { assistantRoutes } from './assistantRoutes';
import { commonRoutes } from './commonRoutes';
import { contentRoutes } from './contentRoutes';
import { courseRoutes } from './courseRoutes';
import { enrollmentRoutes } from './enrollmentRoutes';
import { identityRoutes } from './identityRoutes';
import { notificationRoutes } from './notificationRoutes';
import { reviewRoutes } from './reviewRoutes';
import { isAllowed } from '../auth/roles';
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
  ...assistantRoutes,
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
 * signed-in user; the rest only if one of the user's roles is listed. Signed out = no links.
 * This only hides links: ProtectedRoute, the gateway and the services enforce access.
 */
export function navItemsForRoles(
  items: NavItem[],
  roles: readonly Role[] | null | undefined,
): NavItem[] {
  return items.filter((item) => isAllowed(roles, item.roles));
}

export const navItems: NavItem[] = buildNavItems(allRoutes);

/** Navigation links owned by Module 6, used by its focused presentation mode. */
export const module6NavItems: NavItem[] = buildNavItems(notificationRoutes);
