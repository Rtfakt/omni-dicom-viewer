import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Icons, ScrollArea } from '@ohif/ui-next';

import type { AiChatService } from '../../services/AiChatService';
import type { StudyScope } from '../../services/patientScope';
import { CHAT_STARTER_QUESTIONS } from '../../chat/prompt';
import { providerModels, providerProblem, providerProblemText } from '../../chat/providers';
import { useChatStore } from '../../chat/useChatStore';
import { useModelProviderStore } from '../../chat/useModelProviderStore';
import { useStudyScope } from '../../logic/useStudyScope';
import ChatMessageBubble from './ChatMessageBubble';
import ModelConnectionDialog from './ModelConnectionDialog';

/**
 * The chat window.
 *
 * Layout follows the desktop app this viewer is used next to: the conversation
 * scrolls, the composer sticks to the bottom, and the model that will answer is
 * named right above it — a chat that does not say which model is connected is
 * the most common way to send a study somewhere unintended.
 *
 * The panel owns no request logic: `AiChatService` streams into the store and the
 * panel renders whatever the store holds, so closing the panel mid-answer does
 * not cancel the answer.
 */

type ChatPanelProps = {
  servicesManager?: withAppTypes['servicesManager'];
};

const COMPOSER_MAX_HEIGHT = 140;

