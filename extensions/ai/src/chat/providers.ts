import type { ChatProtocol, ChatProvider } from './types';

/**
 * Known model endpoints as data.
 *
 * The chat has no built-in model list on purpose: a deployment can point at a
 * proxy, a local Llama, or a hospital gateway, and every one of those is "just
 * another OpenAI-compatible base URL". A preset is a filled-in starting point —
 * never a closed list — and `custom` lets the operator type any endpoint.
 */

export interface ProviderModel {
  /** Catalog id, sent verbatim as `model`. */
  id: string;
  /** Short name for the dialog's model buttons. */
  label: string;
}

export interface ProviderPreset {
  id: string;
  label: string;
  protocol: ChatProtocol;
  baseUrl: string;
  model: string;
  /**
   * Models the endpoint is known to serve, used to offer a picker instead of a
   * blank text field. Never a closed list: the model id stays editable, because
   * a gateway can add or rename models without the viewer being redeployed.
   */
  models?: ProviderModel[];
  imageSidePx: number;
  maxImages: number;
  supportsImages: boolean;
  maxResponseTokens: number;
  notes?: string;
}

export const CUSTOM_PRESET_ID = 'custom';

/**
 * RouterAI's catalog ids, exactly as the gateway spells them.
 *
 * The leading `~` on the Gemini entry is part of the id, not a typo: the gateway
 * uses it for the "latest" alias, so stripping it produces a 404 from the model
 * router. All four accept images, which is what the chat sends.
 *
 * The list drives the one-click model buttons in the connection dialog; the
 * model field stays free text so a new catalog entry needs no viewer rebuild.
 */
export const ROUTERAI_MODELS: ProviderModel[] = [
  { id: 'nvidia/nemotron-3.5-super-vl', label: 'Nemotron 3.5 Super VL' },
  { id: 'deepseek/deepseek-v4-flash-vision-exp', label: 'DeepSeek V4 Flash Vision Exp' },
  { id: 'z-ai/glm-4.6v', label: 'GLM 4.6V' },
  { id: '~google/gemini-pro-latest', label: 'Gemini Pro (latest)' },
];

export const ROUTERAI_PRESET_ID = 'routerai';

/** Named so the model lookup can recognise a hand-configured record by its URL. */
export const ROUTERAI_BASE_URL = 'https://routerai.ru/api/v1';

export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: 'openai',
    label: 'OpenAI',
    protocol: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o',
    imageSidePx: 1568,
    maxImages: 8,
    supportsImages: true,
    maxResponseTokens: 2048,
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    protocol: 'openai',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
    imageSidePx: 1568,
    maxImages: 4,
    supportsImages: false,
    maxResponseTokens: 2048,
    notes: 'Text-only: the chat sends study metadata and measurements, not PNGs.',
  },
  {
    id: 'anthropic',
    label: 'Anthropic',
    protocol: 'anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    model: 'claude-sonnet-4-5',
    imageSidePx: 1568,
    maxImages: 8,
    supportsImages: true,
    maxResponseTokens: 2048,
  },
  {
    id: 'ollama',
    label: 'Ollama (локально)',
    protocol: 'openai',
    baseUrl: 'http://localhost:11434/v1',
    model: 'llava',
    imageSidePx: 1024,
    maxImages: 4,
    supportsImages: true,
    maxResponseTokens: 1024,
    notes: 'Runs on the machine; the API key is ignored but must be non-empty.',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    protocol: 'openai',
    baseUrl: 'https://openrouter.ai/api/v1',
    model: 'google/gemini-2.0-flash-001',
    imageSidePx: 1568,
    maxImages: 8,
    supportsImages: true,
    maxResponseTokens: 2048,
  },
  {
    id: ROUTERAI_PRESET_ID,
    label: 'RouterAI',
    protocol: 'openai',
    baseUrl: ROUTERAI_BASE_URL,
    model: ROUTERAI_MODELS[0].id,
    models: ROUTERAI_MODELS,
    imageSidePx: 1568,
    maxImages: 8,
    supportsImages: true,
    // All four models stream SSE and accept `max_tokens`; the cap is a spending
    // guard, not a protocol limit, and the field stays editable.
    maxResponseTokens: 8192,
    notes:
      'OpenAI-совместимый шлюз routerai.ru: ключ из settings/keys, модель выбирается кнопкой ниже или вписывается вручную.',
  },
  {
    id: CUSTOM_PRESET_ID,
    label: 'Свой endpoint (OpenAI-совместимый)',
    protocol: 'openai',
    baseUrl: 'http://localhost:8000/v1',
    model: '',
    imageSidePx: 1568,
    maxImages: 4,
    supportsImages: true,
    maxResponseTokens: 2048,
    notes: 'Anything that speaks /chat/completions: vLLM, LM Studio, a proxy.',
  },
];

