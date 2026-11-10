import type { ChatImage, ChatProvider, ChatTurnInput } from './types';
import { imageDataUrl } from './types';

/**
 * Wire formats, both of them streaming.
 *
 * The two protocols disagree about almost everything — where the system prompt
 * goes, whether an image is `image_url` or `image`, whether the token cap is
 * `max_tokens` or `max_completion_tokens` — so each one is built and parsed
 * here, and the rest of the chat never looks at raw provider JSON.
 */

export interface ChatRequest {
  url: string;
  method: 'POST';
  headers: Record<string, string>;
  body: unknown;
}

export interface ChatRequestBody {
  provider: ChatProvider;
  system: string;
  /** Oldest first; the newest user turn is the one carrying the images. */
  turns: Array<ChatTurnInput & { images?: ChatImage[] }>;
}

export function buildChatRequest({ provider, system, turns }: ChatRequestBody): ChatRequest {
  return provider.protocol === 'anthropic'
    ? buildAnthropicRequest(provider, system, turns)
    : buildOpenAiRequest(provider, system, turns);
}

function buildOpenAiRequest(
  provider: ChatProvider,
  system: string,
  turns: Array<ChatTurnInput & { images?: ChatImage[] }>
): ChatRequest {
  const messages: unknown[] = [{ role: 'system', content: system }];

  turns.forEach(turn => {
    if (turn.role === 'assistant') {
      messages.push({ role: 'assistant', content: turn.text });
      return;
    }

    const images = provider.supportsImages ? (turn.images ?? []) : [];

    if (!images.length) {
      messages.push({ role: 'user', content: turn.text });
      return;
    }

    messages.push({
      role: 'user',
      content: [
        { type: 'text', text: turn.text },
        ...images.map(image => ({
          type: 'image_url',
          image_url: { url: imageDataUrl(image) },
        })),
      ],
    });
  });

  return {
    url: `${provider.baseUrl}/chat/completions`,
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(provider.apiKey ? { Authorization: `Bearer ${provider.apiKey}` } : {}),
    },
    body: {
      model: provider.model,
      messages,
      stream: true,
      // `max_tokens` is the name every OpenAI-compatible server understands;
      // `max_completion_tokens` exists only on the newest OpenAI models, and
      // sending it to vLLM or Ollama is what breaks those endpoints.
      max_tokens: provider.maxResponseTokens,
    },
  };
}

function buildAnthropicRequest(
  provider: ChatProvider,
  system: string,
  turns: Array<ChatTurnInput & { images?: ChatImage[] }>
): ChatRequest {
  const messages = turns.map(turn => {
    if (turn.role === 'assistant') {
      return { role: 'assistant' as const, content: [{ type: 'text', text: turn.text }] };
    }

    const images = provider.supportsImages ? (turn.images ?? []) : [];
    const content: unknown[] = images.map(image => ({
      type: 'image',
      source: { type: 'base64', media_type: 'image/png', data: image.base64 },
    }));

    content.push({ type: 'text', text: turn.text });

    return { role: 'user' as const, content };
  });

  return {
    url: `${provider.baseUrl}/messages`,
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      // Anthropic rejects requests without this in a browser context: it is what
      // CORS preflight asks for, and the SDK sets it for the same reason.
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
      ...(provider.apiKey ? { 'x-api-key': provider.apiKey } : {}),
    },
    body: {
      model: provider.model,
      system,
      messages,
      max_tokens: provider.maxResponseTokens,
      stream: true,
    },
  };
}

/**
 * Streaming parser state, shared by both protocols.
 *
 * A chunk boundary can fall anywhere — inside a JSON string, inside the word
 * `data:`, inside a multi-byte character. The decoder is kept alive across
 * chunks and only complete SSE frames are parsed, which is the difference
 * between "works on a fast connection" and "loses a letter every few hundred
 * tokens".
 */
