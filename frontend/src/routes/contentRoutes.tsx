// M3 — Learning Content & Delivery. Only M3 edits this file.
import { GraduationCap } from 'lucide-react';
import LearnPage from '../pages/content/LearnPage';
import { LearnerCoursePage } from '../pages/content/LearnerCoursePage';
import { TrainerContentPage } from '../pages/content/TrainerContentPage';
import type { AppRoute } from './types';

export const contentRoutes: AppRoute[] = [
  {
    path: '/learn',
    element: <LearnPage />,
    roles: ['LEARNER', 'TRAINER'],
    nav: { label: 'Learn', order: 20, icon: GraduationCap },
  },
  {
    path: '/courses/:courseId/learn',
    element: <LearnerCoursePage />,
    roles: ['LEARNER'],
  },
  {
    path: '/trainer/courses/:courseId/content',
    element: <TrainerContentPage />,
    roles: ['TRAINER'],
  },
];
