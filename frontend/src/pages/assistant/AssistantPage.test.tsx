// The page against the real service and API client, with a fake gateway (axios adapter).
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AxiosError } from 'axios';
import type { AxiosAdapter, AxiosResponse, InternalAxiosRequestConfig } from 'axios';
import { apiClient, onSessionEnd } from '../../api/client';
import AssistantPage from './AssistantPage';

jest.mock('../../services/env', () => ({
  ...jest.requireActual('../../__mocks__/envMock'),
  MOCK_ASSISTANT: false,
}));

type Reply = (config: InternalAxiosRequestConfig) => AxiosResponse | Promise<AxiosResponse>;

const gateway = jest.fn<ReturnType<AxiosAdapter>, Parameters<AxiosAdapter>>();

const reply =
  (data: object): Reply =>
  (config) => ({ data, status: 200, statusText: 'OK', headers: {}, config });

const answered = (overrides: object = {}) =>
  reply({
    answer: 'You need basic programming knowledge.',
    sources: [
      {
        document: 'java-course-guide.pdf',
        page: 4,
        section: 'Prerequisites',
        chunk_id: 'java-004',
      },
      { document: 'learning-policy.md', chunk_id: 'policy-001' },
    ],
    grounded: true,
    session_id: 'session-1',
    request_id: 'req-1',
    ...overrides,
  });

const failed =
  (status: number, code: string, extra: object = {}, headers: object = {}): Reply =>
  (config) => {
    const response = {
      data: {
        status,
        code,
        message: `${code} text`,
        traceId: 'trace-7',
        fieldErrors: [],
        ...extra,
      },
      status,
      statusText: '',
      headers,
      config,
    } as AxiosResponse;
    throw new AxiosError('failed', 'ERR', config, {}, response);
  };

const offline: Reply = (config) => {
  throw new AxiosError('Network Error', 'ERR_NETWORK', config, {});
};

/** A reply the test releases itself, and which rejects when the page cancels the request. */
function held(result: Reply = answered()) {
  let release = () => {};
  let signal: AbortSignal | undefined;
  const answer: Reply = (config) => {
    signal = config.signal as AbortSignal;
    return new Promise((resolve, reject) => {
      release = () => resolve(result(config));
      signal!.addEventListener('abort', () => reject(new Error('canceled')));
    });
  };
  return { answer, release: () => release(), aborted: () => signal?.aborted };
}

/** The gateway answers with these, in order. */
const gatewayAnswers = (...replies: Reply[]) =>
  replies.forEach((next) => gateway.mockImplementationOnce(async (config) => next(config)));

const sentBodies = () => gateway.mock.calls.map(([config]) => JSON.parse(config.data as string));
const input = () => screen.getByRole('textbox', { name: 'Your question' });
const sendButton = () => screen.getByRole('button', { name: 'Send' });
const conversation = () => screen.getByRole('log', { name: 'Conversation' });

async function ask(question = 'What do I need for Java?') {
  await userEvent.type(input(), question);
  await userEvent.click(sendButton());
}

beforeEach(() => {
  gateway.mockReset();
  apiClient.defaults.adapter = gateway;
  render(<AssistantPage />);
});
afterEach(() => jest.useRealTimers());

describe('empty state', () => {
  test('explains the page and offers 3 example questions that fill the input', async () => {
    const examples = within(screen.getByRole('list', { name: 'Example questions' }));
    expect(examples.getAllByRole('button')).toHaveLength(3);
    const [first] = examples.getAllByRole('button');

    await userEvent.click(first);

    expect(input()).toHaveValue(first.textContent);
    expect(input()).toHaveFocus();
    expect(gateway).not.toHaveBeenCalled();
  });
});

