// contentMock with no M2 mock courses: titles fall back to "Course {id}".
import { contentMock } from './contentMock';

jest.mock('../../mocks/mockCourses', () => ({ __esModule: true, mockCourses: [] }));

describe('contentMock without course titles', () => {
  test('getLearnerCourses names a course it has no title for "Course {id}"', async () => {
    expect(await contentMock.getLearnerCourses(8)).toEqual([
      { courseId: 1, title: 'Course 1', completionPercent: 25 },
    ]);
  });

  test('getTrainerCourses is empty', async () => {
    expect(await contentMock.getTrainerCourses()).toEqual([]);
  });
});
