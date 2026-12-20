import { apiClient } from '../api/client';
import type { components } from '../api/types/course-service';

export type Course = components['schemas']['Course'];
export type CoursePage = components['schemas']['CoursePage'];
export type CourseRequest = components['schemas']['CourseRequest'];

export const courseApi = {
  read<T>(path: string, signal: AbortSignal) {
    return apiClient.get<T>(path, { signal });
  },
  save(body: CourseRequest, courseId?: string) {
    return courseId
      ? apiClient.put('/courses/' + courseId, body)
      : apiClient.post('/courses', body);
  },
  transition(courseId: string, action: 'publish' | 'archive') {
    return apiClient.patch<Course>('/courses/' + courseId + '/' + action);
  },
};
