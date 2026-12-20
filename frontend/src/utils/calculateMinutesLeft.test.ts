import { calculateMinutesLeft, formatMinutes } from './calculateMinutesLeft';
import type { CourseModule, Lesson, LessonProgress } from '../types/content';

const lesson = (id: number, durationMinutes: number | undefined, required = true): Lesson => ({
  id: String(id),
  moduleId: '1',
  title: `Lesson ${id}`,
  lessonType: 'VIDEO',
  resourceUrl: `https://example.com/${id}`,
  durationMinutes,
  position: id,
  required,
});

const modules: CourseModule[] = [
  { id: '1', courseId: '1', title: 'One', position: 1, lessons: [lesson(1, 10), lesson(2, 20)] },
  {
    id: '2',
    courseId: '1',
    title: 'Two',
    position: 2,
    lessons: [lesson(3, 30), lesson(4, 99, false), lesson(5, undefined)],
  },
];

const completed = (lessonId: number): LessonProgress => ({
  lessonId: String(lessonId),
  learnerId: '00000000-0000-4000-8000-000000000008',
  status: 'COMPLETED',
  completedAt: '2026-12-01T10:00:00Z',
});

describe('calculateMinutesLeft', () => {
  test('adds up every required lesson for a new learner, skipping optional ones', () => {
    expect(calculateMinutesLeft(modules, [])).toBe(60);
  });

  test('leaves out lessons the learner has completed', () => {
    expect(calculateMinutesLeft(modules, [completed(1), completed(3)])).toBe(20);
  });

  test('counts a lesson that is only in progress', () => {
    const inProgress: LessonProgress = {
      ...completed(2),
      status: 'IN_PROGRESS',
      completedAt: null,
    };
    expect(calculateMinutesLeft(modules, [inProgress])).toBe(60);
  });

  test('is 0 when every required lesson is done', () => {
    expect(
      calculateMinutesLeft(modules, [completed(1), completed(2), completed(3), completed(5)]),
    ).toBe(0);
  });

  test('is 0 for a course with no lessons', () => {
    expect(calculateMinutesLeft([], [])).toBe(0);
  });
});

describe('formatMinutes', () => {
  test.each([
    [5, '5 min'],
    [59, '59 min'],
    [60, '1 h'],
    [75, '1 h 15 min'],
    [120, '2 h'],
  ])('%i minutes reads "%s"', (minutes, text) => {
    expect(formatMinutes(minutes)).toBe(text);
  });
});
