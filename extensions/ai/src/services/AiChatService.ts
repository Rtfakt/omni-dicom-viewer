import type { ServicesManager } from '@ohif/core';

import type { AiHarnessService, HarnessBundleResult, StudyScopeProblem } from './AiHarnessService';
import { StudyScopeError } from './AiHarnessService';
import { bytesToBase64 } from '../chat/base64';
import {
  ChatError,
  streamChat,
  testProviderConnection,
  type ConnectionTestResult,
} from '../chat/client';
import { compileChatPrompt } from '../chat/prompt';
import { providerProblem } from '../chat/providers';
import type { ChatImage, ChatProvider, ChatTurnContext } from '../chat/types';
import { selectTurnsForRequest, useChatStore } from '../chat/useChatStore';
import { getActiveProvider } from '../chat/useModelProviderStore';
import type { SelectionRequest } from '../harness/bundle/frameSelection';
import type { ModelProfile } from '../harness/schema/modelProfile';

/**
 * Chat over the existing harness.
 *
 * This service is the only place where "a study", "a model" and "a conversation"
 * meet. The harness already answers "what does this study contain, exactly, in a
 * form a model can read without inventing anything"; the chat adds the two
 * things it lacked — a free-form question and a place to put the answer — and
 * sends the same bundle (tags, unknowns, pixels-exact PNGs) the export panel
 * produces.
 *
 * Every turn rebuilds the PNGs with the connected endpoint's limits, so a
 * question about one series and a question about the whole study cannot silently
 * use different pixels.
 */

export interface SendMessageOptions {
  text: string;
  /** Rebuild the study context; by default only a missing context is rebuilt. */
  refreshContext?: boolean;
  /** Export profile id; when omitted the provider's own limits are used. */
  profileId?: string;
  /** Cap on images, applied on top of the provider's limit. */
  maxImages?: number;
  frameSelection?: SelectionRequest;
  allowBurnedIn?: boolean;
}

export interface SendMessageResult {
  ok: boolean;
  messageId?: string;
  /**
   * Failure reason: either a `ProviderProblem` code the UI translates, or the
   * raw text of a transport failure (which is already the provider's own message).
   */
  error?: string;
  /** Set when the request was refused because the patient/study scope was unclear. */
  scopeProblem?: StudyScopeProblem;
}

interface CachedContext {
  bundle: HarnessBundleResult['bundle'];
  images: ChatImage[];
  warnings: string[];
  studyInstanceUID?: string;
  /** Patient the context was built for; a mismatch invalidates the cache. */
  patientKey?: string;
}

export class AiChatService {
  public static REGISTRATION = {
    name: 'aiChatService',
    create: ({ servicesManager }: { servicesManager: ServicesManager }): AiChatService =>
      new AiChatService(servicesManager),
  };

  private readonly servicesManager: ServicesManager;
  /** Controller of the request in flight, for the Stop button. */
  private activeController?: AbortController;
  /** Context reused by follow-up questions until the study changes. */
  private cached: CachedContext | undefined;
  /** Guards against two Send clicks racing into two requests. */
  private sending = false;

  constructor(servicesManager: ServicesManager) {
    this.servicesManager = servicesManager;
    this.watchStudyChanges();
  }

  /**
   * Drops the cached context when the viewer switches study.
   *
   * `syncContext` already catches the switch at send time, but clearing on the
   * event means the panel can show "nothing is cached" immediately and the study
   * that was just closed does not linger in memory until the next question.
   *
   * Subscriptions are best-effort: the service is created in `preRegistration`,
   * before the hanging protocol has completed a run, and a service that has no
   * events is not an error here.
   */
  private watchStudyChanges(): void {
    const hangingProtocolService = this.servicesManager.services.hangingProtocolService;
    const eventName = hangingProtocolService?.EVENTS?.PROTOCOL_CHANGED;

    if (!eventName || typeof hangingProtocolService?.subscribe !== 'function') {
      return;
    }

    hangingProtocolService.subscribe(eventName, () => {
      this.invalidateContext();
    });
  }

  public get isBusy(): boolean {
    return useChatStore.getState().isStreaming;
  }

  /** Drops the cached context: called when the active study changes. */
  public invalidateContext(): void {
    this.cached = undefined;
  }