export default function AiChatPanel({ servicesManager }: ChatPanelProps) {
  const { t, i18n } = useTranslation('AI');
  const messages = useChatStore(state => state.messages);
  const isStreaming = useChatStore(state => state.isStreaming);
  const clear = useChatStore(state => state.clear);
  const providers = useModelProviderStore(state => state.providers);
  const activeProviderId = useModelProviderStore(state => state.activeProviderId);
  const setActiveProvider = useModelProviderStore(state => state.setActiveProvider);
  const updateProvider = useModelProviderStore(state => state.updateProvider);

  const [draft, setDraft] = useState('');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);

  // Registered extension services are not part of core's `Services` interface, so
  // the record is widened once instead of casting at every use.
  const services = (servicesManager as unknown as { services?: Record<string, unknown> })?.services;
  const chatService = services?.aiChatService as AiChatService | undefined;
  const activeProvider = useMemo(
    () => providers.find(provider => provider.id === activeProviderId) ?? providers[0],
    [providers, activeProviderId]
  );
  const problem = providerProblem(activeProvider);
  const problemText = providerProblemText(problem, t);
  const language = i18n.language?.startsWith('ru') ? 'ru' : 'en';
  // Models the active endpoint can serve (RouterAI ships four). Resolved from
  // the provider record, so an endpoint saved as `custom` but pointing at the
  // same gateway still offers the catalog instead of a single locked model.
  const activeModels = providerModels(activeProvider);
  const canSwitchModel = activeModels.length > 1;
  const scope = useStudyScope(servicesManager);
  const scopeText = describeScope(scope, t);

  // A new delta must scroll the transcript even when the user has not touched it;
  // a strict `scrollIntoView` on every chunk would fight the reader scrolling back,
  // so it only follows when the view is already near the bottom.
  useEffect(() => {
    const element = bottomRef.current;
    const viewport = element?.parentElement;

    if (!element || !viewport) {
      return;
    }

    const distance = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight;

    if (distance < 120) {
      element.scrollIntoView({ block: 'end' });
    }
  }, [messages]);

  const send = useCallback(async () => {
    const text = draft.trim();

    if (!text || isStreaming || !chatService) {
      return;
    }

    setDraft('');
    setSendError(null);

    const result = await chatService.sendMessage({ text });

    if (!result.ok && result.error) {
      setSendError(result.error);
    }
  }, [chatService, draft, isStreaming]);

  const onKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
      // Enter sends, Shift+Enter breaks the line — the convention every chat the
      // reader already uses has, and the one that makes a two-line question cheap.
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        void send();
      }
    },
    [send]
  );

  const insertStarter = useCallback((question: string) => {
    setDraft(question);
    composerRef.current?.focus();
  }, []);

  const hasMessages = messages.length > 0;
  // A request that cannot name one patient is not sent at all: the button says
  // why instead of producing an error bubble after the fact.
  const scopeBlocked = Boolean(scope?.problem);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="border-input flex items-center justify-between gap-1 border-b px-2 py-1">
        <div className="flex min-w-0 flex-col">
          <span className="text-muted-foreground text-xxs">{t('ChatModelLabel')}</span>
          {providers.length > 1 ? (
            <select
              className="bg-background text-foreground w-full max-w-[12rem] truncate text-sm outline-none"
              value={activeProvider?.id ?? ''}
              onChange={event => setActiveProvider(event.target.value)}
            >
              {providers.map(provider => (
                <option key={provider.id} value={provider.id}>
                  {provider.label} · {provider.model}
                </option>
              ))}
            </select>
          ) : (
            <span className="text-foreground truncate text-sm">
              {activeProvider
                ? `${activeProvider.label} · ${activeProvider.model}`
                : t('ChatNoModel')}
            </span>
          )}
          {canSwitchModel ? (
            <select
              className="bg-background text-muted-foreground w-full max-w-[12rem] truncate text-xs outline-none"
              value={activeProvider.model}
              disabled={isStreaming}
              title={t('ChatSwitchModel')}
              onChange={event => updateProvider(activeProvider.id, { model: event.target.value })}
            >
              {activeModels.map(model => (
                <option key={model.id} value={model.id}>
                  {model.label}
                </option>
              ))}
              {activeModels.some(model => model.id === activeProvider.model) ? null : (
                <option value={activeProvider.model}>{activeProvider.model}</option>
              )}
            </select>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setDialogOpen(true)}
            title={t('ChatConnectModel')}
          >
            <Icons.settings className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={clear}
            disabled={!hasMessages || isStreaming}
            title={t('ChatClear')}
          >
            <Icons.ByName name="old-trash" className="h-4 w-4" />
          </Button>
        </div>
      </div>

      <ScrollArea className="min-h-0 flex-1">
        <div className="flex flex-col gap-3 p-2">
          {!hasMessages ? (
            <div className="flex flex-col gap-2 p-1">
              <p className="text-muted-foreground text-sm">{t('ChatEmptyHint')}</p>
              <div className="flex flex-col items-start gap-1">
                {CHAT_STARTER_QUESTIONS.map(question => (
                  <Button
                    key={question.id}
                    variant="outline"
                    size="sm"
                    className="h-auto whitespace-normal py-1 text-left"
                    onClick={() => insertStarter(question[language])}
                  >
                    {question[language]}
                  </Button>
                ))}
              </div>
            </div>
          ) : (
            messages.map(message => <ChatMessageBubble key={message.id} message={message} />)
          )}
          <div ref={bottomRef} />
        </div>
      </ScrollArea>

      {problem ? (
        <div className="border-input flex items-center justify-between gap-2 border-t px-2 py-1">
          <span className="text-xs text-amber-500">{problemText}</span>
          <Button variant="secondary" size="sm" onClick={() => setDialogOpen(true)}>
            {t('ChatConnectModel')}
          </Button>
        </div>
      ) : null}

      {sendError ? <div className="break-words px-2 text-xs text-red-500">{sendError}</div> : null}

      <div className="border-input flex flex-col gap-1 border-t p-2">
        <div className="flex items-end gap-1">
          <textarea
            ref={composerRef}
            className="border-input bg-background text-foreground placeholder:text-muted-foreground focus-visible:ring-ring min-h-[2.25rem] flex-1 resize-none rounded border px-2 py-1 text-sm focus-visible:outline-none focus-visible:ring-1"
            style={{ maxHeight: COMPOSER_MAX_HEIGHT }}
            rows={Math.min(5, Math.max(1, draft.split('\n').length))}
            placeholder={hasMessages ? t('ChatFollowUpPlaceholder') : t('ChatAskPlaceholder')}
            value={draft}
            onChange={event => setDraft(event.target.value)}
            onKeyDown={onKeyDown}
            disabled={!chatService}
          />
          {isStreaming ? (
            <Button
              variant="secondary"
              size="sm"
              className="h-9"
              onClick={() => chatService?.stop()}
            >
              {t('ChatStop')}
            </Button>
          ) : (
            <Button
              variant="default"
              size="sm"
              className="h-9"
              onClick={send}
              disabled={!draft.trim() || Boolean(problem) || !chatService || scopeBlocked}
            >
              {t('ChatSend')}
            </Button>
          )}
        </div>
        <div className="flex flex-col gap-1">
          <div className="flex flex-col gap-0.5">
            <span className="text-muted-foreground text-xxs">{t('ChatScopeLabel')}</span>
            <span
              className={`truncate text-xs ${
                scope?.problem ? 'text-amber-500' : 'text-muted-foreground'
              }`}
              title={scope?.warnings?.join('\n') || undefined}
            >
              {scopeText}
            </span>
          </div>
          <span className="text-muted-foreground text-xxs">
            {activeProvider?.supportsImages
              ? t('ChatImagesHint', {
                  count: activeProvider.maxImages,
                  side: activeProvider.imageSidePx,
                })
              : t('ChatTextOnlyHint')}
          </span>
        </div>
      </div>

      <ModelConnectionDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        chatService={chatService}
      />
    </div>
  );
}

/**
 * What the next request would send, in one line.
 *
 * The reader must be able to answer "whose study is this?" without opening a
 * dialog. Counts come from the scope, not from the last answer, so the line is
 * still right before the first question of a session.
 */
function describeScope(
  scope: StudyScope | undefined,
  translate: (key: string, options?: Record<string, unknown>) => string
): string {
  if (!scope) {
    return translate('ChatScopeUnknown');
  }

  if (scope.problem === 'ambiguous-study') {
    return translate('ChatScopeAmbiguous');
  }

  if (scope.problem === 'no-study' || !scope.studyInstanceUID) {
    return translate('ChatScopeNoStudy');
  }

  const label = scope.patientKey
    ? scope.patientKey.replace(/^(id|name):/, '')
    : translate('ChatScopeAnonymous');

  return translate('ChatScopeLine', {
    patient: label,
    studies: scope.otherStudies.length,
    others: scope.otherPatientStudies.length,
  });
}
