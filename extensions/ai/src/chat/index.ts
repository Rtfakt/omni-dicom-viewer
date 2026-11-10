export type {
  ChatImage,
  ChatMessage,
  ChatMessageStatus,
  ChatProtocol,
  ChatProvider,
  ChatRole,
  ChatTurnContext,
  ChatTurnInput,
} from './types';
export { imageDataUrl } from './types';

export {
  CUSTOM_PRESET_ID,
  DEFAULT_PROVIDER_PRESET_ID,
  getProviderPreset,
  isKeylessHost,
  normalizeBaseUrl,
  normalizeProvider,
  providerFromPreset,
  providerModels,
  providerProblem,
  createProviderId,
  PROVIDER_LIMITS,
  PROVIDER_PRESETS,
  ROUTERAI_BASE_URL,
  ROUTERAI_MODELS,
  ROUTERAI_PRESET_ID,
  type ProviderModel,
  type ProviderPreset,
} from './providers';

export {
  buildChatRequest,
  createStreamParser,
  extractErrorMessage,
  extractFullText,
  type ChatRequest,
} from './protocols';

export { ChatError, streamChat, testProviderConnection } from './client';
export { compileChatPrompt, CHAT_STARTER_QUESTIONS } from './prompt';
export { selectTurnsForRequest, useChatStore } from './useChatStore';
export {
  getActiveProvider,
  STORAGE_KEY as PROVIDER_STORAGE_KEY,
  useModelProviderStore,
} from './useModelProviderStore';
export { bytesToBase64, base64ToBytes } from './base64';
