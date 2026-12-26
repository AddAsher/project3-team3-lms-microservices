import { Circle } from 'lucide-react';
import { allRoutes, buildNavItems, navItems, navItemsForRoles } from './routeRegistry';
import type { AppRoute, NavItem } from './types';

describe('routeRegistry', () => {
  test('combines every module route with unique paths', () => {
    const paths = allRoutes.map((route) => route.path);
    expect(paths).toEqual(
      expect.arrayContaining([
        '/',
        '/unauthorized',
        '/login',
        '/register',
        '/profile',
        '/admin/users',
        '/courses',
        '/learn',
        '/enrollments',
        '/assignments',
        '/reviews',
        '/notifications',
        '/dashboard',
        '/assistant',
      ]),
    );
    expect(new Set(paths).size).toBe(paths.length);
  });

  test('navItems only contains routes with nav, sorted by order, Dashboard first', () => {
    const orders = navItems.map((item) => item.order);
    expect(orders).toEqual([...orders].sort((a, b) => a - b));
    expect(navItems.map((item) => item.path)).not.toContain('/login');
    expect(navItems[0]).toMatchObject({ path: '/', label: 'Dashboard' });
  });

  test('buildNavItems puts routes without an order last and keeps roles and icon', () => {
    const routes: AppRoute[] = [
      { path: '/b', element: null, nav: { label: 'B' } },
      { path: '/a', element: null, nav: { label: 'A', order: 1, icon: Circle }, roles: ['ADMIN'] },
      { path: '/hidden', element: null },
    ];
    expect(buildNavItems(routes)).toEqual([
      { path: '/a', label: 'A', order: 1, roles: ['ADMIN'], icon: Circle },
      { path: '/b', label: 'B', order: Number.MAX_SAFE_INTEGER, roles: undefined, icon: undefined },
    ]);
  });

  describe('navItemsForRoles', () => {
    const items: NavItem[] = [
      { path: '/all', label: 'All', order: 1 },
      { path: '/staff', label: 'Staff', order: 2, roles: ['ADMIN', 'TRAINER'] },
      { path: '/admin', label: 'Admin', order: 3, roles: ['ADMIN'] },
      { path: '/empty', label: 'Empty', order: 4, roles: [] },
    ];
    const labels = (roles: Parameters<typeof navItemsForRoles>[1]) =>
      navItemsForRoles(items, roles).map((item) => item.label);

    test.each([
      ['ADMIN', ['All', 'Staff', 'Admin', 'Empty']],
      ['TRAINER', ['All', 'Staff', 'Empty']],
      ['LEARNER', ['All', 'Empty']],
    ] as const)('%s sees %j', (role, expected) => {
      expect(labels([role])).toEqual(expected);
    });

    test('a user with several roles sees the links of each', () => {
      expect(labels(['LEARNER', 'TRAINER'])).toEqual(['All', 'Staff', 'Empty']);
    });

    test.each(['LEARNER', 'TRAINER', 'ADMIN'] as const)(
      '%s sees the Knowledge Assistant in the real menu',
      (role) => {
        expect(navItemsForRoles(navItems, [role])).toContainEqual(
          expect.objectContaining({ path: '/assistant', label: 'Knowledge Assistant' }),
        );
      },
    );

    test('a signed-out user sees nothing', () => {
      expect(labels(null)).toEqual([]);
      expect(labels(undefined)).toEqual([]);
    });
  });
});
