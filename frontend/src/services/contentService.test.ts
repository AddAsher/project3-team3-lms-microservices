import {
  getCourseContent,
  getLearnerCourses,
  getLearnerProgress,
  getTrainerCourses,
  isEnrolled,
  markLessonComplete,
  markLessonStarted,
  saveCourseContent,
} from './contentService';
import { mockModules } from '../mocks/contentMocks';

describe('getCourseContent', () => {
  test('returns the modules for a course', async () => {
    const modules = await getCourseContent('1');
    expect(modules).toHaveLength(2);
    expect(modules[0].title).toBe('Java Basics');
  });

  test('returns an empty array for an unknown course', async () => {
    expect(await getCourseContent('999')).toEqual([]);
  });
});

describe('getLearnerProgress', () => {
  test("returns the learner's progress rows", async () => {
    const progress = await getLearnerProgress('00000000-0000-4000-8000-000000000008', '1');
    expect(progress).toHaveLength(2);
    expect(progress[0].lessonId).toBe('101');
  });

  test('returns an empty array for an unknown learner', async () => {
    expect(await getLearnerProgress('00000000-0000-4000-8000-000000000999', '1')).toEqual([]);
  });
});

describe('isEnrolled', () => {
  test('returns true when the learner is enrolled in the course', async () => {
    expect(await isEnrolled('00000000-0000-4000-8000-000000000008', '1')).toBe(true);
  });

  test('returns false when the learner is not enrolled', async () => {
    expect(await isEnrolled('00000000-0000-4000-8000-000000000002', '1')).toBe(false);
    expect(await isEnrolled('00000000-0000-4000-8000-000000000008', '2')).toBe(false);
  });
});

describe('saveCourseContent', () => {
  test('hands back the saved modules for the course', async () => {
    const saved = await saveCourseContent('1', mockModules);
    expect(saved).toHaveLength(2);
    expect(saved.every((module) => module.courseId === '1')).toBe(true);
  });
});

describe('markLessonComplete', () => {
  test('returns a COMPLETED progress row with a completion time', async () => {
    const row = await markLessonComplete('00000000-0000-4000-8000-000000000008', '102');
    expect(row).toMatchObject({
      lessonId: '102',
      learnerId: '00000000-0000-4000-8000-000000000008',
      status: 'COMPLETED',
    });
    expect(row.completedAt).not.toBeNull();
  });
});

describe('markLessonStarted', () => {
  test('returns an IN_PROGRESS progress row with no completion time', async () => {
    expect(await markLessonStarted('00000000-0000-4000-8000-000000000008', '201')).toEqual({
      lessonId: '201',
      learnerId: '00000000-0000-4000-8000-000000000008',
      status: 'IN_PROGRESS',
      completedAt: null,
    });
  });
});

describe('getLearnerCourses', () => {
  test("returns the learner's enrolled courses with title and percentage", async () => {
    expect(await getLearnerCourses('00000000-0000-4000-8000-000000000008')).toEqual([
      { courseId: '1', title: 'Java Fundamentals', completionPercent: 25 },
    ]);
  });

  test('returns an empty array for a learner with no enrolments', async () => {
    expect(await getLearnerCourses('00000000-0000-4000-8000-000000000999')).toEqual([]);
  });
});

describe('getTrainerCourses', () => {
  test('returns every mock course with its id and title', async () => {
    const courses = await getTrainerCourses();
    expect(courses[0]).toEqual({ courseId: '1', title: 'Java Fundamentals' });
    expect(courses.length).toBeGreaterThan(1);
  });
});