  /**
   * Drops the cached context unless it still describes the study on screen.
   *
   * The chat reuses the bundle across follow-up questions so a five-message
   * conversation does not re-render the study five times. That cache must never
   * outlive the study it was built from: a reader who opens the next patient
   * without reloading the page would otherwise send the previous patient's
   * pixels with the new question.
   */
  public syncContext(): void {
    if (!this.cached) {
      return;
    }

    const scope = this.harness()?.resolveScope?.();
    const studyInstanceUID = scope?.studyInstanceUID;
    const patientChanged =
      scope?.patientKey !== undefined &&
      this.cached.patientKey !== undefined &&
      scope.patientKey !== this.cached.patientKey;

    if (!studyInstanceUID || studyInstanceUID !== this.cached.studyInstanceUID || patientChanged) {
      this.cached = undefined;
    }
  }

  private harness(): AiHarnessService | undefined {
    return (this.servicesManager.services as unknown as Record<string, unknown>).aiHarnessService as
      | AiHarnessService
      | undefined;
  }

  public stop(): void {
    this.activeController?.abort();
    this.activeController = undefined;
  }

  public async testConnection(provider: ChatProvider): Promise<ConnectionTestResult> {
    return testProviderConnection(provider);
  }

  /**
   * Builds the study context with the provider's image limits.
   *
   * The provider's longest side and image count become a `ModelProfile`, so the
   * renderer produces exactly the PNGs the endpoint will receive: no upsizing
   * after the fact, no "we sent 12 images and hoped for the best".
   */
  private async buildContext(
    provider: ChatProvider,
    options: SendMessageOptions
  ): Promise<CachedContext> {
    // The service registry is untyped for extension-registered names, so the
    // record is widened once here rather than at every call site.
    const harness = this.harness();

    if (!harness) {
      throw new ChatError('aiHarnessService is not registered');
    }

    const maxImages = Math.max(0, Math.min(options.maxImages ?? provider.maxImages, provider.maxImages));
    const includeImages = provider.supportsImages && maxImages > 0;

    const profile: ModelProfile = {
      id: `chat:${provider.id}`,
      label: provider.model || provider.label,
      supportsImages: includeImages,
      maxImagesPerRequest: Math.max(1, maxImages),
      maxImageSidePx: provider.imageSidePx,
      imageFormat: 'png',
      maxContextTokens: 128000,
      supportsJsonMode: false,
    };

    const built = await harness.buildBundle({
      profile,
      frameSelection: options.frameSelection,
      allowBurnedIn: options.allowBurnedIn,
      includeImages,
    });

    const images = built.images.slice(0, maxImages).map(image => {
      const manifest = built.bundle.images.find(entry => entry.file === image.file);

      return {
        renderId: manifest?.renderId ?? image.file.replace(/\.png$/i, ''),
        file: image.file,
        width: manifest?.width ?? 0,
        height: manifest?.height ?? 0,
        base64: bytesToBase64(image.png),
      };
    });

    return {
      bundle: built.bundle,
      images,
      warnings: [...built.warnings, ...built.prompt.truncated],
      studyInstanceUID: built.bundle.study.studyInstanceUID,
      patientKey: built.scope?.patientKey,
    };
  }

