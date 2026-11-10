import {
  buildChatRequest,
  createStreamParser,
  extractErrorMessage,
  extractFullText,
} from '../protocols';
import {
  CUSTOM_PRESET_ID,
  getProviderPreset,
  normalizeProvider,
  providerFromPreset,
  providerModels,
  providerProblem,
  providerProblemText,
  isKeylessHost,
  ROUTERAI_MODELS,
  ROUTERAI_PRESET_ID,
} from '../providers';
import { bytesToBase64, base64ToBytes } from '../base64';
import type { ChatImage, ChatProvider } from '../types';

const IMAGE: ChatImage = {
  renderId: 'img_01',
  file: 'img_01.png',
  width: 4,
  height: 2,
  base64: 'AAAA',
};

function openAiProvider(overrides: Partial<ChatProvider> = {}): ChatProvider {
  return normalizeProvider({
    ...providerFromPreset('openai', 'p1'),
    apiKey: 'sk-test',
    ...overrides,
  });
}

describe('base64', () => {
  it('round-trips bytes over the chunk boundary', () => {
    const bytes = new Uint8Array(0x8000 * 2 + 17);

    for (let index = 0; index < bytes.length; index++) {
      bytes[index] = index % 251;
    }

    const restored = base64ToBytes(bytesToBase64(bytes));

    expect(restored.length).toBe(bytes.length);
    expect(restored[0]).toBe(0);
    expect(restored[0x8000]).toBe(bytes[0x8000]);
    expect(restored[bytes.length - 1]).toBe(bytes[bytes.length - 1]);
  });

  it('encodes an empty array to an empty string', () => {
    expect(bytesToBase64(new Uint8Array())).toBe('');
  });
});

