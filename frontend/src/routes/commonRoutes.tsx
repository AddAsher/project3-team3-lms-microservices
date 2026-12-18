// Common pages owned by the integration lead (M1).
import { LayoutDashboard } from 'lucide-react';
import DashboardPage from '../pages/common/DashboardPage';
import UnauthorizedPage from '../pages/common/UnauthorizedPage';
import type { AppRoute } from './types';

export const commonRoutes: AppRoute[] = [
  {
    path: '/',
    element: <DashboardPage />,
    nav: { label: 'Dashboard', order: 0, icon: LayoutDashboard },
  },
  { path: '/unauthorized', element: <UnauthorizedPage /> },
];
