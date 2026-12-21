// contentApi against a mocked apiClient: method, URL, body and what each call returns.
import { apiClient } from '../../api/client';
import { contentApi } from './contentApi';
import { mockModules } from '../../mocks/contentMocks';

jest.mock('../../api/client', () => ({
  apiClient: { get: jest.fn(), post: jest.fn(), put: jest.fn(), delete: jest.fn() },
}));

const http = apiClient as unknown as Record<'get' | 'post' | 'put' | 'delete', jest.Mock>;

const LEARNER = '00000000-0000-4000-8000-000000000008';
const JAVA = '00000000-0000-4000-8100-000000000001';
const DATABASE = '00000000-0000-4000-8100-000000000003';

const completedRow = {
  lessonId: '102',
  learnerId: LEARNER,
  status: 'COMPLETED',
  completedAt: '2026-12-05T10:00:00Z',
};

/** A row of GET /content/my-courses. */
const myCourse = (courseId: string, percentComplete: number) => ({
  courseId,
  courseStatus: 'PUBLISHED',
  enrolmentStatus: 'CONFIRMED',
  requiredLessons: 4,
  completedRequiredLessons: percentComplete / 25,
  percentComplete,
  courseCompleted: percentComplete === 100,
  completedAt: null,
});

describe('contentApi', () => {
  beforeEach(() => jest.resetAllMocks());

  test('getCourseContent: GET /courses/{id}/modules and returns the modules', async () => {
    http.get.mockResolvedValue({ data: mockModules });
    expect(await contentApi.getCourseContent('1')).toEqual(mockModules);
    expect(http.get).toHaveBeenCalledWith('/courses/1/modules');
  });

  test("getCourseContent: drops the backend's nulls and escapes the id", async () => {
    http.get.mockResolvedValue({
      data: [
        {
          id: 'm1',
          courseId: 'a/b',
          title: 'Basics',
          description: null,
          position: 1,
          lessons: [
            {
              id: 'l1',
              moduleId: 'm1',
              title: 'Intro',
              lessonType: 'VIDEO',
              description: null,
              resourceUrl: 'https://example.com/intro',
              durationMinutes: null,
              position: 1,
              required: true,
            },
          ],
        },
      ],
    });
    expect(await contentApi.getCourseContent('a/b')).toEqual([
      {
        id: 'm1',
        courseId: 'a/b',
        title: 'Basics',
        description: undefined,
        position: 1,
        lessons: [
          {
            id: 'l1',
            moduleId: 'm1',
            title: 'Intro',
            lessonType: 'VIDEO',
            description: undefined,
            resourceUrl: 'https://example.com/intro',
            durationMinutes: undefined,
            position: 1,
            required: true,
          },
        ],
      },
    ]);
    expect(http.get).toHaveBeenCalledWith('/courses/a%2Fb/modules');
  });

  test('getLearnerProgress: GET /courses/{id}/progress and returns only the lesson rows', async () => {
    http.get.mockResolvedValue({
      data: {
        courseId: JAVA,
        learnerId: LEARNER,
        completionPercent: 25,
        lessons: [completedRow, { lessonId: '103', learnerId: LEARNER, status: 'NOT_STARTED' }],
      },
    });
    expect(await contentApi.getLearnerProgress(LEARNER, JAVA)).toEqual([
      completedRow,
      { lessonId: '103', learnerId: LEARNER, status: 'NOT_STARTED', completedAt: null },
    ]);
    expect(http.get).toHaveBeenCalledWith(`/courses/${JAVA}/progress`);
  });

  test('markLessonComplete: PUT /lessons/{id}/progress with COMPLETED and returns the saved row', async () => {
    http.put.mockResolvedValue({
      data: { ...completedRow, course: { courseId: JAVA, percentComplete: 50 } },
    });
    expect(await contentApi.markLessonComplete(LEARNER, '102')).toEqual(completedRow);
    expect(http.put).toHaveBeenCalledWith('/lessons/102/progress', { status: 'COMPLETED' });
  });

  test('markLessonStarted: PUT /lessons/{id}/progress with IN_PROGRESS and returns the saved row', async () => {
    const startedRow = { ...completedRow, status: 'IN_PROGRESS', completedAt: null };
    http.put.mockResolvedValue({ data: startedRow });
    expect(await contentApi.markLessonStarted(LEARNER, '102')).toEqual(startedRow);
    expect(http.put).toHaveBeenCalledWith('/lessons/102/progress', { status: 'IN_PROGRESS' });
  });

  describe('isEnrolled (GET /content/my-courses)', () => {
    test("true when the course is in the learner's list", async () => {
      http.get.mockResolvedValue({ data: [myCourse(DATABASE, 100), myCourse(JAVA, 50)] });
      expect(await contentApi.isEnrolled(LEARNER, JAVA)).toBe(true);
      expect(http.get).toHaveBeenCalledWith('/content/my-courses');
    });

    test('false when it is not (pending, rejected or no enrolment)', async () => {
      http.get.mockResolvedValue({ data: [myCourse(DATABASE, 100)] });
      expect(await contentApi.isEnrolled(LEARNER, JAVA)).toBe(false);
    });
  });

  test('passes backend errors on to the page', async () => {
    http.get.mockRejectedValue(new Error('down'));
    await expect(contentApi.getCourseContent('1')).rejects.toThrow('down');
  });

  describe('saveCourseContent', () => {
    // What the backend already has: module m10 with lesson l100.
    const lesson = (id: string, moduleId: string, position: number, title = `Lesson ${id}`) => ({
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
      id: 'm10',
      courseId: 'c1',
      title: 'Basics',
      position: 1,
      lessons: [lesson('l100', 'm10', 1)],
    };

    test('creates only the new module and lessons, then saves the order', async () => {
      const edited = [
        // existing module: lesson l100 now second, a new lesson (temporary id) first
        {
          ...savedModule,
          lessons: [lesson('l100', 'm10', 2), lesson('new-2', 'm10', 1, 'New lesson')],
        },
        // new module (temporary id), placed first, with one new lesson
        {
          id: 'new-1',
          courseId: 'c1',
          title: 'Intro',
          description: '',
          position: 0,
          lessons: [lesson('new-3', 'new-1', 1, 'Welcome')],
        },
      ];
      http.get
        .mockResolvedValueOnce({ data: [savedModule] })
        .mockResolvedValueOnce({ data: [savedModule] });
      http.post
        .mockResolvedValueOnce({ data: { id: 'm20' } }) // module Intro
        .mockResolvedValueOnce({ data: { id: 'l200' } }) // lesson Welcome
        .mockResolvedValueOnce({ data: { id: 'l201' } }); // lesson New lesson
      http.put.mockResolvedValue({ data: [] });

      const result = await contentApi.saveCourseContent('c1', edited);

      expect(http.post.mock.calls).toEqual([
        ['/courses/c1/modules', { title: 'Intro', description: undefined }],
        [
          '/modules/m20/lessons',
          expect.objectContaining({ title: 'Welcome', lessonType: 'VIDEO' }),
        ],
        ['/modules/m10/lessons', expect.objectContaining({ title: 'New lesson', required: true })],
      ]);
      expect(http.put.mock.calls).toEqual([
        ['/modules/m20/lessons/order', { ids: ['l200'] }],
        ['/modules/m10/lessons/order', { ids: ['l201', 'l100'] }],
        ['/courses/c1/modules/order', { ids: ['m20', 'm10'] }],
      ]);
      expect(result).toEqual([{ ...savedModule, description: undefined }]); // reloaded from the backend
    });

    test("sends a lesson's description only when there is one", async () => {
      http.get.mockResolvedValue({ data: [savedModule] });
      http.post.mockResolvedValue({ data: { id: 'l300' } });
      http.put.mockResolvedValue({ data: [] });
      await contentApi.saveCourseContent('c1', [
        {
          ...savedModule,
          lessons: [
            lesson('l100', 'm10', 1),
            { ...lesson('new-4', 'm10', 2), description: '' },
            { ...lesson('new-5', 'm10', 3), description: 'Read this first' },
          ],
        },
      ]);
      expect(http.post.mock.calls.map(([, body]) => body.description)).toEqual([
        undefined,
        'Read this first',
      ]);
    });

    test('creates nothing when nothing is new, and still saves the order', async () => {
      http.get.mockResolvedValue({ data: [savedModule] });
      http.put.mockResolvedValue({ data: [] });
      await contentApi.saveCourseContent('c1', [savedModule]);
      expect(http.post).not.toHaveBeenCalled();
      expect(http.put).toHaveBeenCalledWith('/courses/c1/modules/order', { ids: ['m10'] });
    });

    test('a lesson id that belongs to another module is still created in this one', async () => {
      const other = {
        id: 'm12',
        courseId: 'c1',
        title: 'Other',
        position: 2,
        lessons: [lesson('l101', 'm12', 1)],
      };
      http.get.mockResolvedValue({ data: [savedModule, other] });
      http.post.mockResolvedValue({ data: { id: 'l300' } });
      http.put.mockResolvedValue({ data: [] });
      const edited = [
        { ...savedModule, lessons: [lesson('l100', 'm10', 1), lesson('l101', 'm10', 2, 'Temp')] },
        other,
      ];
      await contentApi.saveCourseContent('c1', edited);
      expect(http.post).toHaveBeenCalledWith(
        '/modules/m10/lessons',
        expect.objectContaining({ title: 'Temp' }),
      );
    });

    test('a new module with no lessons is created without a lesson order call', async () => {
      http.get.mockResolvedValue({ data: [] });
      http.post.mockResolvedValue({ data: { id: 'm30' } });
      http.put.mockResolvedValue({ data: [] });

      await contentApi.saveCourseContent('c1', [
        { id: 'new-1', courseId: 'c1', title: 'Empty', position: 1, lessons: [] },
      ]);

      expect(http.post).toHaveBeenCalledTimes(1);
      expect(http.put.mock.calls).toEqual([['/courses/c1/modules/order', { ids: ['m30'] }]]);
    });

    test('an empty course saves nothing', async () => {
      http.get.mockResolvedValue({ data: [] });
      await contentApi.saveCourseContent('c1', []);
      expect(http.post).not.toHaveBeenCalled();
      expect(http.put).not.toHaveBeenCalled();
    });

    test('stops and passes the error on when a call fails', async () => {
      http.get.mockResolvedValue({ data: [] });
      http.post.mockRejectedValue(new Error('down'));
      await expect(
        contentApi.saveCourseContent('c1', [
          { id: 'new-1', courseId: 'c1', title: 'X', position: 1, lessons: [] },
        ]),
      ).rejects.toThrow('down');
      expect(http.put).not.toHaveBeenCalled();
    });
  });

  describe('getLearnerCourses', () => {
    test("the learner's courses (M3) with their titles (M2)", async () => {
      http.get.mockImplementation(async (url: string) => {
        if (url === '/content/my-courses') {
          return { data: [myCourse(JAVA, 50), myCourse(DATABASE, 100)] };
        }
        if (url === `/courses/${JAVA}`) return { data: { id: JAVA, title: 'Java Fundamentals' } };
        if (url === `/courses/${DATABASE}`) {
          return { data: { id: DATABASE, title: 'Database Essentials' } };
        }
        throw new Error(`unexpected ${url}`);
      });

      expect(await contentApi.getLearnerCourses(LEARNER)).toEqual([
        { courseId: JAVA, title: 'Java Fundamentals', completionPercent: 50 },
        { courseId: DATABASE, title: 'Database Essentials', completionPercent: 100 },
      ]);
    });

    test('leaves out archived courses, without asking M2 for their titles', async () => {
      http.get.mockImplementation(async (url: string) => {
        if (url === '/content/my-courses') {
          return {
            data: [
              {
                ...myCourse(DATABASE, 100),
                courseStatus: 'ARCHIVED',
                enrolmentStatus: 'COMPLETED',
              },
              myCourse(JAVA, 50),
            ],
          };
        }
        if (url === `/courses/${JAVA}`) return { data: { id: JAVA, title: 'Java Fundamentals' } };
        throw new Error(`unexpected ${url}`);
      });

      expect(await contentApi.getLearnerCourses(LEARNER)).toEqual([
        { courseId: JAVA, title: 'Java Fundamentals', completionPercent: 50 },
      ]);
      expect(http.get).not.toHaveBeenCalledWith(`/courses/${DATABASE}`);
    });

    test('uses "Untitled course" when M2 will not show the course', async () => {
      http.get.mockImplementation(async (url: string) => {
        if (url === '/content/my-courses') return { data: [myCourse(JAVA, 0)] };
        throw new Error('404');
      });
      expect(await contentApi.getLearnerCourses(LEARNER)).toEqual([
        { courseId: JAVA, title: 'Untitled course', completionPercent: 0 },
      ]);
    });

    test("fails when the learner's courses cannot be loaded", async () => {
      http.get.mockRejectedValue(new Error('500'));
      await expect(contentApi.getLearnerCourses(LEARNER)).rejects.toThrow('500');
    });
  });

  describe('getTrainerCourses (GET /courses/manage)', () => {
    const page = (content: object[], pageNumber: number, totalPages: number) => ({
      data: { content, page: pageNumber, size: 100, totalElements: content.length, totalPages },
    });

    test('keeps id and title', async () => {
      http.get.mockResolvedValue(
        page([{ id: JAVA, title: 'Java Fundamentals', status: 'PUBLISHED' }], 0, 1),
      );
      expect(await contentApi.getTrainerCourses()).toEqual([
        { courseId: JAVA, title: 'Java Fundamentals' },
      ]);
      expect(http.get).toHaveBeenCalledWith('/courses/manage', { params: { page: 0, size: 100 } });
    });

    test('reads every page', async () => {
      http.get
        .mockResolvedValueOnce(page([{ id: JAVA, title: 'Java Fundamentals' }], 0, 2))
        .mockResolvedValueOnce(page([{ id: DATABASE, title: 'Database Essentials' }], 1, 2));
      expect(await contentApi.getTrainerCourses()).toEqual([
        { courseId: JAVA, title: 'Java Fundamentals' },
        { courseId: DATABASE, title: 'Database Essentials' },
      ]);
      expect(http.get).toHaveBeenLastCalledWith('/courses/manage', {
        params: { page: 1, size: 100 },
      });
    });

    test('an empty list when the trainer has no course', async () => {
      http.get.mockResolvedValue(page([], 0, 0));
      expect(await contentApi.getTrainerCourses()).toEqual([]);
      expect(http.get).toHaveBeenCalledTimes(1);
    });
  });
});
