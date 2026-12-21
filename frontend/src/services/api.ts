import { apiClient } from '../api/client';
import { MOCK_NOTIFICATION } from './env';
import { notificationMock, reportMock } from './notification/notificationMock';

export type NotificationType =
  | 'ENROLLMENT'
  | 'ENROLLMENT_REJECTED'
  | 'ASSESSMENT'
  | 'COURSE_COMPLETION'
  | 'COURSE_ARCHIVED'
  | 'REVIEW'
  | 'ACCOUNT';

export interface LmsNotification {
  id: string;
  recipientId: string;
  type: NotificationType;
  message: string;
  createdAt: string;
  read: boolean;
}

export interface DashboardSummary {
  totalCourses: number | null;
  totalLearningContent: number | null;
  totalEnrollments: number | null;
  completedCourses: number | null;
  activeLearners: number | null;
  courseCompletionRate: number | null;
}

/** notification-reporting-service through the gateway (VITE_MOCK_NOTIFICATION=false). */
export const notificationHttpApi = {
  async list(recipientId: string): Promise<LmsNotification[]> {
    const { data } = await apiClient.get<LmsNotification[]>('/notifications', {
      params: { recipientId },
    });
    return data;
  },

  async markRead(notificationId: string, recipientId: string): Promise<LmsNotification> {
    const { data } = await apiClient.patch<LmsNotification>(
      `/notifications/${encodeURIComponent(notificationId)}/read`,
      null,
      { params: { recipientId } },
    );
    return data;
  },
};

export const reportHttpApi = {
  async summary(): Promise<DashboardSummary> {
    const { data } = await apiClient.get<DashboardSummary>('/admin/reports/summary');
    return data;
  },
};

/** VITE_MOCK_NOTIFICATION (default off) picks the in-memory mock; read on every call. */
export const notificationApi: typeof notificationHttpApi = {
  list: (recipientId) =>
    (MOCK_NOTIFICATION ? notificationMock : notificationHttpApi).list(recipientId),
  markRead: (notificationId, recipientId) =>
    (MOCK_NOTIFICATION ? notificationMock : notificationHttpApi).markRead(
      notificationId,
      recipientId,
    ),
};

export const reportApi: typeof reportHttpApi = {
  summary: () => (MOCK_NOTIFICATION ? reportMock : reportHttpApi).summary(),
};
