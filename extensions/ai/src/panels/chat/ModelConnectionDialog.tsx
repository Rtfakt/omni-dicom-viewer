import React, { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Icons,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
} from '@ohif/ui-next';

import type { AiChatService } from '../../services/AiChatService';
import {
  getProviderPreset,
  providerModels,
  PROVIDER_LIMITS,
  PROVIDER_PRESETS,
  providerProblem,
  providerProblemText,
} from '../../chat/providers';
import type { ChatProvider } from '../../chat/types';
import { useModelProviderStore } from '../../chat/useModelProviderStore';

/**
 * The "connect a model" window.
 *
 * Two panes, like the settings window in the desktop app: the list of endpoints
 * on the left, the selected one's fields on the right. Adding an endpoint is a
 * single button — every preset is a filled-in form, never a dead end, and the
 * last preset ("own endpoint") is what a hospital gateway or a local vLLM uses.
 *
 * The key field is a password input with a reveal toggle and a note that the
 * value stays in this browser; a radiologist must be able to see what was typed,
 * and must know where it is stored.
 */

type ConnectionDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  chatService?: AiChatService;
};

type TestState = { status: 'idle' | 'busy' | 'ok' | 'error'; message?: string };

export default function ModelConnectionDialog({
  open,
  onOpenChange,
  chatService,
}: ConnectionDialogProps) {
  const { t } = useTranslation('AI');
  const providers = useModelProviderStore(state => state.providers);
  const activeProviderId = useModelProviderStore(state => state.activeProviderId);
  const setActiveProvider = useModelProviderStore(state => state.setActiveProvider);
  const addProvider = useModelProviderStore(state => state.addProvider);
  const updateProvider = useModelProviderStore(state => state.updateProvider);
  const removeProvider = useModelProviderStore(state => state.removeProvider);

  const [selectedId, setSelectedId] = useState<string | undefined>(activeProviderId);
  const [presetId, setPresetId] = useState(PROVIDER_PRESETS[0].id);
  const [showKey, setShowKey] = useState(false);
  const [test, setTest] = useState<TestState>({ status: 'idle' });

  const selected = useMemo(
    () => providers.find(provider => provider.id === selectedId) ?? providers[0],
    [providers, selectedId]
  );

  const problem = selected ? providerProblem(selected) : undefined;
  const problemText = providerProblemText(problem, t);
  // Models the endpoint is known to serve. The text field below stays editable:
  // the list shortens typing, it does not restrict what the gateway may offer.
  const presetModels = providerModels(selected);

  const patch = useCallback(
    (changes: Partial<ChatProvider>) => {
      if (!selected) {
        return;
      }

      updateProvider(selected.id, changes);
      setTest({ status: 'idle' });
    },
    [selected, updateProvider]
  );

  const onAdd = useCallback(() => {
    const id = addProvider(presetId);
    setSelectedId(id);
    setTest({ status: 'idle' });
  }, [addProvider, presetId]);

  const onRemove = useCallback(() => {
    if (!selected) {
      return;
    }

    removeProvider(selected.id);
    setSelectedId(undefined);
    setTest({ status: 'idle' });
  }, [removeProvider, selected]);

  const onTest = useCallback(async () => {
    if (!selected || !chatService) {
      return;
    }

    setTest({ status: 'busy' });

    const result = await chatService.testConnection(selected);

    setTest(
      result.ok
        ? { status: 'ok', message: result.model }
        : { status: 'error', message: result.error ?? 'connection failed' }
    );
  }, [chatService, selected]);

  const onUse = useCallback(() => {
    if (!selected) {
      return;
    }

    setActiveProvider(selected.id);
    onOpenChange(false);
  }, [onOpenChange, selected, setActiveProvider]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        unstyled
        className="bg-muted flex h-[86vh] max-h-[44rem] w-[46rem] max-w-[95vw] flex-col gap-0 overflow-hidden rounded p-0 shadow-lg"
      >
        <DialogHeader className="border-input flex flex-row items-center justify-between border-b px-3 py-2">
          <DialogTitle className="text-base">{t('ChatConnectModel')}</DialogTitle>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => onOpenChange(false)}
            title={t('ChatCancel')}
          >
            <Icons.close className="h-4 w-4" />
          </Button>
        </DialogHeader>

        <div className="flex min-h-0 flex-1">
          <div className="border-input flex w-52 shrink-0 flex-col border-r">
            <div className="min-h-0 flex-1 overflow-y-auto p-1">
              {providers.length === 0 ? (
                <p className="text-muted-foreground p-2 text-xs">{t('ChatNoProviders')}</p>
              ) : (
                providers.map(provider => (
                  <button
                    key={provider.id}
                    type="button"
                    className={[
                      'mb-0.5 flex w-full flex-col items-start rounded px-2 py-1 text-left',
                      provider.id === selected?.id ? 'bg-primary/20' : 'hover:bg-primary/10',
                    ].join(' ')}
                    onClick={() => {
                      setSelectedId(provider.id);
                      setTest({ status: 'idle' });
                    }}
                  >
                    <span className="text-foreground w-full truncate text-sm">
                      {provider.label}
                    </span>
                    <span className="text-muted-foreground w-full truncate text-xs">
                      {provider.model || t('ChatNoModel')}
                    </span>
                    {provider.id === activeProviderId ? (
                      <span className="text-highlight text-xxs">{t('ChatActive')}</span>
                    ) : null}
                  </button>
                ))
              )}
            </div>

            <div className="border-input flex flex-col gap-1 border-t p-2">
              <Select value={presetId} onValueChange={setPresetId}>
                <SelectTrigger className="h-7 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PROVIDER_PRESETS.map(preset => (
                    <SelectItem key={preset.id} value={preset.id} className="text-xs">
                      {preset.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button variant="outline" size="sm" onClick={onAdd}>
                {t('ChatAddProvider')}
              </Button>
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto p-3">
            {!selected ? (
              <p className="text-muted-foreground text-sm">{t('ChatConnectHint')}</p>
            ) : (
              <div className="flex flex-col gap-2">
                <Field label={t('ChatProviderName')}>
                  <Input
                    className="h-7"
                    value={selected.label}
                    onChange={event => patch({ label: event.target.value })}
                  />
                </Field>

                <Field label={t('ChatProtocol')}>
                  <Select
                    value={selected.protocol}
                    onValueChange={value => patch({ protocol: value as ChatProvider['protocol'] })}
                  >
                    <SelectTrigger className="h-7">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="openai">OpenAI-compatible (/chat/completions)</SelectItem>
                      <SelectItem value="anthropic">Anthropic (/messages)</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>

                <Field label={t('ChatBaseUrl')}>
                  <Input
                    className="h-7"
                    value={selected.baseUrl}
                    spellCheck={false}
                    onChange={event => patch({ baseUrl: event.target.value })}
                  />
                </Field>

                <Field label={t('ChatModelName')}>
                  <Input
                    className="h-7"
                    value={selected.model}
                    spellCheck={false}
                    onChange={event => patch({ model: event.target.value })}
                  />
                </Field>

                {presetModels.length > 0 ? (
                  <div className="flex flex-wrap gap-1">
                    {presetModels.map(presetModel => (
                      <button
                        key={presetModel.id}
                        type="button"
                        title={presetModel.id}
                        className={[
                          'text-xxs max-w-full truncate rounded border px-1.5 py-0.5',
                          presetModel.id === selected.model
                            ? 'border-highlight text-highlight'
                            : 'border-input text-muted-foreground hover:bg-primary/10',
                        ].join(' ')}
                        onClick={() => patch({ model: presetModel.id })}
                      >
                        {presetModel.label}
                      </button>
                    ))}
                  </div>
                ) : null}

                <Field label={t('ChatApiKey')} hint={t('ChatApiKeyHint')}>
                  <div className="flex gap-1">
                    <Input
                      className="h-7"
                      type={showKey ? 'text' : 'password'}
                      value={selected.apiKey}
                      spellCheck={false}
                      autoComplete="off"
                      onChange={event => patch({ apiKey: event.target.value })}
                    />
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => setShowKey(value => !value)}
                      title={showKey ? t('ChatHideKey') : t('ChatShowKey')}
                    >
                      <Icons.ByName name="icon-search" className="h-4 w-4" />
                    </Button>
                  </div>
                </Field>

                <div className="border-input mt-1 grid grid-cols-2 gap-2 border-t pt-2">
                  <Field label={t('ChatImageSide')} hint={t('ChatImageSideHint')}>
                    <Input
                      className="h-7"
                      type="number"
                      min={PROVIDER_LIMITS.minImageSidePx}
                      max={PROVIDER_LIMITS.maxImageSidePx}
                      value={selected.imageSidePx}
                      onChange={event => patch({ imageSidePx: Number(event.target.value) })}
                    />
                  </Field>

                  <Field label={t('ChatMaxImages')}>
                    <Input
                      className="h-7"
                      type="number"
                      min={0}
                      max={PROVIDER_LIMITS.maxImages}
                      disabled={!selected.supportsImages}
                      value={selected.maxImages}
                      onChange={event => patch({ maxImages: Number(event.target.value) })}
                    />
                  </Field>

                  <Field label={t('ChatMaxTokens')}>
                    <Input
                      className="h-7"
                      type="number"
                      min={PROVIDER_LIMITS.minResponseTokens}
                      max={PROVIDER_LIMITS.maxResponseTokens}
                      value={selected.maxResponseTokens}
                      onChange={event => patch({ maxResponseTokens: Number(event.target.value) })}
                    />
                  </Field>

                  <Field label={t('ChatMaxTurns')}>
                    <Input
                      className="h-7"
                      type="number"
                      min={PROVIDER_LIMITS.minTurns}
                      max={PROVIDER_LIMITS.maxTurns}
                      value={selected.maxTurns}
                      onChange={event => patch({ maxTurns: Number(event.target.value) })}
                    />
                  </Field>
                </div>

                <label className="mt-1 flex items-center justify-between gap-2">
                  <span className="text-foreground text-sm">{t('ChatSupportsImages')}</span>
                  <Switch
                    checked={selected.supportsImages}
                    onCheckedChange={checked => patch({ supportsImages: checked })}
                  />
                </label>

                {getProviderPreset(selected.presetId).notes ? (
                  <p className="text-muted-foreground text-xs">
                    {getProviderPreset(selected.presetId).notes}
                  </p>
                ) : null}

                <div className="flex items-center gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={onTest}
                    disabled={test.status === 'busy' || Boolean(problem)}
                  >
                    {test.status === 'busy' ? t('ChatTesting') : t('ChatTestConnection')}
                  </Button>
                  {problemText ? (
                    <span className="text-muted-foreground text-xs">{problemText}</span>
                  ) : null}
                  {test.status === 'ok' ? (
                    <span className="text-xs text-green-500">{t('ChatTestOk')}</span>
                  ) : null}
                </div>

                {test.status === 'error' && test.message ? (
                  <p className="break-words text-xs text-red-500">{test.message}</p>
                ) : null}
              </div>
            )}
          </div>
        </div>

        <DialogFooter className="border-input flex items-center justify-between border-t px-3 py-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={onRemove}
            disabled={!selected}
            className="text-red-500"
          >
            {t('ChatRemoveProvider')}
          </Button>
          <div className="flex gap-2">
            <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>
              {t('ChatCancel')}
            </Button>
            <Button variant="default" size="sm" onClick={onUse} disabled={!selected}>
              {t('ChatUseProvider')}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-0.5">
      <label className="text-muted-foreground text-xs">{label}</label>
      {children}
      {hint ? <span className="text-muted-foreground text-xxs">{hint}</span> : null}
    </div>
  );
}
