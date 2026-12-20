import { apiClient } from '../api/client';
import { getPublishedCourseById, getPublishedCourses } from './courseCatalogue';

type CourseCataloguePage = {
  content: Array<{ id: string; title: string }>;
};

export type BackendCourseSummary = {
  id: string;
  title: string;
  description?: string | null;
  status?: string;
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function resolveBackendCourseId(
  courseId: number | string,
  courseTitle?: string,
): Promise<string> {
  const value = String(courseId);
  if (UUID_PATTERN.test(value)) return value;

  const numericId = /^\d+$/.test(value) ? Number(value) : Number.NaN;
  const title =
    courseTitle ??
    (Number.isSafeInteger(numericId) ? getPublishedCourseById(numericId)?.title : undefined);
  if (!title) {
    throw new Error('The course could not be matched to a backend course.');
  }

  const { data } = await apiClient.get<CourseCataloguePage>('/courses', {
    params: { q: title, page: 0, size: 100 },
  });
  const normalizedTitle = title.trim().toLowerCase();
  const matches = data.content.filter(
    (course) =>
      course.title.trim().toLowerCase() === normalizedTitle && UUID_PATTERN.test(course.id),
  );
  if (matches.length !== 1) {
    throw new Error(
      matches.length === 0
        ? `The course ${title} was not found in the backend.`
        : `The course ${title} matches more than one backend course.`,
    );
  }
  return matches[0].id;
}

export async function getBackendCourseSummary(courseId: string): Promise<BackendCourseSummary> {
  const { data } = await apiClient.get<BackendCourseSummary>(
    `/courses/${encodeURIComponent(courseId)}`,
  );
  return data;
}

export function getPublishedCourseByTitle(title: string) {
  const normalizedTitle = title.trim().toLowerCase();
  return getPublishedCourses().find(
    (course) => course.title.trim().toLowerCase() === normalizedTitle,
  );
}
