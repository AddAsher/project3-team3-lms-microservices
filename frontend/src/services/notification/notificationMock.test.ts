// The in-memory notification-reporting-service and the VITE_MOCK_NOTIFICATION switch.
import { notificationApi, notificationHttpApi, reportApi, reportHttpApi } from '../api';
import { notificationMock, reportMock, resetNotificationMock } from './notificationMock';

let mockNotification = true;
jest.mock('../env', () => ({
  __esModule: true,
  API_BASE_URL: 'http://localhost:8080',
  get MOCK_NOTIFICATION() {
    return mockNotification;
  },
}));

const ME = '00000000-0000-4000-8000-000000000008';

describe('notificationMock', () => {
  beforeEach(() => resetNotificationMock());
  afterEach(() => {
    jest.restoreAllMocks();
    mockNotification = true;
  });

  test('every recipient gets three seeded notifications addressed to them', async () => {
    const items = await notificationMock.list(ME);
    expect(items).toHaveLength(3);
    expect(items.every((item) => item.recipientId === ME)).toBe(true);
    expect(items.filter((item) => !item.read)).toHaveLength(2);
  });

  test('markRead marks one notification and keeps the change', async () => {
    await expect(notificationMock.markRead('n-1', ME)).resolves.toMatchObject({ read: true });
    const items = await notificationMock.list(ME);
    expect(items.find((item) => item.id === 'n-1')!.read).toBe(true);
    resetNotificationMock();
    expect((await notificationMock.list(ME)).find((item) => item.id === 'n-1')!.read).toBe(false);
  });

  test('markRead: 404 for an unknown notification', async () => {
    await expect(notificationMock.markRead('nope', ME)).rejects.toMatchObject({
      status: 404,
      path: '/api/v1/notifications/nope/read',
    });
  });

  test('the report summary has every field', async () => {
    await expect(reportMock.summary()).resolves.toEqual({
      totalCourses: expect.any(Number),
      totalLearningContent: expect.any(Number),
      totalEnrollments: expect.any(Number),
      completedCourses: expect.any(Number),
      activeLearners: expect.any(Number),
      courseCompletionRate: expect.any(Number),
    });
  });

  test('notificationApi and reportApi use the mock when MOCK_NOTIFICATION is true', async () => {
    const list = jest.spyOn(notificationHttpApi, 'list').mockResolvedValue([]);
    const markRead = jest.spyOn(notificationHttpApi, 'markRead').mockResolvedValue({} as never);
    const summary = jest.spyOn(reportHttpApi, 'summary').mockResolvedValue({} as never);

    await expect(notificationApi.list(ME)).resolves.toHaveLength(3);
    await expect(notificationApi.markRead('n-2', ME)).resolves.toMatchObject({ read: true });
    await expect(reportApi.summary()).resolves.toMatchObject({ totalCourses: 11 });
    expect(list).not.toHaveBeenCalled();

    mockNotification = false;
    await notificationApi.list(ME);
    await notificationApi.markRead('n-2', ME);
    await reportApi.summary();
    expect(list).toHaveBeenCalledWith(ME);
    expect(markRead).toHaveBeenCalledWith('n-2', ME);
    expect(summary).toHaveBeenCalledTimes(1);
  });
});
