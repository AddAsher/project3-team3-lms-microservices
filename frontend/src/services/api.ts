import { apiClient } from './apiClient';

export type NotificationType = 'ENROLLMENT' | 'ASSESSMENT' | 'COURSE_COMPLETION';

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

export const notificationApi = {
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

export const reportApi = {
  async summary(): Promise<DashboardSummary> {
    const { data } = await apiClient.get<DashboardSummary>('/admin/reports/summary');
    return data;
  },
};
