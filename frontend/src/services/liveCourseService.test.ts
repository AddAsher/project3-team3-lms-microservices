import { apiClient } from '../api/client';
import { liveCourseService } from './liveCourseService';

afterEach(() => jest.restoreAllMocks());

const course = {
  id: 7,
  title: 'Course',
  category: 'Programming',
  summary: 'Summary',
  trainerId: 'trainer',
  trainerName: 'Trainer name',
  status: 'PUBLISHED',
};

test('keeps legacy course cards readable when optional descriptions are omitted', async () => {
  const get = jest.spyOn(apiClient, 'get').mockResolvedValue({ data: [course] });
  await expect(liveCourseService.catalogue()).resolves.toEqual([
    { ...course, trainer: course.trainerName, description: '', objectives: '', prerequisites: '' },
  ]);
  expect(get).toHaveBeenCalledWith('/courses');
});

test('preserves descriptive fields in the legacy course detail', async () => {
  const detailed = {
    ...course,
    description: 'Description',
    objectives: 'Goals',
    prerequisites: 'None',
  };
  const get = jest.spyOn(apiClient, 'get').mockResolvedValue({ data: detailed });
  await expect(liveCourseService.published(course.id)).resolves.toEqual({
    ...detailed,
    trainer: course.trainerName,
  });
  expect(get).toHaveBeenCalledWith('/courses/7');
});

test('returns the managed records unchanged for legacy assignment selection', async () => {
  const get = jest.spyOn(apiClient, 'get').mockResolvedValue({ data: [course] });
  await expect(liveCourseService.managed()).resolves.toEqual([course]);
  expect(get).toHaveBeenCalledWith('/courses/managed');
});
