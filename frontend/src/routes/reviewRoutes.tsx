// M5 — Reviews & Feedback. Only M5 edits this file.
import { MessageSquare } from 'lucide-react';
import ReviewsPage from '../pages/review/ReviewsPage';
import type { AppRoute } from './types';
import ReviewModerationPage from '../pages/review/ReviewModerationPage';

export const reviewRoutes: AppRoute[] = [
  {
    path: '/reviews',
    element: <ReviewsPage />,
    nav: { label: 'Reviews', order: 50, icon: MessageSquare },
  },

  {
    path: '/reviews/moderation',
    element: <ReviewModerationPage />,
    roles: ['ADMIN'],
    nav: {
      label: 'Review Moderation',
      order: 51,
      icon: MessageSquare,
    },
  },
];
