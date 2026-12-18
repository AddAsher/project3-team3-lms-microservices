// contentApi against a mocked apiClient: method, URL, body and what each call returns.
import { apiClient } from '../../api/client';
import { contentApi } from './contentApi';
import { mockModules } from '../../mocks/contentMocks';

jest.mock('../../api/client', () => ({
  apiClient: { get: jest.fn(), post: jest.fn(), put: jest.fn(), delete: jest.fn() },
}));

const http = apiClient as unknown as Record<'get' | 'post' | 'put' | 'delete', jest.Mock>;

const completedRow = {
  lessonId: 102,
  learnerId: '00000000-0000-4000-8000-000000000008',
  status: 'COMPLETED',
  completedAt: '2026-12-05T10:00:00Z',
};

describe('contentApi', () => {
  beforeEach(() => jest.resetAllMocks());

  test('getCourseContent: GET /courses/{id}/modules and returns the modules', async () => {
    http.get.mockResolvedValue({ data: mockModules });
    expect(await contentApi.getCourseContent(1)).toEqual(mockModules);
    expect(http.get).toHaveBeenCalledWith('/courses/1/modules');
  });

  test('getLearnerProgress: GET /courses/{id}/progress and returns only the lesson rows', async () => {
    http.get.mockResolvedValue({
      data: {
        courseId: 1,
        learnerId: '00000000-0000-4000-8000-000000000008',
        completionPercent: 25,
        lessons: [completedRow],
      },
    });
    expect(await contentApi.getLearnerProgress('00000000-0000-4000-8000-000000000008', 1)).toEqual([
      completedRow,
    ]);
    expect(http.get).toHaveBeenCalledWith('/courses/1/progress');
  });

  test('markLessonComplete: PUT /lessons/{id}/progress with COMPLETED and returns the saved row', async () => {
    http.put.mockResolvedValue({ data: completedRow });
    expect(
      await contentApi.markLessonComplete('00000000-0000-4000-8000-000000000008', 102),
    ).toEqual(completedRow);
    expect(http.put).toHaveBeenCalledWith('/lessons/102/progress', { status: 'COMPLETED' });
  });

  test('markLessonStarted: PUT /lessons/{id}/progress with IN_PROGRESS and returns the saved row', async () => {
    const startedRow = { ...completedRow, status: 'IN_PROGRESS', completedAt: null };
    http.put.mockResolvedValue({ data: startedRow });
    expect(await contentApi.markLessonStarted('00000000-0000-4000-8000-000000000008', 102)).toEqual(
      startedRow,
    );
    expect(http.put).toHaveBeenCalledWith('/lessons/102/progress', { status: 'IN_PROGRESS' });
  });

  describe('isEnrolled (GET current course enrolment from M4)', () => {
    test('true when the learner has a confirmed enrolment for the course', async () => {
      http.get.mockResolvedValue({ data: { status: 'CONFIRMED' } });
      expect(await contentApi.isEnrolled('00000000-0000-4000-8000-000000000008', 1)).toBe(true);
      expect(http.get).toHaveBeenCalledWith('/courses/1/enrolments/me');
    });

    test('true for a course the learner already completed', async () => {
      http.get.mockResolvedValue({ data: { status: 'COMPLETED' } });
      expect(await contentApi.isEnrolled('00000000-0000-4000-8000-000000000008', 1)).toBe(true);
    });

    test('false while pending or after rejection', async () => {
      http.get.mockResolvedValueOnce({ data: { status: 'PENDING' } });
      expect(await contentApi.isEnrolled('00000000-0000-4000-8000-000000000008', 1)).toBe(false);
      http.get.mockResolvedValueOnce({ data: { status: 'REJECTED' } });
      expect(await contentApi.isEnrolled('00000000-0000-4000-8000-000000000008', 1)).toBe(false);
    });
  });

  test('passes backend errors on to the page', async () => {
    http.get.mockRejectedValue(new Error('down'));
    await expect(contentApi.getCourseContent(1)).rejects.toThrow('down');
  });

  describe('saveCourseContent', () => {
    // What the backend already has: module 10 with lesson 100.
    const lesson = (id: number, moduleId: number, position: number, title = `Lesson ${id}`) => ({
      id,
      moduleId,
      title,
      lessonType: 'VIDEO' as const,
      resourceUrl: 'https://example.com/x',
      durationMinutes: 5,
      position,
      required: true,
    });
    const savedModule = {
      id: 10,
      courseId: 1,
      title: 'Basics',
      position: 1,
      lessons: [lesson(100, 10, 1)],
    };

    test('creates only the new module and lessons, then saves the order', async () => {
      const edited = [
        // existing module: lesson 100 now second, a new lesson (temporary id 101) first
        { ...savedModule, lessons: [lesson(100, 10, 2), lesson(101, 10, 1, 'New lesson')] },
        // new module (temporary id 11), placed first, with one new lesson
        {
          id: 11,
          courseId: 1,
          title: 'Intro',
          position: 0,
          lessons: [lesson(1, 11, 1, 'Welcome')],
        },
      ];
      http.get
        .mockResolvedValueOnce({ data: [savedModule] })
        .mockResolvedValueOnce({ data: ['saved'] });
      http.post
        .mockResolvedValueOnce({ data: { id: 20 } }) // module Intro
        .mockResolvedValueOnce({ data: { id: 200 } }) // lesson Welcome
        .mockResolvedValueOnce({ data: { id: 201 } }); // lesson New lesson
      http.put.mockResolvedValue({ data: [] });

      const result = await contentApi.saveCourseContent(1, edited);

      expect(http.post.mock.calls).toEqual([
        ['/courses/1/modules', { title: 'Intro', description: undefined }],
        ['/modules/20/lessons', expect.objectContaining({ title: 'Welcome', lessonType: 'VIDEO' })],
        ['/modules/10/lessons', expect.objectContaining({ title: 'New lesson', required: true })],
      ]);
      expect(http.put.mock.calls).toEqual([
        ['/modules/20/lessons/order', { ids: [200] }],
        ['/modules/10/lessons/order', { ids: [201, 100] }],
        ['/courses/1/modules/order', { ids: [20, 10] }],
      ]);
      expect(result).toEqual(['saved']); // the outline reloaded from the backend
    });

    test('creates nothing when nothing is new, and still saves the order', async () => {
      http.get.mockResolvedValue({ data: [savedModule] });
      http.put.mockResolvedValue({ data: [] });
      await contentApi.saveCourseContent(1, [savedModule]);
      expect(http.post).not.toHaveBeenCalled();
      expect(http.put).toHaveBeenCalledWith('/courses/1/modules/order', { ids: [10] });
    });

    test('a temporary lesson id that matches a lesson in another module is still created', async () => {
      const other = {
        id: 12,
        courseId: 1,
        title: 'Other',
        position: 2,
        lessons: [lesson(101, 12, 1)],
      };
      http.get.mockResolvedValue({ data: [savedModule, other] });
      http.post.mockResolvedValue({ data: { id: 300 } });
      http.put.mockResolvedValue({ data: [] });
      const edited = [
        { ...savedModule, lessons: [lesson(100, 10, 1), lesson(101, 10, 2, 'Temp')] },
        other,
      ];
      await contentApi.saveCourseContent(1, edited);
      expect(http.post).toHaveBeenCalledWith(
        '/modules/10/lessons',
        expect.objectContaining({ title: 'Temp' }),
      );
    });

    test('a new module with no lessons is created without a lesson order call', async () => {
      http.get.mockResolvedValue({ data: [] });
      http.post.mockResolvedValue({ data: { id: 30 } });
      http.put.mockResolvedValue({ data: [] });

      await contentApi.saveCourseContent(1, [
        { id: 1, courseId: 1, title: 'Empty', position: 1, lessons: [] },
      ]);

      expect(http.post).toHaveBeenCalledTimes(1);
      expect(http.put.mock.calls).toEqual([['/courses/1/modules/order', { ids: [30] }]]);
    });

    test('an empty course saves nothing', async () => {
      http.get.mockResolvedValue({ data: [] });
      await contentApi.saveCourseContent(1, []);
      expect(http.post).not.toHaveBeenCalled();
      expect(http.put).not.toHaveBeenCalled();
    });

    test('stops and passes the error on when a call fails', async () => {
      http.get.mockResolvedValue({ data: [] });
      http.post.mockRejectedValue(new Error('down'));
      await expect(
        contentApi.saveCourseContent(1, [
          { id: 1, courseId: 1, title: 'X', position: 1, lessons: [] },
        ]),
      ).rejects.toThrow('down');
      expect(http.put).not.toHaveBeenCalled();
    });
  });

  describe('getLearnerCourses', () => {
    test('joins enrolments (M4), titles (M2) and progress (M3), skipping cancelled enrolments', async () => {
      http.get.mockImplementation(async (url: string) => {
        if (url === '/enrollments') {
          return {
            data: [
              { courseId: 1, status: 'ENROLLED' },
              { courseId: 2, status: 'UNENROLLED' },
              { courseId: 3, status: 'COMPLETED' },
            ],
          };
        }
        if (url === '/courses/1') return { data: { id: 1, title: 'Java Fundamentals' } };
        if (url === '/courses/3') return { data: { id: 3, title: 'Database Essentials' } };
        if (url === '/courses/1/progress') return { data: { completionPercent: 50, lessons: [] } };
        if (url === '/courses/3/progress') return { data: { completionPercent: 100, lessons: [] } };
        throw new Error(`unexpected ${url}`);
      });

      expect(await contentApi.getLearnerCourses('00000000-0000-4000-8000-000000000008')).toEqual([
        { courseId: 1, title: 'Java Fundamentals', completionPercent: 50 },
        { courseId: 3, title: 'Database Essentials', completionPercent: 100 },
      ]);
    });

    test('uses "Course {id}" when M2 will not show the course', async () => {
      http.get.mockImplementation(async (url: string) => {
        if (url === '/enrollments') return { data: [{ courseId: 4, status: 'ENROLLED' }] };
        if (url === '/courses/4') throw new Error('404');
        return { data: { completionPercent: 0, lessons: [] } };
      });
      expect(await contentApi.getLearnerCourses('00000000-0000-4000-8000-000000000008')).toEqual([
        { courseId: 4, title: 'Course 4', completionPercent: 0 },
      ]);
    });

    test('fails when the enrolments cannot be loaded', async () => {
      http.get.mockRejectedValue(new Error('500'));
      await expect(
        contentApi.getLearnerCourses('00000000-0000-4000-8000-000000000008'),
      ).rejects.toThrow('500');
    });
  });

  test('getTrainerCourses: GET /courses/managed, keeping id and title', async () => {
    http.get.mockResolvedValue({
      data: [{ id: 1, title: 'Java Fundamentals', status: 'PUBLISHED', category: 'Programming' }],
    });
    expect(await contentApi.getTrainerCourses()).toEqual([
      { courseId: 1, title: 'Java Fundamentals' },
    ]);
    expect(http.get).toHaveBeenCalledWith('/courses/managed');
  });
});
