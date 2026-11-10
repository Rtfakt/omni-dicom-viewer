import { buildChatRequest, createStreamParser, extractErrorMessage, extractFullText } from './protocols';
import { providerProblem } from './providers';
import type { ChatImage, ChatProvider, ChatTurnInput } from './types';

/**
 * One HTTP round trip to a model, streamed.
 *
 * `fetch` is used directly rather than an SDK: the viewer is a static bundle
 * that may be served from a hospital network with no package registry, and every
 * supported provider speaks either OpenAI-compatible JSON or Anthropic's, both of
 * which fit in `protocols.ts`.
 */

export interface StreamChatOptions {
  provider: ChatProvider;
  system: string;
  turns: Array<ChatTurnInput & { images?: ChatImage[] }>;
  onDelta?: (text: string) => void;
  signal?: AbortSignal;
  /** Milliseconds of silence before the request is abandoned. */
  idleTimeoutMs?: number;
  /** Injectable for tests. */
  fetchImpl?: typeof fetch;
}

export interface StreamChatResult {
  text: string;
  /** `true` when the stream ended on its own, `false` when the timeout aborted it. */
  completed: boolean;
}

export class ChatError extends Error {
  readonly status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.name = 'ChatError';
    this.status = status;
  }
}

const DEFAULT_IDLE_TIMEOUT_MS = 120_000;

export async function streamChat(options: StreamChatOptions): Promise<StreamChatResult> {
  const { provider, system, turns, onDelta, signal } = options;
  const problem = providerProblem(provider);

  if (problem) {
    // Transport-level message: the panel translates the code before it ever gets
    // here, so this is the last-resort wording for a direct API caller.
    throw new ChatError(`provider is not usable: ${problem}`);
  }

  const request = buildChatRequest({ provider, system, turns });
  const doFetch = options.fetchImpl ?? fetch;

  const idleController = new AbortController();
  const idleTimeoutMs = options.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS;
  let idleTimer: ReturnType<typeof setTimeout> | undefined;
  let timedOut = false;

  const bumpIdleTimer = () => {
    if (idleTimer) {
      clearTimeout(idleTimer);
    }

    idleTimer = setTimeout(() => {
      timedOut = true;
      idleController.abort();
    }, idleTimeoutMs);
  };

  // The caller's signal (the Stop button) and the idle guard abort the same
  // request; `AbortSignal.any` is not available in every supported browser.
  const onAbort = () => idleController.abort();
  signal?.addEventListener('abort', onAbort);

  bumpIdleTimer();

  let response: Response;

  try {
    response = await doFetch(request.url, {
      method: request.method,
      headers: request.headers,
      body: JSON.stringify(request.body),
      signal: idleController.signal,
    });
  } catch (error) {
    clearTimeout(idleTimer);
    signal?.removeEventListener('abort', onAbort);

    if (signal?.aborted) {
      throw new ChatError('cancelled');
    }

    if (timedOut) {
      throw new ChatError('the model did not respond in time');
    }

    // A CORS rejection surfaces as a bare TypeError, which reads as "failed to
    // fetch" and hides the real cause: the endpoint or its CORS policy.
    throw new ChatError(
      `could not reach ${request.url}: ${(error as Error).message}. ` +
        'Check the base URL and whether the endpoint allows requests from this origin.'
    );
  }

  if (!response.ok) {
    clearTimeout(idleTimer);
    signal?.removeEventListener('abort', onAbort);
    const body = await safeText(response);
    throw new ChatError(extractErrorMessage(response.status, body), response.status);
  }

  const contentType = response.headers.get('content-type') ?? '';

  // A provider that ignores `stream: true` answers with one JSON object; parsing
  // it as SSE would yield an empty answer, so both shapes are accepted.
  if (!response.body || !contentType.includes('event-stream')) {
    clearTimeout(idleTimer);
    signal?.removeEventListener('abort', onAbort);
    const raw = await response.text();
    let text = '';

    try {
      text = extractFullText(provider.protocol, JSON.parse(raw));
    } catch (error) {
      throw new ChatError(`could not parse the response: ${raw.slice(0, 200)}`);
    }

    if (text && onDelta) {
      onDelta(text);
    }

    return { text, completed: true };
  }

  const reader = response.body.getReader();
  let text = '';
  const parser = createStreamParser(provider.protocol, delta => {
    text += delta;
    onDelta?.(delta);
  });

  try {
    while (true) {
      const { done, value } = await reader.read();

      if (done) {
        break;
      }

      bumpIdleTimer();
      parser.push(value);
    }

    parser.flush();
    return { text, completed: true };
  } catch (error) {
    if (signal?.aborted) {
      throw new ChatError('cancelled');
    }

    if (timedOut) {
      throw new ChatError('the model stopped responding');
    }

    throw new ChatError((error as Error).message);
  } finally {
    clearTimeout(idleTimer);
    signal?.removeEventListener('abort', onAbort);
    try {
      reader.releaseLock();
    } catch (error) {
      // Already released.
    }
  }
}

async function safeText(response: Response): Promise<string> {
  try {
    return await response.text();
  } catch (error) {
    return '';
  }
}

/**
 * A one-line request with no images: the "test connection" button.
 *
 * It deliberately asks for a token or two instead of listing models, because a
 * compatible endpoint is not required to implement `/models` but is required to
 * complete a chat request.
 */
/**
 * Result of the "test connection" button.
 *
 * A flat record rather than a discriminated union: the TypeScript config in this
 * repository does not narrow that union through a `const`, and every consumer
 * would have to re-check both fields anyway.
 */
export interface ConnectionTestResult {
  ok: boolean;
  model?: string;
  error?: string;
}

export async function testProviderConnection(
  provider: ChatProvider,
  fetchImpl?: typeof fetch
): Promise<ConnectionTestResult> {
  try {
    const result = await streamChat({
      provider: { ...provider, maxResponseTokens: 16 },
      system: 'Reply with the single word: ok',
      turns: [{ role: 'user', text: 'ping' }],
      idleTimeoutMs: 30_000,
      fetchImpl,
    });

    return { ok: true, model: provider.model || result.text.slice(0, 40) || 'ok' };
  } catch (error) {
    return { ok: false, error: (error as Error).message };
  }
}
