// M2 — Course & Curriculum. Only M2 edits this file.
import { BookOpen, LibraryBig } from 'lucide-react';
import CoursesPage from '../pages/course/CoursesPage/CoursesPage';
import {
  CreateCourseRoute,
  CourseDetailsRoute,
  EditCourseRoute,
  TrainerCoursesRoute,
} from '../pages/course/courseRouteElements';
import type { AppRoute } from './types';

export const courseRoutes: AppRoute[] = [
  {
    path: '/courses',
    element: <CoursesPage />,
    nav: { label: 'Courses', order: 10, icon: BookOpen },
  },
  { path: '/courses/:courseId', element: <CourseDetailsRoute /> },
  {
    path: '/courses/create',
    element: <CreateCourseRoute />,
    roles: ['ADMIN', 'TRAINER'],
  },
  {
    path: '/trainer/courses',
    element: <TrainerCoursesRoute />,
    roles: ['ADMIN', 'TRAINER'],
    nav: { label: 'Manage Courses', order: 11, icon: LibraryBig },
  },
  {
    path: '/trainer/courses/:courseId/edit',
    element: <EditCourseRoute />,
    roles: ['ADMIN', 'TRAINER'],
  },
];