describe('answers', () => {
  test('shows the answer with its sources; chunk ids only under Details', async () => {
    gatewayAnswers(answered());
    await ask();

    expect(await screen.findByText('You need basic programming knowledge.')).toBeInTheDocument();
    const sources = within(screen.getByRole('list', { name: 'Sources' })).getAllByRole('listitem');
    expect(sources).toHaveLength(2);
    expect(sources[0]).toHaveTextContent('java-course-guide.pdf, page 4, Prerequisites');
    expect(sources[1]).toHaveTextContent(/^learning-policy\.md(?!,)/);
    expect(screen.getByText('java-004')).not.toBeVisible();

    await userEvent.click(within(sources[0]).getByText(/^Details/));
    expect(screen.getByText('java-004')).toBeVisible();
  });

  test('no answer: looks different and never lists sources', async () => {
    gatewayAnswers(answered({ grounded: false, answer: 'The sources do not say.' }));
    await ask();

    expect(await screen.findByText('No answer found')).toBeInTheDocument();
    expect(screen.getByText('The sources do not say.')).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Sources' })).not.toBeInTheDocument();
  });

  test('HTML in an answer or a source is shown as text', async () => {
    const html = '<img src=x onerror="alert(1)"> **bold**';
    gatewayAnswers(
      answered({ answer: html, sources: [{ document: '<b>guide</b>.md', chunk_id: 'c1' }] }),
    );
    await ask();

    expect(await screen.findByText(html)).toBeInTheDocument();
    expect(screen.getByText('<b>guide</b>.md')).toBeInTheDocument();
    expect(conversation().querySelector('img, b, strong')).toBeNull();
  });

  test('oldest first, and the view scrolls to the newest', async () => {
    Object.defineProperty(conversation(), 'scrollHeight', { value: 900 });
    gatewayAnswers(answered({ answer: 'One.' }), answered({ answer: 'Two.' }));
    await ask('First question');
    await screen.findByText('One.');
    await ask('Second question');
    await screen.findByText('Two.');

    expect(conversation()).toHaveTextContent(/First question.*One\..*Second question.*Two\./);
    expect(conversation().scrollTop).toBe(900);
  });

  test('nothing is stored in the browser', async () => {
    const setItem = jest.spyOn(Storage.prototype, 'setItem');
    gatewayAnswers(answered());
    await ask();
    await screen.findByText('You need basic programming knowledge.');
    expect(setItem).not.toHaveBeenCalled();
    setItem.mockRestore();
  });
});

describe('input', () => {
  test('Enter sends, Shift+Enter adds a line, and the text is trimmed', async () => {
    gatewayAnswers(answered());
    await userEvent.type(input(), '  one{Shift>}{Enter}{/Shift}two  {Enter}');
    await screen.findByText('You need basic programming knowledge.');
    expect(sentBodies()).toEqual([{ question: 'one\ntwo' }]);
    expect(input()).toHaveValue('');
  });

  test('Enter that confirms an IME suggestion does not send', () => {
    fireEvent.change(input(), { target: { value: 'What is Java?' } });
    fireEvent.keyDown(input(), { key: 'Enter', isComposing: true });
    expect(gateway).not.toHaveBeenCalled();
  });

  test.each([
    ['too short', '  ab  '],
    ['too long', 'x'.repeat(4001)],
  ])('%s: explains the limit and sends nothing', async (_, text) => {
    fireEvent.change(input(), { target: { value: text } });
    await userEvent.click(sendButton());

    expect(input()).toBeInvalid();
    expect(input()).toHaveAccessibleDescription(/between 3 and 4000 characters/);
    expect(gateway).not.toHaveBeenCalled();

    await userEvent.type(input(), 'c');
    expect(input()).toBeValid();
  });

  test('a counter appears near the limit and counts an emoji as one character', () => {
    fireEvent.change(input(), { target: { value: 'x'.repeat(3000) } });
    expect(screen.queryByText(/\/ 4000/)).not.toBeInTheDocument();
    fireEvent.change(input(), { target: { value: '😀'.repeat(3600) } });
    expect(screen.getByText('3600 / 4000')).toBeInTheDocument();
  });

  test('while waiting: input disabled, a message, then focus returns to the input', async () => {
    const { answer, release } = held();
    gatewayAnswers(answer);
    await ask();

    expect(await screen.findByText('Searching course documents…')).toBeInTheDocument();
    expect(input()).toBeDisabled();
    expect(sendButton()).toBeDisabled();

    await waitFor(() => expect(gateway).toHaveBeenCalled());
    await act(async () => release());
    expect(await screen.findByText('You need basic programming knowledge.')).toBeInTheDocument();
    expect(screen.queryByText('Searching course documents…')).not.toBeInTheDocument();
    expect(input()).toHaveFocus();
  });

  test('a double click sends once', async () => {
    gatewayAnswers(answered());
    fireEvent.change(input(), { target: { value: 'What is Java?' } });
    act(() => {
      sendButton().click();
      sendButton().click();
    });
    await screen.findByText('You need basic programming knowledge.');
    expect(gateway).toHaveBeenCalledTimes(1);
  });
});