export function createStreamParser(
  protocol: ChatProvider['protocol'],
  onDelta: (text: string) => void
): { push: (chunk: Uint8Array) => void; flush: () => void } {
  const decoder = new TextDecoder();
  let buffer = '';

  function handleEvent(rawEvent: string) {
    // `event: x` lines carry the type for anthropic; `data:` is the payload.
    const dataLines = rawEvent
      .split('\n')
      .filter(line => line.startsWith('data:'))
      .map(line => line.slice(5).trim());

    if (!dataLines.length) {
      return;
    }

    const payload = dataLines.join('\n');

    if (!payload || payload === '[DONE]') {
      return;
    }

    let parsed: unknown;

    try {
      parsed = JSON.parse(payload);
    } catch (error) {
      // A keep-alive or a vendor comment; nothing to render.
      return;
    }

    const text = protocol === 'anthropic' ? anthropicDelta(parsed) : openAiDelta(parsed);

    if (text) {
      onDelta(text);
    }
  }

  return {
    push(chunk: Uint8Array) {
      buffer += decoder.decode(chunk, { stream: true });

      // SSE frames end with a blank line; both `\n\n` and `\r\n\r\n` occur.
      const normalized = buffer.replace(/\r\n/g, '\n');
      const frames = normalized.split('\n\n');
      buffer = frames.pop() ?? '';

      frames.forEach(handleEvent);
    },
    flush() {
      buffer += decoder.decode();
      const rest = buffer.replace(/\r\n/g, '\n').trim();
      buffer = '';

      if (rest) {
        handleEvent(rest);
      }
    },
  };
}

function openAiDelta(parsed: unknown): string | undefined {
  const choices = (parsed as { choices?: Array<{ delta?: { content?: unknown } }> }).choices;
  const content = choices?.[0]?.delta?.content;

  if (typeof content === 'string') {
    return content;
  }

  // Some servers send `content` as an array of parts.
  if (Array.isArray(content)) {
    return content
      .map(part => (part && typeof part === 'object' ? (part as { text?: string }).text : ''))
      .join('');
  }

  return undefined;
}

function anthropicDelta(parsed: unknown): string | undefined {
  const event = parsed as { type?: string; delta?: { text?: unknown } };

  if (event?.type === 'content_block_delta' && typeof event.delta?.text === 'string') {
    return event.delta.text;
  }

  return undefined;
}

/** Reads the full answer out of a non-streaming response body. */
export function extractFullText(protocol: ChatProvider['protocol'], body: unknown): string {
  if (protocol === 'anthropic') {
    const content = (body as { content?: Array<{ type?: string; text?: string }> }).content;
    return Array.isArray(content)
      ? content
          .filter(part => part?.type === 'text' && typeof part.text === 'string')
          .map(part => part.text)
          .join('')
      : '';
  }

  const choices = (body as { choices?: Array<{ message?: { content?: unknown } }> }).choices;
  const content = choices?.[0]?.message?.content;

  if (typeof content === 'string') {
    return content;
  }

  if (Array.isArray(content)) {
    return content
      .map(part => (part && typeof part === 'object' ? (part as { text?: string }).text : ''))
      .join('');
  }

  return '';
}

/**
 * Pulls the provider's own error message out of an HTTP error body, so the panel
 * shows "invalid api key" instead of "HTTP 401".
 */
export function extractErrorMessage(status: number, body: string): string {
  const trimmed = (body ?? '').trim();

  if (trimmed) {
    try {
      const parsed = JSON.parse(trimmed) as {
        error?: { message?: string; type?: string } | string;
        message?: string;
      };

      if (typeof parsed.error === 'string' && parsed.error) {
        return parsed.error;
      }

      if (parsed.error && typeof parsed.error === 'object' && parsed.error.message) {
        return parsed.error.message;
      }

      if (typeof parsed.message === 'string' && parsed.message) {
        return parsed.message;
      }
    } catch (error) {
      // Not JSON (a proxy's HTML error page): fall back to the status line.
    }

    // HTML or plain text: keep it short, it is going into a chat bubble.
    return trimmed.slice(0, 300);
  }

  return `HTTP ${status}`;
}
