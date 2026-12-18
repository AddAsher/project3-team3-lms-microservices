// M6 — Notifications & Reporting. Only M6 edits this file.
import { Bell, ChartColumn } from 'lucide-react';
import NotificationsPage from '../pages/notification/NotificationsPage';
import ReportsDashboardPage from '../pages/notification/ReportsDashboardPage';
import type { AppRoute } from './types';

export const notificationRoutes: AppRoute[] = [
  {
    path: '/notifications',
    element: <NotificationsPage />,
    nav: { label: 'Notifications', order: 60, icon: Bell },
  },
  {
    path: '/dashboard',
    element: <ReportsDashboardPage />,
    roles: ['ADMIN', 'TRAINER'],
    nav: { label: 'Reports', order: 70, icon: ChartColumn },
  },
];
