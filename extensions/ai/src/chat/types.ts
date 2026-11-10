/**
 * What the chat sends and what it keeps.
 *
 * The chat is deliberately model-agnostic: a provider is a small record the user
 * fills in the "connect a model" dialog, and the request builders in
 * `protocols.ts` translate it into one of the two wire formats. Nothing here
 * knows about OHIF, cornerstone or the harness — that keeps the transport layer
 * testable without a viewer.
 */

export type ChatProtocol = 'openai' | 'anthropic';

export type ChatRole = 'user' | 'assistant';

export interface ChatProvider {
  id: string;
  /** Shown in the model picker and the connection dialog. */
  label: string;
  /** Preset this provider was created from; `custom` when typed by hand. */
  presetId: string;
  protocol: ChatProtocol;
  /** e.g. `https://api.openai.com/v1`; the endpoint path is appended. */
  baseUrl: string;
  apiKey: string;
  model: string;
  /** Longest side of the PNGs the harness renders for this model. */
  imageSidePx: number;
  /** How many study images a single request may carry. */
  maxImages: number;
  /** `false` for text-only models: the chat then sends the metadata only. */
  supportsImages: boolean;
  /** Response cap; anthropic requires it, the OpenAI API treats it as optional. */
  maxResponseTokens: number;
  /** How many previous turns are replayed. Older ones are dropped. */
  maxTurns: number;
}

/** A rendered study image, ready to be embedded in a request. */
export interface ChatImage {
  renderId: string;
  file: string;
  width: number;
  height: number;
  /** Base64 PNG without the `data:` prefix, exactly as the API expects it. */
  base64: string;
}

export interface ChatTurnContext {
  bundleId?: string;
  studyLabel?: string;
  facts: number;
  unknowns: number;
  images: number;
  estimatedTokens: number;
  /** Human-readable notes: no decoded pixels, burned-in override, truncation… */
  warnings: string[];
}

export type ChatMessageStatus = 'streaming' | 'done' | 'error' | 'cancelled';

export interface ChatMessage {
  id: string;
  role: ChatRole;
  content: string;
  status: ChatMessageStatus;
  createdAt: number;
  /** Images that were attached to this turn, kept for the thumbnail strip. */
  images?: ChatImage[];
  context?: ChatTurnContext;
  /** Failure text for `status: 'error'`; already translated to a short line. */
  error?: string;
}

export interface ChatTurnInput {
  role: ChatRole;
  text: string;
  images?: ChatImage[];
}

export function imageDataUrl(image: ChatImage): string {
  return `data:image/png;base64,${image.base64}`;
}
