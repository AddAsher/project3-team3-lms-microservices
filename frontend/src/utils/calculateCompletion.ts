import type { CourseModule, LessonProgress } from '../types/content';

// Percentage (0-100) of required lessons this learner has completed.
export const calculateCompletion = (
  modules: CourseModule[],
  progress: LessonProgress[],
): number => {
  const allLessons = modules.flatMap((module) => module.lessons);
  const requiredLessons = allLessons.filter((lesson) => lesson.required);

  if (requiredLessons.length === 0) {
    return 0;
  }

  const completedLessons = requiredLessons.filter((lesson) =>
    progress.some((row) => row.lessonId === lesson.id && row.status === 'COMPLETED'),
  );

  // Round down so the result only reaches 100 when everything is done.
  return Math.floor((completedLessons.length / requiredLessons.length) * 100);
};
