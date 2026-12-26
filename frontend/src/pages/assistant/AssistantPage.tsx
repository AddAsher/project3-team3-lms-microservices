import { useEffect, useId, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent } from 'react';
import { Button, Card, Label } from '../../components/atoms';
import { assistantService } from '../../services/assistantService';
import { toAskFailure } from './askError';
import { ExchangeItem } from './ExchangeItem';
import type { Exchange } from './ExchangeItem';

const MIN_LENGTH = 3;
const MAX_LENGTH = 4000;
const COUNTER_FROM = 3500;

const EXAMPLES = [
  'What are the prerequisites for the Java course?',
  'How much of the live sessions do I have to attend?',
  'Which topics does the Java course cover?',
];

/** Characters as the server counts them (an emoji is one, not two). */
const lengthOf = (text: string) => Array.from(text).length;

/**
 * Knowledge Assistant (P4, ASSUMPTIONS D-25): ask questions about the course documents.
 * The conversation lives in this component's state only. It is never stored or logged in the browser.
 */
export default function AssistantPage() {
  const [exchanges, setExchanges] = useState<Exchange[]>([]);
  const [draft, setDraft] = useState('');
  const [showLimit, setShowLimit] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const sessionId = useRef<string | undefined>(undefined);
  const nextId = useRef(1);
  /** The open request. A ref, so a second click in the same moment sees it too. */
  const openRequest = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const inputId = useId();

  useEffect(() => () => openRequest.current?.abort(), []);

  // Show the newest message.
  useEffect(() => {
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [exchanges]);

  // The input is disabled while waiting, which drops its focus: give it back afterwards.
  const wasWaiting = useRef(false);
  useEffect(() => {
    if (wasWaiting.current && !waiting) inputRef.current?.focus();
    wasWaiting.current = waiting;
  }, [waiting]);

  /** Asks `question` and puts the outcome in exchange `id`. */
  async function ask(id: number, question: string) {
    const request = new AbortController();
    openRequest.current = request;
    setWaiting(true);
    setExchanges((all) => [...all.filter((item) => item.id !== id), { id, question }]);
    let outcome: Partial<Exchange>;
    try {
      const answer = await assistantService.ask(
        { question, session_id: sessionId.current },
        request.signal,
      );
      outcome = { answer };
    } catch (error) {
      outcome = { failure: toAskFailure(error) };
    }
    // Cancelled: the user left or started a new conversation, so this outcome belongs nowhere.
    if (request.signal.aborted) return;
    openRequest.current = null;
    setWaiting(false);
    if (outcome.answer) sessionId.current = outcome.answer.session_id ?? undefined;
    // Asking the same again can't help, so give the text back for editing.
    if (outcome.failure?.canRetry === false) setDraft(question);
    setExchanges((all) => all.map((item) => (item.id === id ? { ...item, ...outcome } : item)));
  }

  function send() {
    if (openRequest.current) return;
    const question = draft.trim();
    const length = lengthOf(question);
    if (length < MIN_LENGTH || length > MAX_LENGTH) {
      setShowLimit(true);
      return;
    }
    setDraft('');
    void ask(nextId.current++, question);
  }

  function retry({ id, question }: Exchange) {
    if (!openRequest.current) void ask(id, question);
  }

  function startNewConversation() {
    openRequest.current?.abort();
    openRequest.current = null;
    sessionId.current = undefined;
    setWaiting(false);
    setExchanges([]);
    inputRef.current?.focus();
  }

  function edit(text: string) {
    setDraft(text);
    setShowLimit(false);
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    send();
  }

  function handleKeyDown(event: KeyboardEvent) {
    // isComposing: this Enter only confirms a suggestion of an input method (Japanese, Chinese, ...).
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    send();
  }

  const length = lengthOf(draft.trim());
  const limitId = `${inputId}-limit`;

  return (
    <div className="flex h-[calc(100vh-8rem)] min-h-[32rem] flex-col gap-4">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold text-gray-900">Knowledge Assistant</h1>
          <p className="text-gray-600">
            Ask about courses and learning policies. Answers come from approved course documents.
          </p>
        </div>
        {exchanges.length > 0 && (
          <Button variant="secondary" onClick={startNewConversation}>
            New conversation
          </Button>
        )}
      </header>

      <Card className="flex min-h-0 flex-1 flex-col gap-4">
        {/* role="log" is a polite live region: screen readers announce what is added. "relative" keeps the
            absolutely positioned sr-only labels inside this box, or they'd make the whole page scroll. */}
        <div
          ref={logRef}
          role="log"
          aria-label="Conversation"
          tabIndex={0}
          className={[
            'relative min-h-0 overflow-y-auto rounded-md focus-visible:outline-none',
            'focus-visible:ring-2 focus-visible:ring-primary-400',
            exchanges.length > 0 ? 'flex-1' : '',
          ].join(' ')}
        >
          {exchanges.length > 0 && (
            <ol className="space-y-6 p-1">
              {exchanges.map((exchange) => (
                <ExchangeItem
                  key={exchange.id}
                  exchange={exchange}
                  busy={waiting}
                  onRetry={() => retry(exchange)}
                />
              ))}
            </ol>
          )}
        </div>

        {exchanges.length === 0 && (
          <div className="flex flex-1 flex-col items-center justify-center gap-4 overflow-y-auto text-center">
            <p className="max-w-md text-gray-600">
              Every answer shows the documents it is based on. If they don't cover your question,
              the assistant says so. Try one of these:
            </p>
            <ul aria-label="Example questions" className="space-y-2">
              {EXAMPLES.map((example) => (
                <li key={example}>
                  <Button
                    variant="secondary"
                    onClick={() => {
                      edit(example);
                      inputRef.current?.focus();
                    }}
                  >
                    {example}
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-1 border-t border-gray-200 pt-4">
          <Label htmlFor={inputId}>Your question</Label>
          <div className="flex items-end gap-2">
            <textarea
              id={inputId}
              ref={inputRef}
              rows={2}
              value={draft}
              disabled={waiting}
              aria-invalid={showLimit || undefined}
              aria-describedby={showLimit ? limitId : undefined}
              onChange={(event) => edit(event.target.value)}
              onKeyDown={handleKeyDown}
              className={[
                'block w-full resize-none rounded-md border bg-surface px-3 py-2 text-sm text-gray-900 shadow-sm',
                'focus:ring-2 focus:outline-none disabled:cursor-not-allowed disabled:bg-gray-100',
                showLimit
                  ? 'border-red-500 focus:border-red-500 focus:ring-red-200'
                  : 'border-gray-300 focus:border-primary-400 focus:ring-primary-400',
              ].join(' ')}
            />
            <Button type="submit" disabled={waiting}>
              Send
            </Button>
          </div>
          <div className="flex justify-between gap-4 text-xs text-gray-500">
            {showLimit ? (
              <p id={limitId} className="text-sm text-red-600">
                Write between {MIN_LENGTH} and {MAX_LENGTH} characters.
              </p>
            ) : (
              <p>Enter sends, Shift+Enter adds a line.</p>
            )}
            {length >= COUNTER_FROM && (
              <p className={length > MAX_LENGTH ? 'text-red-600' : undefined}>
                {length} / {MAX_LENGTH}
              </p>
            )}
          </div>
        </form>
      </Card>
    </div>
  );
}
