import type { CourseModule, LessonProgress } from '../types/content';

/**
 * Minutes of study left: the durations of the required lessons this learner hasn't completed.
 * Only required lessons count, the same ones as calculateCompletion, so 100% means 0 minutes left.
 * Lessons without a duration add nothing.
 */
export const calculateMinutesLeft = (modules: CourseModule[], progress: LessonProgress[]): number =>
  modules
    .flatMap((module) => module.lessons)
    .filter((lesson) => lesson.required)
    .filter(
      (lesson) => !progress.some((row) => row.lessonId === lesson.id && row.status === 'COMPLETED'),
    )
    .reduce((total, lesson) => total + (lesson.durationMinutes ?? 0), 0);

/** 45 → "45 min", 60 → "1 h", 75 → "1 h 15 min". */
export const formatMinutes = (minutes: number): string => {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
};