describe('session', () => {
  test('sends the last session id, takes over a new one, and forgets it on New conversation', async () => {
    gatewayAnswers(
      answered({ answer: 'One.' }),
      answered({ answer: 'Two.', session_id: 'session-2' }),
      answered({ answer: 'Three.', session_id: 'session-2' }),
      answered({ answer: 'Four.', session_id: 'session-3' }),
    );
    for (const text of ['One.', 'Two.', 'Three.']) {
      await ask();
      await screen.findByText(text);
    }
    await userEvent.click(screen.getByRole('button', { name: 'New conversation' }));
    expect(screen.queryByText('One.')).not.toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Example questions' })).toBeInTheDocument();
    expect(input()).toHaveFocus();

    await ask();
    await screen.findByText('Four.');
    expect(sentBodies().map((body) => body.session_id)).toEqual([
      undefined,
      'session-1',
      'session-2',
      undefined,
    ]);
  });

  test('New conversation cancels the open question, so its answer never shows up', async () => {
    const old = held(answered({ answer: 'Late.' }));
    gatewayAnswers(old.answer, answered({ answer: 'Fresh.' }));
    await ask('Old question');
    await waitFor(() => expect(gateway).toHaveBeenCalled());

    await userEvent.click(screen.getByRole('button', { name: 'New conversation' }));
    expect(old.aborted()).toBe(true);
    await ask('New question');

    expect(await screen.findByText('Fresh.')).toBeInTheDocument();
    expect(conversation()).not.toHaveTextContent(/Late|Old question|wrong/);
    expect(input()).toBeEnabled();
  });
});

test('leaving the page cancels the request', async () => {
  const open = held();
  gatewayAnswers(open.answer);
  await ask();
  await waitFor(() => expect(gateway).toHaveBeenCalled());
  expect(open.aborted()).toBe(false);
  cleanup(); // unmounts the page
  expect(open.aborted()).toBe(true);
});

describe('errors', () => {
  test.each<[string, Reply, string]>([
    ['503', failed(503, 'SERVICE_UNAVAILABLE'), "The assistant isn't available right now."],
    ['504', failed(504, 'GATEWAY_TIMEOUT'), 'That took too long.'],
    ['500', failed(500, 'INTERNAL_ERROR'), 'Something went wrong. Please try again.'],
    ['offline', offline, 'Something went wrong. Please try again.'],
  ])('%s: a message next to the question, and Retry works', async (_, failure, message) => {
    gatewayAnswers(failure, answered());
    await ask('Keep my text');

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(within(conversation()).getByText('Keep my text')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByText('You need basic programming knowledge.')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(within(conversation()).getAllByText('Keep my text')).toHaveLength(1);
    expect(sentBodies().map((body) => body.question)).toEqual(['Keep my text', 'Keep my text']);
  });

  test('an unexpected error shows its reference', async () => {
    gatewayAnswers(failed(500, 'INTERNAL_ERROR'));
    await ask();
    expect(await screen.findByText('trace-7')).toBeInTheDocument();
  });

  test('400: the field error, no Retry, and the text is back in the input', async () => {
    const fieldErrors = [{ field: 'question', message: 'Not a valid question' }];
    gatewayAnswers(failed(400, 'VALIDATION_FAILED', { fieldErrors }));
    await ask('My question');

    expect(await screen.findByRole('alert')).toHaveTextContent('Not a valid question');
    expect(screen.queryByRole('button', { name: /Retry/ })).not.toBeInTheDocument();
    expect(input()).toHaveValue('My question');
  });

  test('400 without a field error shows the message', async () => {
    gatewayAnswers(failed(400, 'MALFORMED_REQUEST'));
    await ask();
    expect(await screen.findByRole('alert')).toHaveTextContent('MALFORMED_REQUEST text');
  });

  test('403: no access, no Retry', async () => {
    gatewayAnswers(failed(403, 'FORBIDDEN'));
    await ask();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      "You don't have access to that course.",
    );
    expect(screen.queryByRole('button', { name: /Retry/ })).not.toBeInTheDocument();
  });

  test('401: left to the session handling', async () => {
    const ended = jest.fn();
    const unsubscribe = onSessionEnd(ended);
    gatewayAnswers(failed(401, 'TOKEN_REVOKED'));
    await ask();
    await waitFor(() => expect(ended).toHaveBeenCalledWith('revoked'));
    unsubscribe();
  });

  test('429: Retry only after the wait', async () => {
    gatewayAnswers(failed(429, 'RATE_LIMITED', {}, { 'Retry-After': '2' }), answered());
    await ask();

    expect(await screen.findByRole('alert')).toHaveTextContent('Please wait 2 seconds');
    expect(screen.getByRole('button', { name: 'Retry in 2 s' })).toBeDisabled();
    const retry = await screen.findByRole('button', { name: 'Retry' }, { timeout: 4000 });
    await userEvent.click(retry);
    expect(await screen.findByText('You need basic programming knowledge.')).toBeInTheDocument();
  });

  test('browser timeout: too long, with Retry', async () => {
    jest.useFakeTimers();
    gatewayAnswers(held().answer);
    fireEvent.change(input(), { target: { value: 'What is Java?' } });
    fireEvent.click(sendButton());
    await act(() => jest.advanceTimersByTimeAsync(65_000));
    expect(screen.getByRole('alert')).toHaveTextContent('That took too long.');
    expect(screen.getByRole('button', { name: 'Retry' })).toBeEnabled();
  });
});
