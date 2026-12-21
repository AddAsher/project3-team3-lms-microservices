import type { ContentImplementation } from './contentTypes';
import { mockEnrolments, mockModules, mockProgress } from '../../mocks/contentMocks';
import { mockCourses } from '../../mocks/mockCourses';
import { calculateCompletion } from '../../utils/calculateCompletion';

// The mock courses (M2) still have number ids; the content mocks use the same numbers as strings.
const courseTitle = (courseId: string) =>
  mockCourses.find((course) => String(course.id) === courseId)?.title ?? `Course ${courseId}`;

// In-memory content (VITE_MOCK_CONTENT=true): Jest and demos without a backend.
export const contentMock: ContentImplementation = {
  getCourseContent: async (courseId) =>
    mockModules.filter((module) => module.courseId === courseId),

  // The mock keeps one learner's rows for every course, so courseId is not needed here.
  getLearnerProgress: async (learnerId) =>
    mockProgress.filter((row) => row.learnerId === learnerId),

  isEnrolled: async (learnerId, courseId) =>
    mockEnrolments.some(
      (enrolment) => enrolment.learnerId === learnerId && enrolment.courseId === courseId,
    ),

  // Pretends to save: builds the COMPLETED row and hands it back.
  markLessonComplete: async (learnerId, lessonId) => ({
    lessonId,
    learnerId,
    status: 'COMPLETED',
    completedAt: new Date().toISOString(),
  }),

  // Pretends to save: builds the IN_PROGRESS row and hands it back.
  markLessonStarted: async (learnerId, lessonId) => ({
    lessonId,
    learnerId,
    status: 'IN_PROGRESS',
    completedAt: null,
  }),

  // Pretends to save and hands the modules back.
  saveCourseContent: async (courseId, modules) =>
    modules.map((module) => ({ ...module, courseId })),

  // The learner's enrolled courses, with the same percentage the course page shows.
  getLearnerCourses: async (learnerId) => {
    const progress = mockProgress.filter((row) => row.learnerId === learnerId);
    return mockEnrolments
      .filter((enrolment) => enrolment.learnerId === learnerId)
      .map(({ courseId }) => ({
        courseId,
        title: courseTitle(courseId),
        completionPercent: calculateCompletion(
          mockModules.filter((module) => module.courseId === courseId),
          progress,
        ),
      }));
  },

  // The mock courses have no trainer ids, so a mock trainer can edit every course.
  getTrainerCourses: async () =>
    mockCourses.map((course) => ({ courseId: String(course.id), title: course.title })),
};
