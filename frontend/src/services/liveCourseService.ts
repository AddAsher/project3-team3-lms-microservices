import { apiClient } from '../api/client';
import type { Course } from '../mocks/mockCourses';
import type { CourseDraft } from './courseStorage';

function toCatalogueCourse(course: CourseDraft): Course {
  return {
    ...course,
    description: course.description ?? '',
    objectives: course.objectives ?? '',
    prerequisites: course.prerequisites ?? '',
    trainer: course.trainerName,
  };
}

export const liveCourseService = {
  async catalogue(): Promise<Course[]> {
    const { data } = await apiClient.get<CourseDraft[]>('/courses');
    return data.map(toCatalogueCourse);
  },
  async published(id: number): Promise<Course> {
    const { data } = await apiClient.get<CourseDraft>(`/courses/${id}`);
    return toCatalogueCourse(data);
  },
  async managed(): Promise<CourseDraft[]> {
    return (await apiClient.get<CourseDraft[]>('/courses/managed')).data;
  },
};
