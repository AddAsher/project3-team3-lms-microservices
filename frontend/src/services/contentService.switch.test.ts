// contentService delegates every call to contentMock or contentApi, picked by USE_MOCK_API.
import { contentApi } from './content/contentApi';
import { contentMock } from './content/contentMock';
import * as contentService from './contentService';

let mockUseMockApi = true;
jest.mock('./env', () => ({
  __esModule: true,
  API_BASE_URL: 'http://localhost:8080/api/v1',
  IS_DEV: true,
  MOCK_LATENCY_MS: 0,
  get USE_MOCK_API() {
    return mockUseMockApi;
  },
}));

const calls: [keyof typeof contentMock, unknown[]][] = [
  ['getCourseContent', [1]],
  ['getLearnerProgress', [8, 1]],
  ['isEnrolled', [8, 1]],
  ['markLessonComplete', [8, 102]],
  ['markLessonStarted', [8, 102]],
  ['saveCourseContent', [1, []]],
  ['getLearnerCourses', [8]],
  ['getTrainerCourses', []],
];

describe('contentService switch', () => {
  afterEach(() => jest.restoreAllMocks());

  test.each(calls)('%s uses the mock when USE_MOCK_API is true', async (method, args) => {
    mockUseMockApi = true;
    const mock = jest.spyOn(contentMock, method).mockResolvedValue(undefined as never);
    const api = jest.spyOn(contentApi, method).mockResolvedValue(undefined as never);
    await (contentService[method] as (...a: unknown[]) => Promise<unknown>)(...args);
    expect(mock).toHaveBeenCalledWith(...args);
    expect(api).not.toHaveBeenCalled();
  });

  test.each(calls)('%s uses the real API when USE_MOCK_API is false', async (method, args) => {
    mockUseMockApi = false;
    const mock = jest.spyOn(contentMock, method).mockResolvedValue(undefined as never);
    const api = jest.spyOn(contentApi, method).mockResolvedValue(undefined as never);
    await (contentService[method] as (...a: unknown[]) => Promise<unknown>)(...args);
    expect(api).toHaveBeenCalledWith(...args);
    expect(mock).not.toHaveBeenCalled();
  });
});
