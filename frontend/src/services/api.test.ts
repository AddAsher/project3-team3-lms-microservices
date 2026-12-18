import { AxiosHeaders } from 'axios';
import type { AxiosResponse } from 'axios';
import { apiClient } from '../api/client';
import { notificationHttpApi as notificationApi, reportHttpApi as reportApi } from './api';
import type { DashboardSummary, LmsNotification } from './api';

jest.mock('../api/client', () => ({
  apiClient: { get: jest.fn(), patch: jest.fn() },
}));

function response<T>(data: T): AxiosResponse<T> {
  return {
    data,
    status: 200,
    statusText: 'OK',
    headers: {},
    config: { headers: new AxiosHeaders() },
  };
}

test('uses the shared API client to list and mark the signed-in user notifications', async () => {
  const notification: LmsNotification = {
    id: 'notice-1',
    recipientId: '42',
    type: 'ENROLLMENT',
    message: 'Enrollment confirmed',
    createdAt: '2026-01-02T10:00:00Z',
    read: false,
  };
  jest.mocked(apiClient.get).mockResolvedValueOnce(response([notification]));
  jest.mocked(apiClient.patch).mockResolvedValueOnce(response({ ...notification, read: true }));

  await expect(notificationApi.list('42')).resolves.toEqual([notification]);
  await expect(notificationApi.markRead('notice-1', '42')).resolves.toEqual({
    ...notification,
    read: true,
  });

  expect(apiClient.get).toHaveBeenCalledWith('/notifications', { params: { recipientId: '42' } });
  expect(apiClient.patch).toHaveBeenCalledWith('/notifications/notice-1/read', null, {
    params: { recipientId: '42' },
  });
});

test('uses the shared API client to retrieve the reports summary', async () => {
  const summary: DashboardSummary = {
    totalCourses: null,
    totalLearningContent: null,
    totalEnrollments: null,
    completedCourses: null,
    activeLearners: null,
    courseCompletionRate: null,
  };
  jest.mocked(apiClient.get).mockResolvedValueOnce(response(summary));

  await expect(reportApi.summary()).resolves.toEqual(summary);
  expect(apiClient.get).toHaveBeenCalledWith('/admin/reports/summary');
});
