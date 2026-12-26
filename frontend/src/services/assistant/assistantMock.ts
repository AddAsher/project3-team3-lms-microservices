/*
 * In-memory assistant (VITE_MOCK_ASSISTANT=true, offline and test mode). Behaves like P4's stubs: a fixed
 * answer, or the no-answer response when the question contains the word "abstain".
 */
import { MOCK_LATENCY_MS } from '../env';
import type { assistantApi } from '../assistantService';

let conversations = 0;

export const assistantMock: typeof assistantApi = {
  async ask({ question, session_id }) {
    await new Promise((resolve) => setTimeout(resolve, MOCK_LATENCY_MS));
    const grounded = !/\babstain\b/i.test(question);
    return {
      answer: grounded
        ? '[MOCK] Java training needs basic programming knowledge.'
        : '[MOCK] The approved documents do not answer this question.',
      sources: grounded
        ? [
            {
              document: 'java-course-guide.md',
              page: 4,
              section: 'Prerequisites',
              chunk_id: 'mock-java-course-guide-p004',
            },
          ]
        : [],
      grounded,
      session_id: session_id ?? `mock-session-${++conversations}`,
      request_id: 'mock-request',
    };
  },
};
