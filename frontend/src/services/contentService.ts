/*
 * contentService — the only way M3 pages get course content and progress. Pages never know
 * which implementation answers; both have the same signatures.
 *
 *   VITE_USE_MOCK_API=true  → content/contentMock.ts: in-memory, no backend (Jest, offline demos).
 *   VITE_USE_MOCK_API=false → content/contentApi.ts: real calls through apiClient.
 *
 *   getCourseContent    GET /courses/{courseId}/modules
 *   getLearnerProgress  GET /courses/{courseId}/progress
 *   isEnrolled          GET /enrollments (M4)
 *   markLessonComplete  PUT /lessons/{lessonId}/progress  { status: 'COMPLETED' }
 *   markLessonStarted   PUT /lessons/{lessonId}/progress  { status: 'IN_PROGRESS' }
 *   saveCourseContent   POST new modules/lessons, PUT their order, then GET the saved outline
 *   getLearnerCourses   GET /enrollments (M4) + GET /courses/{id} (M2) + GET /courses/{id}/progress
 *   getTrainerCourses   GET /courses/managed (M2)
 */
import type { CourseModule } from '../types/content';
import { USE_MOCK_API } from './env';
import { contentApi } from './content/contentApi';
import { contentMock } from './content/contentMock';
import type { ContentImplementation } from './content/contentTypes';

export type { LearnerCourse, TrainerCourse } from './content/contentTypes';

/** The implementation in use. Read on every call, so a test can flip USE_MOCK_API. */
function implementation(): ContentImplementation {
  return USE_MOCK_API ? contentMock : contentApi;
}

export const getCourseContent = (courseId: number) => implementation().getCourseContent(courseId);

export const getLearnerProgress = (learnerId: number, courseId: number) =>
  implementation().getLearnerProgress(learnerId, courseId);

export const isEnrolled = (learnerId: number, courseId: number) =>
  implementation().isEnrolled(learnerId, courseId);

export const markLessonComplete = (learnerId: number, lessonId: number) =>
  implementation().markLessonComplete(learnerId, lessonId);
export const markLessonStarted = (learnerId: number, lessonId: number) =>
  implementation().markLessonStarted(learnerId, lessonId);

export const saveCourseContent = (courseId: number, modules: CourseModule[]) =>
  implementation().saveCourseContent(courseId, modules);

export const getLearnerCourses = (learnerId: number) =>
  implementation().getLearnerCourses(learnerId);

export const getTrainerCourses = () => implementation().getTrainerCourses();
