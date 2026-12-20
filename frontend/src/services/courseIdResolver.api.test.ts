import { apiClient } from '../api/client';
import { resolveBackendCourseId } from './courseIdResolver';

describe('courseIdResolver API mode', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    localStorage.clear();
  });

  test('maps the Java Fundamentals demo ID to its unique backend UUID', async () => {
    const courseId = '00000000-0000-4000-8100-000000000001';
    const get = jest.spyOn(apiClient, 'get').mockResolvedValue({
      data: { content: [{ id: courseId, title: 'Java Fundamentals' }] },
    });

    await expect(resolveBackendCourseId(1)).resolves.toBe(courseId);
    expect(get).toHaveBeenCalledWith('/courses', {
      params: { q: 'Java Fundamentals', page: 0, size: 100 },
    });
  });

  test('passes through backend UUIDs without searching the catalogue', async () => {
    const get = jest.spyOn(apiClient, 'get');
    const courseId = 'c8c0b21c-c7bc-4b67-8f5c-b93d432aef61';

    await expect(resolveBackendCourseId(courseId)).resolves.toBe(courseId);
    expect(get).not.toHaveBeenCalled();
  });

  test('does not guess when a demo title has no backend match', async () => {
    jest.spyOn(apiClient, 'get').mockResolvedValue({ data: { content: [] } });

    await expect(resolveBackendCourseId(1)).rejects.toThrow(
      'The course Java Fundamentals was not found in the backend.',
    );
  });
});
