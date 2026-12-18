// contentService delegates every call to contentMock or contentApi, picked by MOCK_CONTENT.
import { contentApi } from './content/contentApi';
import { contentMock } from './content/contentMock';
import * as contentService from './contentService';

let mockUseMockApi = true;
jest.mock('./env', () => ({
  __esModule: true,
  API_BASE_URL: 'http://localhost:8080',
  IS_DEV: true,
  MOCK_LATENCY_MS: 0,
  get MOCK_CONTENT() {
    return mockUseMockApi;
  },
}));

const calls: [keyof typeof contentMock, unknown[]][] = [
  ['getCourseContent', [1]],
  ['getLearnerProgress', ['00000000-0000-4000-8000-000000000008', 1]],
  ['isEnrolled', ['00000000-0000-4000-8000-000000000008', 1]],
  ['markLessonComplete', ['00000000-0000-4000-8000-000000000008', 102]],
  ['markLessonStarted', ['00000000-0000-4000-8000-000000000008', 102]],
  ['saveCourseContent', [1, []]],
  ['getLearnerCourses', ['00000000-0000-4000-8000-000000000008']],
  ['getTrainerCourses', []],
];

describe('contentService switch', () => {
  afterEach(() => jest.restoreAllMocks());

  test.each(calls)('%s uses the mock when MOCK_CONTENT is true', async (method, args) => {
    mockUseMockApi = true;
    const mock = jest.spyOn(contentMock, method).mockResolvedValue(undefined as never);
    const api = jest.spyOn(contentApi, method).mockResolvedValue(undefined as never);
    await (contentService[method] as (...a: unknown[]) => Promise<unknown>)(...args);
    expect(mock).toHaveBeenCalledWith(...args);
    expect(api).not.toHaveBeenCalled();
  });

  test.each(calls)('%s uses the real API when MOCK_CONTENT is false', async (method, args) => {
    mockUseMockApi = false;
    const mock = jest.spyOn(contentMock, method).mockResolvedValue(undefined as never);
    const api = jest.spyOn(contentApi, method).mockResolvedValue(undefined as never);
    await (contentService[method] as (...a: unknown[]) => Promise<unknown>)(...args);
    expect(api).toHaveBeenCalledWith(...args);
    expect(mock).not.toHaveBeenCalled();
  });
});