describe('providers', () => {
  it('fills a new provider from its preset', () => {
    const provider = providerFromPreset('anthropic', 'p');

    expect(provider.protocol).toBe('anthropic');
    expect(provider.model).toBe('claude-sonnet-4-5');
    expect(provider.apiKey).toBe('');
  });

  it('trims a trailing slash and a pasted endpoint path', () => {
    const provider = normalizeProvider({
      ...providerFromPreset('openai'),
      baseUrl: ' https://example.test/v1/chat/completions/ ',
    });

    expect(provider.baseUrl).toBe('https://example.test/v1');
  });

  it('clamps nonsense image limits into a usable range', () => {
    const provider = normalizeProvider({
      ...providerFromPreset('openai'),
      imageSidePx: 0,
      maxImages: 9999,
    });

    expect(provider.imageSidePx).toBe(256);
    expect(provider.maxImages).toBe(24);
  });

  it('forces zero images for a text-only provider', () => {
    const provider = normalizeProvider({
      ...providerFromPreset('deepseek'),
      supportsImages: false,
    });

    expect(provider.maxImages).toBe(0);
  });

  it('reports a missing key, but not for a local endpoint', () => {
    const remote = normalizeProvider({ ...providerFromPreset('openai'), apiKey: '' });
    const local = normalizeProvider({
      ...providerFromPreset('ollama'),
      apiKey: '',
      model: 'llava',
    });

    expect(providerProblem(remote)).toBe('no-api-key');
    expect(providerProblem(local)).toBeUndefined();
    expect(isKeylessHost('http://localhost:11434/v1')).toBe(true);
    expect(isKeylessHost('https://api.openai.com/v1')).toBe(false);
  });

  it('reports an empty model name', () => {
    const provider = normalizeProvider({ ...providerFromPreset('custom'), model: '' });
    expect(providerProblem(provider)).toBe('no-model');
  });

  it('reports a missing provider and an empty base URL', () => {
    expect(providerProblem(undefined)).toBe('none-selected');
    expect(
      providerProblem(
        normalizeProvider({ ...providerFromPreset('custom'), baseUrl: '', model: 'm', apiKey: 'k' })
      )
    ).toBe('no-base-url');
  });

  it('translates the code, not the sentence, at the edge', () => {
    const translate = (key: string) => `t:${key}`;

    expect(providerProblemText('no-api-key', translate)).toBe('t:ChatProblemNoApiKey');
    expect(providerProblemText(undefined, translate)).toBeUndefined();
  });

  it('ships RouterAI with the four requested vision models, ids intact', () => {
    const preset = getProviderPreset(ROUTERAI_PRESET_ID);
    const provider = providerFromPreset(ROUTERAI_PRESET_ID, 'r');
    const ids = (preset.models ?? []).map(model => model.id);

    expect(preset.label).toBe('RouterAI');
    expect(preset.protocol).toBe('openai');
    expect(preset.baseUrl).toBe('https://routerai.ru/api/v1');
    expect(preset.supportsImages).toBe(true);
    expect(ids).toEqual([
      'nvidia/nemotron-3.5-super-vl',
      'deepseek/deepseek-v4-flash-vision-exp',
      'z-ai/glm-4.6v',
      // The gateway's "latest" alias is spelled with a leading `~`; a stripped id
      // is a different (nonexistent) model, so the character must survive.
      '~google/gemini-pro-latest',
    ]);
    // "Add" must land on a real catalog model, not an empty field.
    expect(ids).toContain(provider.model);
    expect(provider.model).toBe(ids[0]);
    // The dialog labels each model, so the buttons read as names, not paths.
    expect(preset.models.every(model => model.label && model.label !== model.id)).toBe(true);
  });

  it('accepts a hand-typed RouterAI model id', () => {
    const provider = normalizeProvider({
      ...providerFromPreset(ROUTERAI_PRESET_ID, 'r'),
      model: 'z-ai/glm-4.6v',
      apiKey: 'sk-test',
    });

    expect(provider.model).toBe('z-ai/glm-4.6v');
    expect(provider.supportsImages).toBe(true);
    expect(providerProblem(provider)).toBeUndefined();
  });

  it('offers the RouterAI catalog for a preset-backed record', () => {
    const models = providerModels(providerFromPreset(ROUTERAI_PRESET_ID, 'r'));

    expect(models.map(model => model.id)).toEqual(ROUTERAI_MODELS.map(model => model.id));
  });

  it('offers the RouterAI catalog to a record saved as "custom" on the same URL', () => {
    // The regression this guards: an endpoint added before the preset existed is
    // stored with `presetId: 'custom'`, and looking models up by preset alone
    // left the picker with a single model and no way to switch.
    const custom = normalizeProvider({
      ...providerFromPreset(CUSTOM_PRESET_ID, 'c'),
      presetId: CUSTOM_PRESET_ID,
      baseUrl: 'https://routerai.ru/api/v1/',
      model: 'z-ai/glm-4.6v',
      apiKey: 'k',
    });

    expect(providerModels(custom).map(model => model.id)).toEqual(
      ROUTERAI_MODELS.map(model => model.id)
    );
  });

  it('offers nothing for an unrelated custom endpoint', () => {
    const custom = normalizeProvider({
      ...providerFromPreset(CUSTOM_PRESET_ID, 'c'),
      baseUrl: 'http://localhost:8000/v1',
      model: 'llava',
      apiKey: 'k',
    });

    expect(providerModels(custom)).toEqual([]);
    expect(providerModels(undefined)).toEqual([]);
  });
});

describe('request building', () => {
  const turns = [
    { role: 'user' as const, text: 'first', images: [IMAGE] },
    { role: 'assistant' as const, text: 'answer' },
    { role: 'user' as const, text: 'second', images: [IMAGE] },
  ];

  it('puts the system prompt first and images on the newest user turn (openai)', () => {
    const request = buildChatRequest({ provider: openAiProvider(), system: 'sys', turns });
    const body = request.body as {
      messages: Array<{ role: string; content: unknown }>;
      stream: boolean;
      max_tokens: number;
    };

    expect(request.url).toBe('https://api.openai.com/v1/chat/completions');
    expect(body.messages[0]).toEqual({ role: 'system', content: 'sys' });
    expect(body.stream).toBe(true);
    expect(body.max_tokens).toBe(2048);
    expect(Array.isArray(body.messages[1].content)).toBe(true);
    expect(body.messages[2]).toEqual({ role: 'assistant', content: 'answer' });
  });

  it('sends images as image_url parts with a data URL', () => {
    const request = buildChatRequest({ provider: openAiProvider(), system: 'sys', turns });
    const content = (request.body as { messages: Array<{ content: unknown }> }).messages[1]
      .content as Array<{ type: string; image_url?: { url: string } }>;

    expect(content[0]).toEqual({ type: 'text', text: 'first' });
    expect(content[1].image_url?.url).toBe('data:image/png;base64,AAAA');
  });

  it('omits images for a text-only provider', () => {
    const request = buildChatRequest({
      provider: openAiProvider({ supportsImages: false, maxImages: 0 }),
      system: 'sys',
      turns,
    });
    const message = (request.body as { messages: Array<{ content: unknown }> }).messages[1];

    expect(message.content).toBe('first');
  });

  it('builds an anthropic request with the system at top level and headers', () => {
    const request = buildChatRequest({
      provider: normalizeProvider({ ...providerFromPreset('anthropic', 'a'), apiKey: 'k' }),
      system: 'sys',
      turns,
    });
    const body = request.body as { system: string; messages: unknown[]; max_tokens: number };

    expect(request.url).toBe('https://api.anthropic.com/v1/messages');
    expect(body.system).toBe('sys');
    expect(body.max_tokens).toBe(2048);
    expect(request.headers['x-api-key']).toBe('k');
    expect(request.headers['anthropic-version']).toBe('2023-06-01');
  });
});

