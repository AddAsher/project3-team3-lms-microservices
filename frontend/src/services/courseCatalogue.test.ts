import { getPublishedCourseById, getPublishedCourses } from './courseCatalogue';
import { changeCourseStatus, saveDraftCourse } from './courseStorage';
import type { CourseDraft } from './courseStorage';

const course: CourseDraft = {
  id: 10001,
  title: 'Course lifecycle example',
  category: 'Programming',
  summary: 'A course for testing published catalogue visibility.',
  description: '',
  objectives: '',
  prerequisites: '',
  status: 'DRAFT',
  trainerId: '00000000-0000-4000-8000-000000000001',
  trainerName: 'Alex Johnson',
};

beforeEach(() => localStorage.clear());

test('shows a saved course only while published, including on direct lookup', () => {
  saveDraftCourse(course);
  expect(getPublishedCourseById(course.id)).toBeUndefined();

  expect(changeCourseStatus(course.id, 'PUBLISHED')).toBe(true);
  expect(getPublishedCourseById(course.id)).toMatchObject({
    title: course.title,
    trainer: course.trainerName,
    status: 'PUBLISHED',
  });

  expect(changeCourseStatus(course.id, 'ARCHIVED')).toBe(true);
  expect(getPublishedCourseById(course.id)).toBeUndefined();
});

test('keeps the seeded catalogue and handles older published records without a trainer name', () => {
  saveDraftCourse({ ...course, status: 'PUBLISHED', trainerName: '' });

  expect(getPublishedCourses()).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ title: 'Java Fundamentals', status: 'PUBLISHED' }),
      expect.objectContaining({ id: course.id, trainer: 'Not assigned' }),
    ]),
  );
  expect(getPublishedCourses().every(({ status }) => status === 'PUBLISHED')).toBe(true);
});
