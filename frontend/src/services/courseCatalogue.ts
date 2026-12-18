import { mockCourses } from '../mocks/mockCourses';
import type { Course } from '../mocks/mockCourses';
import { getDraftCourses } from './courseStorage';

/** Returns the frontend-only course records that learners are allowed to see. */
export function getPublishedCourses(): Course[] {
  const savedPublishedCourses = getDraftCourses()
    .filter((course) => course.status === 'PUBLISHED')
    .map((course) => ({
      id: course.id,
      title: course.title,
      category: course.category,
      trainer: course.trainerName || 'Not assigned',
      summary: course.summary,
      description: course.description,
      objectives: course.objectives,
      prerequisites: course.prerequisites,
      status: course.status,
    }));

  return [
    ...mockCourses.filter((course) => course.status === 'PUBLISHED'),
    ...savedPublishedCourses,
  ];
}

export function getPublishedCourseById(courseId: number): Course | undefined {
  return getPublishedCourses().find((course) => course.id === courseId);
}
