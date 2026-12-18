import type { CourseModule, Lesson, LessonProgress } from '../../types/content';
import { apiClient } from '../../api/client';
import { toApiError } from '../../api/errors';
import type { ContentImplementation } from './contentTypes';

/** GET /courses/{id}/progress: the learner's rows plus the backend's own percentage. */
type CourseProgressResponse = {
  courseId: number;
  learnerId: string;
  completionPercent: number;
  lessons: LessonProgress[];
};

/** A course from M2 (GET /courses/{id}, GET /courses/managed). Only the fields M3 needs. */
type CourseSummary = {
  id: number;
  title: string;
};

/** One row of GET /enrollments (M4). Only the fields M3 needs. */
type EnrolmentResponse = {
  courseId: number;
  status: 'ENROLLED' | 'UNENROLLED' | 'COMPLETED';
};

type CurrentCourseEnrolmentResponse = {
  status: 'PENDING' | 'CONFIRMED' | 'REJECTED' | 'COMPLETED';
};

/** Items in the order the trainer arranged them. */
const byPosition = <T extends { position: number }>(items: T[]): T[] =>
  [...items].sort((a, b) => a.position - b.position);

/** What POST /modules/{id}/lessons expects (LessonRequest on the backend). */
const toLessonRequest = (lesson: Lesson) => ({
  title: lesson.title,
  lessonType: lesson.lessonType,
  resourceUrl: lesson.resourceUrl,
  durationMinutes: lesson.durationMinutes,
  description: lesson.description,
  required: lesson.required,
});

const getCourseContent = async (courseId: number): Promise<CourseModule[]> =>
  (await apiClient.get<CourseModule[]>(`/courses/${courseId}/modules`)).data;

/*
 * Saves the trainer's edited outline. The backend saves one item at a time, so this:
 *   1. asks the backend what it already has,
 *   2. creates every module and lesson it doesn't know yet (they still have temporary ids),
 *   3. sends the full order of lessons in each module, then of the modules,
 *   4. returns the saved outline, with the real ids, so a second save doesn't create them again.
 * Calls run one after another, because each order needs the real ids created before it.
 */
const saveCourseContent = async (
  courseId: number,
  modules: CourseModule[],
): Promise<CourseModule[]> => {
  const saved = await getCourseContent(courseId);
  const savedLessonIds = new Map(
    saved.map((module) => [module.id, new Set(module.lessons.map((lesson) => lesson.id))]),
  );

  const moduleIds: number[] = [];
  for (const module of byPosition(modules)) {
    const known = savedLessonIds.get(module.id); // undefined = a new module
    let moduleId = module.id;
    if (!known) {
      const { data } = await apiClient.post<CourseModule>(`/courses/${courseId}/modules`, {
        title: module.title,
        description: module.description,
      });
      moduleId = data.id;
    }
    moduleIds.push(moduleId);

    const lessonIds: number[] = [];
    for (const lesson of byPosition(module.lessons)) {
      if (known?.has(lesson.id)) {
        lessonIds.push(lesson.id);
      } else {
        const { data } = await apiClient.post<Lesson>(
          `/modules/${moduleId}/lessons`,
          toLessonRequest(lesson),
        );
        lessonIds.push(data.id);
      }
    }
    if (lessonIds.length > 0) {
      await apiClient.put(`/modules/${moduleId}/lessons/order`, { ids: lessonIds });
    }
  }
  if (moduleIds.length > 0) {
    await apiClient.put(`/courses/${courseId}/modules/order`, { ids: moduleIds });
  }

  return getCourseContent(courseId);
};

/*
 * The learner's enrolled courses (M4), each with its title (M2) and percentage (M3). The title
 * falls back to "Course {id}" when M2 won't show the course (for example, it was archived).
 */
const getLearnerCourses = async () => {
  const { data } = await apiClient.get<EnrolmentResponse[]>('/enrollments');
  const active = data.filter((enrolment) => enrolment.status !== 'UNENROLLED');
  return Promise.all(
    active.map(async ({ courseId }) => {
      const [title, progress] = await Promise.all([
        apiClient.get<CourseSummary>(`/courses/${courseId}`).then(
          ({ data: course }) => course.title,
          () => `Course ${courseId}`,
        ),
        apiClient.get<CourseProgressResponse>(`/courses/${courseId}/progress`),
      ]);
      return { courseId, title, completionPercent: progress.data.completionPercent };
    }),
  );
};

/** The courses this trainer may edit (M2: their own; every course for an admin). */
const getTrainerCourses = async () =>
  (await apiClient.get<CourseSummary[]>('/courses/managed')).data.map((course) => ({
    courseId: course.id,
    title: course.title,
  }));

// Real backend calls (VITE_MOCK_CONTENT=false). apiClient adds the login token, and the backend
// works out the learner from it, so learnerId is not sent.
export const contentApi: ContentImplementation = {
  getCourseContent,

  getLearnerProgress: async (_learnerId, courseId) =>
    (await apiClient.get<CourseProgressResponse>(`/courses/${courseId}/progress`)).data.lessons,

  // Asks M4 whether the current learner has access to this course.
  isEnrolled: async (_learnerId, courseId) => {
    try {
      const { data } = await apiClient.get<CurrentCourseEnrolmentResponse>(
        `/courses/${courseId}/enrolments/me`,
      );
      return data.status === 'CONFIRMED' || data.status === 'COMPLETED';
    } catch (error) {
      if (toApiError(error).status === 404) return false;
      throw error;
    }
  },

  markLessonComplete: async (_learnerId, lessonId) =>
    (
      await apiClient.put<LessonProgress>(`/lessons/${lessonId}/progress`, {
        status: 'COMPLETED',
      })
    ).data,

  // Saves that the learner opened the lesson, so the course can resume there next time.
  markLessonStarted: async (_learnerId, lessonId) =>
    (
      await apiClient.put<LessonProgress>(`/lessons/${lessonId}/progress`, {
        status: 'IN_PROGRESS',
      })
    ).data,

  saveCourseContent,
  getLearnerCourses,
  getTrainerCourses,
};
