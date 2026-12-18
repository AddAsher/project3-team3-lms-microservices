/*
 * In-memory notification-reporting-service (VITE_MOCK_NOTIFICATION=true, the default until M6
 * wires the notification pages). Same shapes as services/api.ts's notificationHttpApi/reportHttpApi.
 */
import { createApiError } from '../../api/errors';
import type { DashboardSummary, LmsNotification } from '../api';

/** Notifications every signed-in user sees in mock mode (addressed to them). */
function seedFor(recipientId: string): LmsNotification[] {
  return [
    {
      id: 'n-1',
      recipientId,
      type: 'ENROLLMENT',
      message: 'Your enrolment in Java Fundamentals is confirmed.',
      createdAt: '2026-12-10T09:00:00Z',
      read: false,
    },
    {
      id: 'n-2',
      recipientId,
      type: 'ASSESSMENT',
      message: 'Your quiz in React Development was graded: 8/10.',
      createdAt: '2026-12-08T15:20:00Z',
      read: false,
    },
    {
      id: 'n-3',
      recipientId,
      type: 'COURSE_COMPLETION',
      message: 'You completed Database Essentials. Well done!',
      createdAt: '2026-12-01T11:45:00Z',
      read: true,
    },
  ];
}

const byRecipient = new Map<string, LmsNotification[]>();
const inbox = (recipientId: string) => {
  if (!byRecipient.has(recipientId)) byRecipient.set(recipientId, seedFor(recipientId));
  return byRecipient.get(recipientId)!;
};

/** Forgets every change (tests). */
export function resetNotificationMock(): void {
  byRecipient.clear();
}

export const notificationMock = {
  async list(recipientId: string): Promise<LmsNotification[]> {
    return inbox(recipientId).map((item) => ({ ...item }));
  },

  async markRead(notificationId: string, recipientId: string): Promise<LmsNotification> {
    const item = inbox(recipientId).find((candidate) => candidate.id === notificationId);
    if (!item) {
      throw createApiError(
        404,
        'NOT_FOUND',
        'Notification not found',
        `/api/v1/notifications/${notificationId}/read`,
      );
    }
    item.read = true;
    return { ...item };
  },
};

export const reportMock = {
  async summary(): Promise<DashboardSummary> {
    return {
      totalCourses: 11,
      totalLearningContent: 64,
      totalEnrollments: 142,
      completedCourses: 37,
      activeLearners: 18,
      courseCompletionRate: 26.1,
    };
  },
};
