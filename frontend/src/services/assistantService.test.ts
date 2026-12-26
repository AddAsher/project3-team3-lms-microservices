import type { AxiosAdapter } from 'axios';
import { apiClient } from '../api/client';
import { ASK_TIMEOUT, ASK_TIMEOUT_MS, assistantService } from './assistantService';
import type { AskRequest } from './assistantService';

let mockAssistantMocked = false;
jest.mock('./env', () => ({
  API_BASE_URL: 'http://localhost:8080',
  MOCK_LATENCY_MS: 0,
  get MOCK_ASSISTANT() {
    return mockAssistantMocked;
  },
}));

const answer = { answer: 'A', sources: [], grounded: true, session_id: 's1', request_id: 'r1' };
const adapter = jest.fn<ReturnType<AxiosAdapter>, Parameters<AxiosAdapter>>();

/** Never answers; rejects when the request is aborted, like the browser. */
const hang: AxiosAdapter = (config) =>
  new Promise((_, reject) => {
    (config.signal as AbortSignal).addEventListener('abort', () => reject(new Error('canceled')));
  });

beforeEach(() => {
  mockAssistantMocked = false;
  adapter.mockReset();
  apiClient.defaults.adapter = adapter;
});
afterEach(() => jest.useRealTimers());

test('posts only question, session_id and course_id', async () => {
  adapter.mockImplementation(async (config) => ({
    data: answer,
    status: 200,
    statusText: 'OK',
    headers: {},
    config,
  }));
  const request = {
    question: 'Why?',
    session_id: 's1',
    role: 'ADMIN',
    user_id: '42',
  } as AskRequest;

  await expect(assistantService.ask(request, new AbortController().signal)).resolves.toEqual(
    answer,
  );

  const sent = adapter.mock.calls[0][0];
  expect(sent.method).toBe('post');
  expect(sent.url).toBe('/ask');
  expect(JSON.parse(sent.data as string)).toEqual({ question: 'Why?', session_id: 's1' });
});

test('gives up after 65 seconds with its own error', async () => {
  jest.useFakeTimers();
  adapter.mockImplementation(hang);
  const asked = assistantService.ask({ question: 'Why?' }, new AbortController().signal);
  const failure = expect(asked).rejects.toMatchObject({ status: 0, code: ASK_TIMEOUT });

  await jest.advanceTimersByTimeAsync(ASK_TIMEOUT_MS);
  await failure;
  expect(ASK_TIMEOUT_MS).toBe(65_000);
});

test('aborting the signal cancels the request', async () => {
  adapter.mockImplementation(hang);
  const controller = new AbortController();
  const asked = assistantService.ask({ question: 'Why?' }, controller.signal);
  const failure = expect(asked).rejects.not.toMatchObject({ code: ASK_TIMEOUT });

  await new Promise((resolve) => setTimeout(resolve, 0));
  controller.abort();
  await failure;
});

test('VITE_MOCK_ASSISTANT answers in memory and keeps the session', async () => {
  mockAssistantMocked = true;
  const { signal } = new AbortController();

  const first = await assistantService.ask({ question: 'What do I need?' }, signal);
  const second = await assistantService.ask(
    { question: 'Please abstain', session_id: first.session_id },
    signal,
  );

  expect(first).toMatchObject({ grounded: true, sources: [{ document: 'java-course-guide.md' }] });
  expect(second).toMatchObject({ grounded: false, sources: [], session_id: first.session_id });
  expect(adapter).not.toHaveBeenCalled();
});
