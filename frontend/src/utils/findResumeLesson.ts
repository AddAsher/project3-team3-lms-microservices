import type { CourseModule, Lesson, LessonProgress } from '../types/content';

// Smallest position first. Copies the list so the original isn't changed.
const byPosition = <T extends { position: number }>(items: T[]) =>
  [...items].sort((a, b) => a.position - b.position);

/**
 * The lesson a learner should land on when they open a course ("resume where you left off"):
 * the first lesson they started but didn't finish, otherwise the first one they haven't finished,
 * otherwise (everything done) the very first lesson. Undefined when the course has no lessons.
 */
export const findResumeLesson = (
  modules: CourseModule[],
  progress: LessonProgress[],
): Lesson | undefined => {
  const lessons = byPosition(modules).flatMap((module) => byPosition(module.lessons));
  const statusOf = (lesson: Lesson) => progress.find((row) => row.lessonId === lesson.id)?.status;

  return (
    lessons.find((lesson) => statusOf(lesson) === 'IN_PROGRESS') ??
    lessons.find((lesson) => statusOf(lesson) !== 'COMPLETED') ??
    lessons[0]
  );
};
