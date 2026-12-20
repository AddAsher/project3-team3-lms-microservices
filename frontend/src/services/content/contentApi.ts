import type { CourseModule, Lesson, LessonProgress } from '../../types/content';
import { apiClient } from '../../api/client';
import type { components as content } from '../../api/types/content-service';
import type { components as course } from '../../api/types/course-service';
import type { ContentImplementation, LearnerCourse, TrainerCourse } from './contentTypes';

type CourseProgressResponse = content['schemas']['CourseProgress'];
type ProgressUpdateResponse = content['schemas']['ProgressUpdate'];
type LearnerCourseResponse = content['schemas']['LearnerCourse'];
type ModuleResponse = content['schemas']['Module'];
type LessonResponse = content['schemas']['Lesson'];
type LessonRequest = content['schemas']['LessonRequest'];
type CourseResponse = course['schemas']['Course'];
type CoursePage = course['schemas']['CoursePage'];

/** course-service's largest page (GET /courses/manage). */
const PAGE_SIZE = 100;

const path = (id: string) => encodeURIComponent(id);

/** Items in the order the trainer arranged them. */
const byPosition = <T extends { position: number }>(items: T[]): T[] =>
  [...items].sort((a, b) => a.position - b.position);

type ProgressRow = content['schemas']['LessonProgress'];

/** The page's progress row from the backend's (a progress update also carries the course's completion). */
const toProgress = ({ lessonId, learnerId, status, completedAt }: ProgressRow): LessonProgress => ({
  lessonId,
  learnerId,
  status,
  completedAt: completedAt ?? null,
});

/** What POST /modules/{id}/lessons expects. Empty optional fields are left out. */
const toLessonRequest = (lesson: Lesson): LessonRequest => ({
  title: lesson.title,
  lessonType: lesson.lessonType,
  resourceUrl: lesson.resourceUrl,
  durationMinutes: lesson.durationMinutes,
  description: lesson.description || undefined,
  required: lesson.required,
});

const toLesson = (lesson: LessonResponse): Lesson => ({
  id: lesson.id,
  moduleId: lesson.moduleId,
  title: lesson.title,
  lessonType: lesson.lessonType,
  description: lesson.description ?? undefined,
  resourceUrl: lesson.resourceUrl,
  durationMinutes: lesson.durationMinutes ?? undefined,
  position: lesson.position,
  required: lesson.required,
});

const toModule = (module: ModuleResponse): CourseModule => ({
  id: module.id,
  courseId: module.courseId,
  title: module.title,
  description: module.description ?? undefined,
  position: module.position,
  lessons: module.lessons.map(toLesson),
});

const getCourseContent = async (courseId: string): Promise<CourseModule[]> =>
  (await apiClient.get<ModuleResponse[]>(`/courses/${path(courseId)}/modules`)).data.map(toModule);

/*
 * Saves the trainer's edited outline. The backend saves one item at a time, so this:
 *   1. asks the backend what it already has,
 *   2. creates every module and lesson it doesn't know yet (they still have temporary ids),
 *   3. sends the full order of lessons in each module, then of the modules,
 *   4. returns the saved outline, with the real ids, so a second save doesn't create them again.
 * Calls run one after another, because each order needs the real ids created before it.
 */
const saveCourseContent = async (
  courseId: string,
  modules: CourseModule[],
): Promise<CourseModule[]> => {
  const saved = await getCourseContent(courseId);
  const savedLessonIds = new Map(
    saved.map((module) => [module.id, new Set(module.lessons.map((lesson) => lesson.id))]),
  );

  const moduleIds: string[] = [];
  for (const module of byPosition(modules)) {
    const known = savedLessonIds.get(module.id); // undefined = a new module
    let moduleId = module.id;
    if (!known) {
      const { data } = await apiClient.post<ModuleResponse>(`/courses/${path(courseId)}/modules`, {
        title: module.title,
        description: module.description || undefined,
      });
      moduleId = data.id;
    }
    moduleIds.push(moduleId);

    const lessonIds: string[] = [];
    for (const lesson of byPosition(module.lessons)) {
      if (known?.has(lesson.id)) {
        lessonIds.push(lesson.id);
      } else {
        const { data } = await apiClient.post<LessonResponse>(
          `/modules/${path(moduleId)}/lessons`,
          toLessonRequest(lesson),
        );
        lessonIds.push(data.id);
      }
    }
    if (lessonIds.length > 0) {
      await apiClient.put(`/modules/${path(moduleId)}/lessons/order`, { ids: lessonIds });
    }
  }
  if (moduleIds.length > 0) {
    await apiClient.put(`/courses/${path(courseId)}/modules/order`, { ids: moduleIds });
  }

  return getCourseContent(courseId);
};

/** The learner's courses with progress (content-service's own copy of their enrolments). */
const getMyCourses = async (): Promise<LearnerCourseResponse[]> =>
  (await apiClient.get<LearnerCourseResponse[]>('/content/my-courses')).data;

/*
 * The learner's courses, each with its title (M2) and percentage (M3). Archived courses are left
 * out: course-service no longer shows them to a learner. The title falls back to "Untitled course"
 * if course-service won't show a course for another reason.
 */
const getLearnerCourses = async (): Promise<LearnerCourse[]> => {
  const courses = (await getMyCourses()).filter(({ courseStatus }) => courseStatus !== 'ARCHIVED');
  return Promise.all(
    courses.map(async ({ courseId, percentComplete }) => ({
      courseId,
      title: await apiClient.get<CourseResponse>(`/courses/${path(courseId)}`).then(
        ({ data }) => data.title,
        () => 'Untitled course',
      ),
      completionPercent: percentComplete,
    })),
  );
};

/** The courses this trainer may edit (M2: their own; every course for an admin), every page. */
const getTrainerCourses = async (): Promise<TrainerCourse[]> => {
  const courses: CourseResponse[] = [];
  for (let page = 0; ; page += 1) {
    const { data } = await apiClient.get<CoursePage>('/courses/manage', {
      params: { page, size: PAGE_SIZE },
    });
    courses.push(...data.content);
    if (page + 1 >= data.totalPages) break;
  }
  return courses.map((item) => ({ courseId: item.id, title: item.title }));
};

const putProgress = async (lessonId: string, status: 'COMPLETED' | 'IN_PROGRESS') =>
  toProgress(
    (
      await apiClient.put<ProgressUpdateResponse>(`/lessons/${path(lessonId)}/progress`, {
        status,
      })
    ).data,
  );

// Real backend calls (VITE_MOCK_CONTENT=false). apiClient adds the login token, and the backend
// works out the learner from it, so learnerId is not sent.
export const contentApi: ContentImplementation = {
  getCourseContent,

  getLearnerProgress: async (_learnerId, courseId) =>
    (
      await apiClient.get<CourseProgressResponse>(`/courses/${path(courseId)}/progress`)
    ).data.lessons.map(toProgress),

  // May the learner study this course? content-service decides from its copy of the enrolments.
  isEnrolled: async (_learnerId, courseId) =>
    (await getMyCourses()).some((enrolled) => enrolled.courseId === courseId),

  markLessonComplete: async (_learnerId, lessonId) => putProgress(lessonId, 'COMPLETED'),

  // Saves that the learner opened the lesson, so the course can resume there next time.
  markLessonStarted: async (_learnerId, lessonId) => putProgress(lessonId, 'IN_PROGRESS'),

  saveCourseContent,
  getLearnerCourses: () => getLearnerCourses(),
  getTrainerCourses,
};
