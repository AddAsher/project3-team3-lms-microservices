import { useEffect, useState } from 'react';
import { Alert, Badge, Button, ErrorReference, Spinner } from '../../components/atoms';
import type { AnswerSource, AskResponse } from '../../services/assistantService';
import type { AskFailure } from './askError';

/** One question and what became of it. Neither `answer` nor `failure`: still waiting. */
export interface Exchange {
  id: number;
  question: string;
  answer?: AskResponse;
  failure?: AskFailure;
}

export interface ExchangeItemProps {
  exchange: Exchange;
  /** Another question is being answered, so Retry has to wait. */
  busy: boolean;
  onRetry: () => void;
}

// Answers and source names can hold text from uploaded documents. They are only ever rendered as plain
// text: no dangerouslySetInnerHTML, no Markdown (ASSUMPTIONS D-25).
const plainText = 'whitespace-pre-wrap break-words text-sm text-gray-900';

export const ExchangeItem = ({ exchange, busy, onRetry }: ExchangeItemProps) => {
  const { question, answer, failure } = exchange;
  return (
    <li className="space-y-3">
      <div className="ml-auto w-fit max-w-[85%] rounded-card bg-primary-50 px-4 py-3">
        <span className="sr-only">You: </span>
        <p className={plainText}>{question}</p>
      </div>
      {answer && <Answer answer={answer} />}
      {failure && <Failure failure={failure} busy={busy} onRetry={onRetry} />}
      {!answer && !failure && (
        <div className="flex items-center gap-2 text-sm text-gray-600">
          <Spinner size="sm" label="" />
          <p>Searching course documents…</p>
        </div>
      )}
    </li>
  );
};

const Answer = ({ answer }: { answer: AskResponse }) => {
  if (!answer.grounded) {
    return (
      <div className="w-fit max-w-[85%] space-y-2 rounded-card border border-dashed border-amber-300 bg-amber-50 px-4 py-3">
        <Badge variant="amber">No answer found</Badge>
        <p className={plainText}>{answer.answer}</p>
      </div>
    );
  }
  return (
    <div className="w-fit max-w-[85%] space-y-3 rounded-card border border-gray-200 px-4 py-3">
      <span className="sr-only">Assistant: </span>
      <p className={plainText}>{answer.answer}</p>
      {answer.sources.length > 0 && (
        <div className="border-t border-gray-200 pt-2">
          <p className="text-xs font-medium text-gray-600">Sources</p>
          <ul aria-label="Sources" className="mt-1 space-y-1 text-xs text-gray-600">
            {answer.sources.map((source) => (
              <Source key={source.chunk_id} source={source} />
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};

const Source = ({ source }: { source: AnswerSource }) => (
  <li>
    <span className="font-medium break-words text-gray-900">{source.document}</span>
    {source.page != null && `, page ${source.page}`}
    {source.section && `, ${source.section}`}
    <details>
      <summary className="w-fit cursor-pointer rounded text-primary-600 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400">
        Details<span className="sr-only"> of {source.document}</span>
      </summary>
      Reference: <span className="font-mono break-all">{source.chunk_id}</span>
    </details>
  </li>
);

const Failure = ({
  failure,
  busy,
  onRetry,
}: {
  failure: AskFailure;
  busy: boolean;
  onRetry: () => void;
}) => (
  <div className="max-w-[85%] space-y-2">
    <Alert variant="error">{failure.message}</Alert>
    <ErrorReference traceId={failure.traceId} />
    {failure.canRetry && (
      <RetryButton waitSeconds={failure.waitSeconds} busy={busy} onRetry={onRetry} />
    )}
  </div>
);

/** Counts down first when the server asked to wait. */
const RetryButton = ({
  waitSeconds = 0,
  busy,
  onRetry,
}: {
  waitSeconds?: number;
  busy: boolean;
  onRetry: () => void;
}) => {
  const [secondsLeft, setSecondsLeft] = useState(waitSeconds);
  useEffect(() => {
    if (secondsLeft <= 0) return;
    const timer = setTimeout(() => setSecondsLeft(secondsLeft - 1), 1000);
    return () => clearTimeout(timer);
  }, [secondsLeft]);

  return (
    <Button size="sm" variant="secondary" disabled={busy || secondsLeft > 0} onClick={onRetry}>
      {secondsLeft > 0 ? `Retry in ${secondsLeft} s` : 'Retry'}
    </Button>
  );
};
