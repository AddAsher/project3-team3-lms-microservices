/*
 * assistantService: the only way the Knowledge Assistant page asks a question (P4's API through the
 * gateway, ASSUMPTIONS D-25). VITE_MOCK_ASSISTANT=true answers in memory instead.
 */
import { apiClient } from '../api/client';
import { createApiError } from '../api/errors';
import type { components } from '../api/types/rag-assistant';
import { assistantMock } from './assistant/assistantMock';
import { MOCK_ASSISTANT } from './env';

export type AskRequest = components['schemas']['AskRequest'];
export type AskResponse = components['schemas']['AskResponse'];
export type AnswerSource = components['schemas']['Source'];

/** A little longer than the gateway's 60 s, so its 504 normally arrives first. */
export const ASK_TIMEOUT_MS = 65_000;
/** ApiError code when the browser gave up waiting (status 0). */
export const ASK_TIMEOUT = 'ASK_TIMEOUT';

export const assistantApi = {
  /** Aborting `signal` cancels the request. Never repeated automatically: every answer costs money. */
  async ask(request: AskRequest, signal: AbortSignal): Promise<AskResponse> {
    // Own timer: axios's `timeout` would become the same NETWORK_ERROR as "server unreachable".
    const controller = new AbortController();
    const cancel = () => controller.abort();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      cancel();
    }, ASK_TIMEOUT_MS);
    signal.addEventListener('abort', cancel);
    try {
      // Exactly these fields. Who is asking comes from the token, never from the body.
      const { question, session_id, course_id } = request;
      const { data } = await apiClient.post<AskResponse>(
        '/ask',
        { question, session_id, course_id },
        { signal: controller.signal },
      );
      return data;
    } catch (error) {
      if (timedOut) throw createApiError(0, ASK_TIMEOUT, 'That took too long.', '/api/v1/ask');
      throw error;
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
    }
  },
};

/** The switch is read on every call, so a test can flip MOCK_ASSISTANT. */
export const assistantService: typeof assistantApi = {
  ask: (request, signal) => (MOCK_ASSISTANT ? assistantMock : assistantApi).ask(request, signal),
};
