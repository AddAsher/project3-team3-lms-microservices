import { calculateCompletion } from './calculateCompletion';
import { mockModules, mockProgress } from '../mocks/contentMocks';
import type { LessonProgress } from '../types/content';

const completed = (lessonId: number): LessonProgress => ({
  lessonId: String(lessonId),
  learnerId: '00000000-0000-4000-8000-000000000001',
  status: 'COMPLETED',
  completedAt: '2026-11-27T10:00:00Z',
});

describe('calculateCompletion', () => {
  test('counts only required lessons that are completed', () => {
    expect(calculateCompletion(mockModules, mockProgress)).toBe(25);
  });

  test('returns 0 when the learner has no progress', () => {
    expect(calculateCompletion(mockModules, [])).toBe(0);
  });

  test('returns 0 when the course has no lessons', () => {
    expect(calculateCompletion([], mockProgress)).toBe(0);
  });

  test('returns 100 when every required lesson is completed', () => {
    const progress = [completed(101), completed(102), completed(201), completed(202)];
    expect(calculateCompletion(mockModules, progress)).toBe(100);
  });
});
