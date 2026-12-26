// Knowledge Assistant (P4's chat page). Owned by Albert (M5 in P4).
import { MessageCircleQuestion } from 'lucide-react';
import AssistantPage from '../pages/assistant/AssistantPage';
import type { AppRoute } from './types';

export const assistantRoutes: AppRoute[] = [
  {
    path: '/assistant',
    element: <AssistantPage />,
    nav: { label: 'Knowledge Assistant', order: 25, icon: MessageCircleQuestion },
  },
];