  /** Sends a question and streams the answer into the chat store. */
  public async sendMessage(options: SendMessageOptions): Promise<SendMessageResult> {
    const text = options.text.trim();

    if (!text) {
      return { ok: false, error: 'empty question' };
    }

    if (this.sending) {
      return { ok: false, error: 'a request is already in flight' };
    }

    const provider = getActiveProvider();
    const problem = providerProblem(provider);

    if (problem) {
      return { ok: false, error: problem };
    }

    const store = useChatStore.getState();
    let context: CachedContext;

    try {
      // The cache is only valid for the study it was built from: sending the
      // previous patient's pixels after the reader moved on is the failure this
      // guard exists to prevent.
      if (!options.refreshContext) {
        this.syncContext();
      }

      context =
        options.refreshContext || !this.cached
          ? await this.buildContext(provider, options)
          : this.cached;
      this.cached = context;
    } catch (error) {
      // A failed bundle build becomes a visible assistant bubble: the user pressed
      // Send, and silence would read as "the button is broken".
      const failure = error as Error;
      const scopeProblem = failure instanceof StudyScopeError ? failure.code : undefined;
      // A scope refusal is a code: the panel translates it. Anything else keeps
      // its own message, which is already the provider's or the reader's words.
      const message = scopeErrorText(failure) ?? failure.message;

      const messageId = store.appendAssistantMessage({
        role: 'assistant',
        content: '',
        status: 'error',
        error: message,
      });

      return { ok: false, messageId, error: message, scopeProblem };
    }

    const attachedImages = provider.supportsImages ? context.images : [];
    const compiled = compileChatPrompt({
      bundle: context.bundle,
      provider,
      imageCount: attachedImages.length,
    });

    const turnContext: ChatTurnContext = {
      bundleId: context.bundle.bundleId,
      studyLabel: describeStudy(context.bundle),
      facts: context.bundle.facts.length,
      unknowns: context.bundle.unknowns.length,
      images: attachedImages.length,
      estimatedTokens: compiled.estimatedTokens,
      warnings: [...context.warnings, ...compiled.warnings],
    };

    store.appendUserMessage({
      role: 'user',
      content: text,
      status: 'done',
      images: attachedImages,
      context: turnContext,
    });

    const assistantId = useChatStore.getState().appendAssistantMessage({
      role: 'assistant',
      content: '',
      status: 'streaming',
    });

    // Only the newest user turn carries pixels. Earlier turns are already
    // described by their own text, and resending every image on every turn is
    // what makes a five-message conversation cost ten times one question.
    const history = selectTurnsForRequest(useChatStore.getState().messages, provider.maxTurns);
    const lastUserIndex = history.map(message => message.role).lastIndexOf('user');
    const turns = history.map((message, index) => ({
      role: message.role,
      text: message.content,
      images: index === lastUserIndex ? attachedImages : undefined,
    }));

    const controller = new AbortController();
    this.activeController = controller;
    this.sending = true;
    useChatStore.getState().setStreaming(true);

    try {
      await streamChat({
        provider,
        system: compiled.system,
        turns,
        signal: controller.signal,
        onDelta: delta => useChatStore.getState().appendToMessage(assistantId, delta),
      });

      const final = useChatStore
        .getState()
        .messages.find(message => message.id === assistantId);
      const answered = Boolean(final?.content.trim());

      useChatStore
        .getState()
        .finishMessage(
          assistantId,
          answered ? 'done' : 'error',
          answered ? undefined : 'the model returned an empty answer'
        );

      return { ok: answered, messageId: assistantId, error: answered ? undefined : 'empty answer' };
    } catch (error) {
      const message = (error as Error).message;
      const cancelled = controller.signal.aborted;

      useChatStore
        .getState()
        .finishMessage(assistantId, cancelled ? 'cancelled' : 'error', cancelled ? undefined : message);

      return { ok: false, messageId: assistantId, error: message };
    } finally {
      this.sending = false;
      this.activeController = undefined;
      useChatStore.getState().setStreaming(false);
    }
  }
}

function describeStudy(bundle: HarnessBundleResult['bundle']): string {
  const modality = bundle.study.modality || '?';
  const { seriesCount, instanceCount } = bundle.study;

  return `${modality} · ${seriesCount} ser. · ${instanceCount} inst.`;
}

/**
 * A refusal from the scope check, in words the reader can act on.
 *
 * The codes travel to the panel as `scopeProblem` so the bubble can be rendered
 * in the interface language; this text is the fallback for a caller that only
 * has the message (the export panel, a console, a log). Returning `undefined`
 * for anything else keeps genuine failures (a broken endpoint, a corrupted
 * study) intact.
 */
function scopeErrorText(error: Error): string | undefined {
  if (!(error instanceof StudyScopeError)) {
    return undefined;
  }

  if (error.code === 'mixed-patients') {
    return 'Исследование содержит данные нескольких пациентов: отправить его как одно исследование одного пациента нельзя.';
  }

  if (error.code === 'ambiguous-study') {
    return 'Загружено несколько исследований, ни одно не выбрано: откройте нужное исследование и повторите.';
  }

  return 'Исследование не открыто: откройте исследование перед вопросом.';
}
