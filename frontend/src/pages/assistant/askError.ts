import { isApiError, rateLimitedMessage } from '../../api/errors';
import { ASK_TIMEOUT } from '../../services/assistantService';

/** What the page shows next to a question that failed. */
export interface AskFailure {
  message: string;
  /** False when sending the same question again can't help. */
  canRetry: boolean;
  /** Seconds before Retry may be used (429). */
  waitSeconds?: number;
  traceId?: string;
}

const GENERIC_MESSAGE = 'Something went wrong. Please try again.';

export function toAskFailure(error: unknown): AskFailure {
  if (!isApiError(error)) return { message: GENERIC_MESSAGE, canRetry: true };
  if (error.code === ASK_TIMEOUT) return { message: 'That took too long.', canRetry: true };
  switch (error.status) {
    case 400: {
      const [fieldError] = Object.values(error.fieldErrors ?? {});
      return { message: fieldError ?? error.message, canRetry: false };
    }
    case 403:
      return { message: "You don't have access to that course.", canRetry: false };
    case 429:
      return {
        message: rateLimitedMessage(error.retryAfterSeconds),
        canRetry: true,
        waitSeconds: error.retryAfterSeconds,
      };
    case 503:
      return { message: "The assistant isn't available right now.", canRetry: true };
    case 504:
      return { message: 'That took too long.', canRetry: true };
    default:
      return { message: GENERIC_MESSAGE, canRetry: true, traceId: error.traceId };
  }
}