describe('stream parsing', () => {
  function collect(protocol: 'openai' | 'anthropic', chunks: string[]): string {
    let text = '';
    const parser = createStreamParser(protocol, delta => {
      text += delta;
    });

    chunks.forEach(chunk => parser.push(new TextEncoder().encode(chunk)));
    parser.flush();

    return text;
  }

  it('joins openai deltas across chunk boundaries', () => {
    const text = collect('openai', [
      'data: {"choices":[{"delta":{"content":"При"}}]}\n',
      '\ndata: {"choices":[{"delta":{"content":"вет"}}]}\n\n',
      'data: [DONE]\n\n',
    ]);

    expect(text).toBe('Привет');
  });

  it('splits a frame that arrives in two network chunks', () => {
    const text = collect('openai', ['data: {"choices":[{"delta":{"cont', 'ent":"ok"}}]}\n\n']);

    expect(text).toBe('ok');
  });

  it('reads anthropic content_block_delta events', () => {
    const text = collect('anthropic', [
      'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"ab"}}\n\n',
      'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"cd"}}\n\n',
    ]);

    expect(text).toBe('abcd');
  });

  it('ignores keep-alives and malformed frames', () => {
    const text = collect('openai', ['\n\n', 'data: not-json\n\n', 'data: {"choices":[]}\n\n']);

    expect(text).toBe('');
  });

  it('handles CRLF line endings', () => {
    const text = collect('openai', ['data: {"choices":[{"delta":{"content":"x"}}]}\r\n\r\n']);

    expect(text).toBe('x');
  });

  it('does not split a multi-byte character across chunks', () => {
    const payload = new TextEncoder().encode('data: {"choices":[{"delta":{"content":"ый"}}]}\n\n');

    let text = '';
    const parser = createStreamParser('openai', delta => {
      text += delta;
    });

    // Cut inside the two-byte Cyrillic sequence.
    parser.push(payload.subarray(0, payload.length - 20));
    parser.push(payload.subarray(payload.length - 20));
    parser.flush();

    expect(text).toBe('ый');
  });
});

describe('non-streaming fallback', () => {
  it('reads an openai message body', () => {
    expect(extractFullText('openai', { choices: [{ message: { content: 'hello' } }] })).toBe(
      'hello'
    );
  });

  it('reads anthropic content parts', () => {
    expect(
      extractFullText('anthropic', {
        content: [
          { type: 'text', text: 'a' },
          { type: 'text', text: 'b' },
        ],
      })
    ).toBe('ab');
  });

  it('returns an empty string for an unknown shape', () => {
    expect(extractFullText('openai', {})).toBe('');
  });
});

describe('error messages', () => {
  it('prefers the provider message', () => {
    expect(
      extractErrorMessage(401, JSON.stringify({ error: { message: 'invalid api key' } }))
    ).toBe('invalid api key');
  });

  it('falls back to the status for an empty body', () => {
    expect(extractErrorMessage(502, '')).toBe('HTTP 502');
  });

  it('keeps a non-JSON body short', () => {
    const message = extractErrorMessage(500, '<html>' + 'x'.repeat(1000));

    expect(message.length).toBe(300);
  });
});
