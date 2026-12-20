/*
 * contentService — the only way M3 pages get course content and progress. Pages never know
 * which implementation answers; both have the same signatures.
 *
 *   VITE_MOCK_CONTENT=true   → content/contentMock.ts: in-memory, no backend (Jest, offline demos).
 *   VITE_MOCK_CONTENT=false  → content/contentApi.ts: real calls through apiClient.
 *
 *   getCourseContent    GET /courses/{courseId}/modules
 *   getLearnerProgress  GET /courses/{courseId}/progress
 *   isEnrolled          GET /content/my-courses (content-service's copy of the enrolments)
 *   markLessonComplete  PUT /lessons/{lessonId}/progress  { status: 'COMPLETED' }
 *   markLessonStarted   PUT /lessons/{lessonId}/progress  { status: 'IN_PROGRESS' }
 *   saveCourseContent   POST new modules/lessons, PUT their order, then GET the saved outline
 *   getLearnerCourses   GET /content/my-courses (archived left out) + GET /courses/{id} (M2, the title)
 *   getTrainerCourses   GET /courses/manage (M2, every page)
 */
import type { CourseModule } from '../types/content';
import { MOCK_CONTENT } from './env';
import { contentApi } from './content/contentApi';
import { contentMock } from './content/contentMock';
import type { ContentImplementation } from './content/contentTypes';

export type { LearnerCourse, TrainerCourse } from './content/contentTypes';

/** The implementation in use. Read on every call, so a test can flip MOCK_CONTENT. */
function implementation(): ContentImplementation {
  return MOCK_CONTENT ? contentMock : contentApi;
}

export const getCourseContent = (courseId: string) => implementation().getCourseContent(courseId);

export const getLearnerProgress = (learnerId: string, courseId: string) =>
  implementation().getLearnerProgress(learnerId, courseId);

export const isEnrolled = (learnerId: string, courseId: string) =>
  implementation().isEnrolled(learnerId, courseId);

export const markLessonComplete = (learnerId: string, lessonId: string) =>
  implementation().markLessonComplete(learnerId, lessonId);
export const markLessonStarted = (learnerId: string, lessonId: string) =>
  implementation().markLessonStarted(learnerId, lessonId);

export const saveCourseContent = (courseId: string, modules: CourseModule[]) =>
  implementation().saveCourseContent(courseId, modules);

export const getLearnerCourses = (learnerId: string) =>
  implementation().getLearnerCourses(learnerId);

export const getTrainerCourses = () => implementation().getTrainerCourses();
