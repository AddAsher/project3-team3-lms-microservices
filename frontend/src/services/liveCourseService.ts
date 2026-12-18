import { apiClient } from '../api/client';
import type { Course } from '../mocks/mockCourses';
import type { CourseDraft } from './courseStorage';

type CourseInput = Omit<CourseDraft, 'id' | 'status' | 'trainerName'>;

function toCatalogueCourse(course: CourseDraft): Course {
  return {
    ...course,
    description: course.description ?? '',
    objectives: course.objectives ?? '',
    prerequisites: course.prerequisites ?? '',
    trainer: course.trainerName,
  };
}

function toRequest({
  title,
  category,
  summary,
  description,
  objectives,
  prerequisites,
  trainerId,
}: CourseDraft): CourseInput {
  return { title, category, summary, description, objectives, prerequisites, trainerId };
}

export const liveCourseService = {
  async categories(): Promise<string[]> {
    return (await apiClient.get<string[]>('/courses/categories')).data;
  },
  async createCategory(name: string): Promise<string> {
    return (await apiClient.post<{ name: string }>('/courses/categories', { name })).data.name;
  },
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
  async create(course: CourseDraft): Promise<void> {
    await apiClient.post('/courses', toRequest(course));
  },
  async edit(course: CourseDraft): Promise<void> {
    await apiClient.put(`/courses/${course.id}`, toRequest(course));
  },
  async changeStatus(id: number, status: 'publish' | 'archive'): Promise<CourseDraft> {
    const path = `/courses/${id}/${status}`;
    const response =
      status === 'publish'
        ? await apiClient.patch<CourseDraft>(path)
        : await apiClient.post<CourseDraft>(path);
    return response.data;
  },
};