export const DEFAULT_PROVIDER_PRESET_ID = 'openai';

export function getProviderPreset(presetId: string): ProviderPreset {
  return (
    PROVIDER_PRESETS.find(preset => preset.id === presetId) ??
    PROVIDER_PRESETS.find(preset => preset.id === DEFAULT_PROVIDER_PRESET_ID)
  );
}

/** A brand-new provider record, filled from its preset. */
export function providerFromPreset(presetId: string, id = createProviderId()): ChatProvider {
  const preset = getProviderPreset(presetId);

  return {
    id,
    label: preset.label,
    presetId: preset.id,
    protocol: preset.protocol,
    baseUrl: preset.baseUrl,
    apiKey: '',
    model: preset.model,
    imageSidePx: preset.imageSidePx,
    maxImages: preset.maxImages,
    supportsImages: preset.supportsImages,
    maxResponseTokens: preset.maxResponseTokens,
    maxTurns: 6,
  };
}

let providerCounter = 0;

/**
 * Ids only need to be unique inside one browser profile; a counter plus a time
 * stamp avoids the collision a bare counter would have after a reload.
 */
export function createProviderId(): string {
  providerCounter += 1;
  return `provider-${Date.now().toString(36)}-${providerCounter}`;
}

/**
 * Models offered for a provider record.
 *
 * Resolved from three sources, in order, because a record can reach the UI in
 * shapes the preset alone does not cover:
 *
 * 1. the preset the record was created from;
 * 2. the base URL — a record saved as `custom` before RouterAI existed still
 *    points at the same gateway and should offer the same catalog;
 * 3. nothing, which leaves the free-text model field as the only input.
 *
 * Doing this here rather than in the panel means the chat header and the
 * connection dialog cannot disagree about what the endpoint can serve.
 */
export function providerModels(provider: Partial<ChatProvider> | undefined): ProviderModel[] {
  if (!provider) {
    return [];
  }

  const preset = presetById(provider.presetId);

  if (preset?.models?.length) {
    return preset.models;
  }

  const baseUrl = normalizeBaseUrl(provider.baseUrl ?? '').toLowerCase();

  return baseUrl === normalizeBaseUrl(ROUTERAI_BASE_URL).toLowerCase() ? ROUTERAI_MODELS : [];
}

/** The preset, only when it really exists; unlike `getProviderPreset` it does not fall back. */
function presetById(presetId: string | undefined): ProviderPreset | undefined {
  return presetId ? PROVIDER_PRESETS.find(preset => preset.id === presetId) : undefined;
}

export const PROVIDER_LIMITS = {
  minImageSidePx: 256,
  maxImageSidePx: 4096,
  minImages: 0,
  maxImages: 24,
  minResponseTokens: 128,
  maxResponseTokens: 32000,
  minTurns: 0,
  maxTurns: 40,
} as const;

function clamp(value: unknown, min: number, max: number, fallback: number): number {
  const numeric = Number(value);

  if (!Number.isFinite(numeric)) {
    return fallback;
  }

  return Math.min(max, Math.max(min, Math.round(numeric)));
}

