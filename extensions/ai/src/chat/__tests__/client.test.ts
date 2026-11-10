import { ChatError, streamChat, testProviderConnection } from '../client';
import { normalizeProvider, providerFromPreset } from '../providers';
import type { ChatProvider } from '../types';

function provider(overrides: Partial<ChatProvider> = {}): ChatProvider {
  return normalizeProvider({
    ...providerFromPreset('openai', 'p'),
    apiKey: 'sk-test',
    ...overrides,
  });
}

/** A `Response` whose body streams the given chunks. */
function streamResponse(chunks: string[], headers: Record<string, string> = {}): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      chunks.forEach(chunk => controller.enqueue(encoder.encode(chunk)));
      controller.close();
    },
  });

  return new Response(stream, {
    status: 200,
    headers: { 'content-type': 'text/event-stream', ...headers },
  });
}

describe('streamChat', () => {
  it('streams deltas and returns the whole answer', async () => {
    const deltas: string[] = [];
    const fetchImpl = jest.fn().mockResolvedValue(
      streamResponse([
        'data: {"choices":[{"delta":{"content":"Груд"}}]}\n\n',
        'data: {"choices":[{"delta":{"content":"ная клетка"}}]}\n\n',
        'data: [DONE]\n\n',
      ])
    );

    const result = await streamChat({
      provider: provider(),
      system: 'sys',
      turns: [{ role: 'user', text: 'q' }],
      onDelta: delta => deltas.push(delta),
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(result.text).toBe('Грудная клетка');
    expect(result.completed).toBe(true);
    expect(deltas).toEqual(['Груд', 'ная клетка']);
  });

  it('accepts a provider that ignores stream:true', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(
      new Response(JSON.stringify({ choices: [{ message: { content: 'plain' } }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    );

    const result = await streamChat({
      provider: provider(),
      system: 'sys',
      turns: [{ role: 'user', text: 'q' }],
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(result.text).toBe('plain');
  });

  it('raises the provider error message on a bad status', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: { message: 'invalid api key' } }), {
        status: 401,
        headers: { 'content-type': 'application/json' },
      })
    );

    await expect(
      streamChat({
        provider: provider(),
        system: 'sys',
        turns: [{ role: 'user', text: 'q' }],
        fetchImpl: fetchImpl as unknown as typeof fetch,
      })
    ).rejects.toThrow('invalid api key');
  });

  it('explains a network failure instead of "failed to fetch"', async () => {
    const fetchImpl = jest.fn().mockRejectedValue(new TypeError('Failed to fetch'));

    await expect(
      streamChat({
        provider: provider({ baseUrl: 'https://example.test/v1' }),
        system: 'sys',
        turns: [{ role: 'user', text: 'q' }],
        fetchImpl: fetchImpl as unknown as typeof fetch,
      })
    ).rejects.toThrow(/could not reach https:\/\/example\.test\/v1\/chat\/completions/);
  });

  it('refuses to send when the provider is incomplete', async () => {
    const fetchImpl = jest.fn();

    await expect(
      streamChat({
        provider: provider({ apiKey: '' }),
        system: 'sys',
        turns: [{ role: 'user', text: 'q' }],
        fetchImpl: fetchImpl as unknown as typeof fetch,
      })
    ).rejects.toThrow(ChatError);

    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('honours an abort from the caller', async () => {
    const controller = new AbortController();
    const encoder = new TextEncoder();
    let streamController: ReadableStreamDefaultController<Uint8Array> | undefined;

    // A stream that never ends on its own: only the abort can stop it. A real
    // `fetch` errors the body stream when its signal aborts, which is the
    // behaviour the mock has to reproduce for this to be a meaningful test.
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        streamController = controller;
        controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"a"}}]}\n\n'));
      },
    });

    const fetchImpl = jest.fn().mockImplementation(
      (url: string, init: RequestInit) =>
        new Promise(resolve => {
          init.signal?.addEventListener('abort', () => {
            streamController?.error(new Error('aborted'));
          });
          resolve(
            new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } })
          );
        })
    );

    const promise = streamChat({
      provider: provider(),
      system: 'sys',
      turns: [{ role: 'user', text: 'q' }],
      signal: controller.signal,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    // Let the request get as far as reading the body before cancelling it.
    await Promise.resolve();
    controller.abort();

    await expect(promise).rejects.toThrow(/cancelled/);
  });
});

describe('testProviderConnection', () => {
  it('reports success with the model name', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(
      new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    );

    const result = await testProviderConnection(
      provider({ model: 'gpt-4o' }),
      fetchImpl as unknown as typeof fetch
    );

    expect(result).toEqual({ ok: true, model: 'gpt-4o' });
  });

  it('reports the failure text', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(
      new Response('nope', { status: 500, headers: { 'content-type': 'text/plain' } })
    );

    const result = await testProviderConnection(
      provider(),
      fetchImpl as unknown as typeof fetch
    );

    expect(result.ok).toBe(false);
    expect(result).toHaveProperty('error');
  });
});
