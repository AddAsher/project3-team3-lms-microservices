import type { CourseModule, LessonProgress } from '../../types/content';

/** One course on a learner's Learn page. */
export type LearnerCourse = {
  courseId: string;
  title: string;
  completionPercent: number;
};

/** One course on a trainer's Learn page (a course they can edit). */
export type TrainerCourse = {
  courseId: string;
  title: string;
};

/** What both content implementations (mock and real API) provide. Same signatures for both. */
export type ContentImplementation = {
  getCourseContent: (courseId: string) => Promise<CourseModule[]>;
  getLearnerProgress: (learnerId: string, courseId: string) => Promise<LessonProgress[]>;
  isEnrolled: (learnerId: string, courseId: string) => Promise<boolean>;
  markLessonComplete: (learnerId: string, lessonId: string) => Promise<LessonProgress>;
  markLessonStarted: (learnerId: string, lessonId: string) => Promise<LessonProgress>;
  saveCourseContent: (courseId: string, modules: CourseModule[]) => Promise<CourseModule[]>;
  getLearnerCourses: (learnerId: string) => Promise<LearnerCourse[]>;
  getTrainerCourses: () => Promise<TrainerCourse[]>;
};
