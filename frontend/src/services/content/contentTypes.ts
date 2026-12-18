import type { CourseModule, LessonProgress } from '../../types/content';

/** One course on a learner's Learn page. */
export type LearnerCourse = {
  courseId: number;
  title: string;
  completionPercent: number;
};

/** One course on a trainer's Learn page (a course they can edit). */
export type TrainerCourse = {
  courseId: number;
  title: string;
};

/** What both content implementations (mock and real API) provide. Same signatures for both. */
export type ContentImplementation = {
  getCourseContent: (courseId: number) => Promise<CourseModule[]>;
  getLearnerProgress: (learnerId: string, courseId: number) => Promise<LessonProgress[]>;
  isEnrolled: (learnerId: string, courseId: number) => Promise<boolean>;
  markLessonComplete: (learnerId: string, lessonId: number) => Promise<LessonProgress>;
  markLessonStarted: (learnerId: string, lessonId: number) => Promise<LessonProgress>;
  saveCourseContent: (courseId: number, modules: CourseModule[]) => Promise<CourseModule[]>;
  getLearnerCourses: (learnerId: string) => Promise<LearnerCourse[]>;
  getTrainerCourses: () => Promise<TrainerCourse[]>;
};
