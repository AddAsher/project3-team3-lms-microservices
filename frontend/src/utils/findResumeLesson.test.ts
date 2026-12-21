import { findResumeLesson } from './findResumeLesson';
import type { CourseModule, Lesson, LessonProgress, ProgressStatus } from '../types/content';

const lesson = (id: number, position: number): Lesson => ({
  id: String(id),
  moduleId: '1',
  title: `Lesson ${id}`,
  lessonType: 'ARTICLE',
  resourceUrl: `https://example.com/${id}`,
  position,
  required: true,
});

// Module 2 comes first by position, and its lessons are listed out of order on purpose.
const modules: CourseModule[] = [
  { id: '1', courseId: '1', title: 'Second', position: 2, lessons: [lesson(3, 1)] },
  { id: '2', courseId: '1', title: 'First', position: 1, lessons: [lesson(2, 2), lesson(1, 1)] },
];

const row = (lessonId: number, status: ProgressStatus): LessonProgress => ({
  lessonId: String(lessonId),
  learnerId: '00000000-0000-4000-8000-000000000008',
  status,
  completedAt: null,
});

describe('findResumeLesson', () => {
  test('starts a new learner on the first lesson in course order', () => {
    expect(findResumeLesson(modules, [])?.id).toBe('1');
  });

  test('skips lessons the learner has completed', () => {
    expect(findResumeLesson(modules, [row(1, 'COMPLETED')])?.id).toBe('2');
  });

  test('prefers a lesson the learner started but did not finish', () => {
    expect(findResumeLesson(modules, [row(3, 'IN_PROGRESS')])?.id).toBe('3');
  });

  test('treats NOT_STARTED like no progress at all', () => {
    expect(findResumeLesson(modules, [row(1, 'NOT_STARTED')])?.id).toBe('1');
  });

  test('goes back to the first lesson when everything is completed', () => {
    const done = [row(1, 'COMPLETED'), row(2, 'COMPLETED'), row(3, 'COMPLETED')];
    expect(findResumeLesson(modules, done)?.id).toBe('1');
  });

  test('returns undefined for a course with no lessons', () => {
    expect(findResumeLesson([], [])).toBeUndefined();
  });
});
