// M4 — Enrollment & Assessment. Only M4 edits this file.
import { ClipboardCheck, ListChecks } from 'lucide-react';
import AssignmentsPage from '../pages/assignments/AssignmentsPage';
import EnrollmentsPage from '../pages/enrollments/EnrollmentsPage';
import type { AppRoute } from './types';

export const enrollmentRoutes: AppRoute[] = [
  {
    path: '/enrollments',
    element: <EnrollmentsPage />,
    roles: ['LEARNER'],
    nav: { label: 'Enrollments', order: 30, icon: ListChecks },
  },
  {
    path: '/assignments',
    element: <AssignmentsPage />,
    roles: ['LEARNER', 'TRAINER'],
    nav: { label: 'Assessments', order: 40, icon: ClipboardCheck },
  },
];