/**
 * Makes any stored or hand-edited record safe to use.
 *
 * The same rule as in `modelProfile.ts`: a typo must degrade into a working
 * image size, not into a zero-width PNG or a request with 10 000 turns.
 */
export function normalizeProvider(provider: Partial<ChatProvider>): ChatProvider {
  const preset = getProviderPreset(provider.presetId ?? CUSTOM_PRESET_ID);
  const supportsImages = provider.supportsImages ?? preset.supportsImages;

  return {
    id: provider.id || createProviderId(),
    label: (provider.label ?? '').trim() || preset.label,
    presetId: provider.presetId || CUSTOM_PRESET_ID,
    protocol: provider.protocol === 'anthropic' ? 'anthropic' : 'openai',
    baseUrl: normalizeBaseUrl(provider.baseUrl ?? preset.baseUrl),
    apiKey: typeof provider.apiKey === 'string' ? provider.apiKey : '',
    model: (provider.model ?? preset.model).trim(),
    imageSidePx: clamp(
      provider.imageSidePx,
      PROVIDER_LIMITS.minImageSidePx,
      PROVIDER_LIMITS.maxImageSidePx,
      preset.imageSidePx
    ),
    maxImages: supportsImages
      ? clamp(
          provider.maxImages,
          Math.max(1, PROVIDER_LIMITS.minImages),
          PROVIDER_LIMITS.maxImages,
          preset.maxImages
        )
      : 0,
    supportsImages,
    maxResponseTokens: clamp(
      provider.maxResponseTokens,
      PROVIDER_LIMITS.minResponseTokens,
      PROVIDER_LIMITS.maxResponseTokens,
      preset.maxResponseTokens
    ),
    maxTurns: clamp(provider.maxTurns, PROVIDER_LIMITS.minTurns, PROVIDER_LIMITS.maxTurns, 6),
  };
}

/**
 * Trims a trailing slash and any `/chat/completions` the operator pasted along
 * with the base URL: joining would otherwise produce `/v1/chat/completions/chat/completions`.
 */
export function normalizeBaseUrl(value: string): string {
  const trimmed = (value ?? '').trim().replace(/\/+$/, '');

  return trimmed
    .replace(/\/chat\/completions$/i, '')
    .replace(/\/messages$/i, '')
    .replace(/\/+$/, '');
}

/**
 * Why a provider cannot be used yet: a key the caller turns into a translated
 * message, or `undefined` when the provider is usable.
 *
 * Codes rather than sentences, because the same check drives both the dialog and
 * the composer, and both must speak the interface language.
 */
export type ProviderProblem = 'none-selected' | 'no-base-url' | 'no-model' | 'no-api-key';

export function providerProblem(provider: ChatProvider | undefined): ProviderProblem | undefined {
  if (!provider) {
    return 'none-selected';
  }

  if (!provider.baseUrl) {
    return 'no-base-url';
  }

  if (!provider.model) {
    return 'no-model';
  }

  if (!provider.apiKey && !isKeylessHost(provider.baseUrl)) {
    return 'no-api-key';
  }

  return undefined;
}

const PROBLEM_KEYS: Record<ProviderProblem, string> = {
  'none-selected': 'ChatProblemNoProvider',
  'no-base-url': 'ChatProblemNoBaseUrl',
  'no-model': 'ChatProblemNoModel',
  'no-api-key': 'ChatProblemNoApiKey',
};

/** Interface message for a problem code. */
export function providerProblemText(
  problem: ProviderProblem | undefined,
  translate: (key: string) => string
): string | undefined {
  return problem ? translate(PROBLEM_KEYS[problem]) : undefined;
}

/** Local endpoints accept any key, so an empty one must not block the UI. */
export function isKeylessHost(baseUrl: string): boolean {
  try {
    const { hostname } = new URL(baseUrl);
    return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '0.0.0.0';
  } catch (error) {
    return false;
  }
}
