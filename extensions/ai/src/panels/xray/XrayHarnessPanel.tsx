import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Button,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@ohif/ui-next';

import type { AiHarnessService, HarnessBundleResult } from '../../services/AiHarnessService';
import { StudyScopeError } from '../../services/AiHarnessService';
import type { SelectionRequest } from '../../harness/bundle/frameSelection';

/**
 * Export panel: what will be sent to a model, with the numbers that matter.
 *
 * The panel shows facts and unknowns before the export, not after: the most
 * common mistake with an LLM pipeline is to send a study whose projection and
 * laterality were never in DICOM, and only notice it in the answer.
 */

const PROFILE_OPTIONS = [
  { id: 'conservative-1568', label: '1568 px · до 8 изображений' },
  { id: 'small-vlm-768', label: '768 px · 1 изображение' },
  { id: 'text-only', label: 'Только текст' },
];

export default function XrayHarnessPanel({ servicesManager }: withAppTypes) {
  const { t } = useTranslation('AI');
  const [profileId, setProfileId] = useState('conservative-1568');
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'error'>('idle');
  const [result, setResult] = useState<HarnessBundleResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [frameLimit, setFrameLimit] = useState<'all' | 'spacing' | 'max'>('all');

  // Extension services are not part of core's `Services` interface, so the
  // record is widened once here instead of casting at every use.
  const harness = (servicesManager?.services as unknown as Record<string, unknown>)
    ?.aiHarnessService as AiHarnessService | undefined;

  useEffect(() => {
    // Profiles are data; the panel only needs the ones the service knows.
    const capabilities = harness?.getCapabilities?.();

    if (capabilities?.profiles?.length) {
      setProfileId(capabilities.profiles[0].id);
    }
  }, [harness]);

  const frameSelection = useMemo<SelectionRequest | undefined>(() => {
    if (frameLimit === 'spacing') {
      return { kind: 'spacing', spacingMm: 10 };
    }

    if (frameLimit === 'max') {
      return { kind: 'sequential', maxSlices: 8 };
    }

    return undefined;
  }, [frameLimit]);

  const build = useCallback(async () => {
    if (!harness) {
      setError('aiHarnessService is not registered');
      setState('error');
      return;
    }

    setState('busy');
    setError(null);

    try {
      const built = await harness.buildBundle({ profileId, frameSelection });
      setResult(built);
      setState('done');
    } catch (buildError) {
      // A scope refusal is a code; the panel translates the codes it knows and
      // shows the message of anything else unchanged.
      setError(scopeErrorText(buildError as Error, t));
      setState('error');
    }
  }, [harness, profileId, frameSelection, t]);

  const copyPrompt = useCallback(async () => {
    if (!result) {
      return;
    }

    await navigator.clipboard.writeText(result.promptText);
  }, [result]);

  const download = useCallback(async () => {
    if (!harness) {
      return;
    }

    setState('busy');

    try {
      const exported = await harness.exportBundle({ profileId, frameSelection });
      const blob = new Blob([exported.bytes], { type: 'application/zip' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');

      link.href = url;
      link.download = exported.fileName;
      link.click();
      URL.revokeObjectURL(url);
      setState('done');
    } catch (exportError) {
      setError((exportError as Error).message);
      setState('error');
    }
  }, [harness, profileId, frameSelection]);

  const unknowns = result?.bundle.unknowns ?? [];
  const heuristic = result?.bundle.facts.filter(fact => fact.source === 'heuristic') ?? [];

  return (
    <div className="flex flex-col gap-3 p-3 text-sm">
      <div className="flex flex-col gap-1">
        <label className="text-muted-foreground text-xs">{t('HarnessProfile')}</label>
        <Select value={profileId} onValueChange={setProfileId}>
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {PROFILE_OPTIONS.map(option => (
              <SelectItem key={option.id} value={option.id}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="flex flex-col gap-1">
        <label className="text-muted-foreground text-xs">{t('HarnessFrames')}</label>
        <Select
          value={frameLimit}
          onValueChange={value => setFrameLimit(value as typeof frameLimit)}
        >
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t('HarnessFramesAll')}</SelectItem>
            <SelectItem value="spacing">{t('HarnessFramesSpacing')}</SelectItem>
            <SelectItem value="max">{t('HarnessFramesMax')}</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="flex flex-col gap-1">
        <label className="text-muted-foreground text-xs">{t('ChatScopeLabel')}</label>
        <span className="text-xs break-all">
          {result?.scope
            ? result.scope.patientKey?.replace(/^(id|name):/, '') ||
              t('ChatScopeAnonymous')
            : t('ChatScopeUnknown')}
        </span>
      </div>

      <div className="flex gap-2">
        <Button variant="default" size="sm" onClick={build} disabled={state === 'busy'}>
          {t('HarnessBuild')}
        </Button>
        <Button variant="secondary" size="sm" onClick={copyPrompt} disabled={!result}>
          {t('HarnessCopyPrompt')}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          onClick={download}
          disabled={!result || state === 'busy'}
        >
          {t('HarnessDownload')}
        </Button>
      </div>

      {error && <div className="text-xs text-red-500">{error}</div>}

      {result && (
        <div className="flex flex-col gap-2">
          <div className="text-xs">
            <div>
              {t('HarnessStudy')}: {result.bundle.study.modality} · {t('HarnessSeries')}{' '}
              {result.bundle.study.seriesCount} · {t('HarnessImages')} {result.images.length}
            </div>
            <div>
              {t('HarnessFacts')}: {result.bundle.facts.length} · {t('HarnessTokens')} ≈{' '}
              {result.prompt.estimatedTokens}
            </div>
            <div className="text-muted-foreground break-all">{result.bundle.bundleId}</div>
          </div>

          {!result.validation.valid && (
            <div className="text-xs text-red-500">
              {t('HarnessInvalid')}
              <ul className="list-disc pl-4">
                {result.validation.errors.slice(0, 3).map(message => (
                  <li key={message}>{message}</li>
                ))}
              </ul>
            </div>
          )}

          {unknowns.length > 0 && (
            <div className="text-xs">
              <div className="font-semibold">{t('HarnessUnknowns')}</div>
              <ul className="list-disc pl-4">
                {unknowns.slice(0, 6).map(unknown => (
                  <li key={unknown.key}>
                    {unknown.key} ({unknown.reason})
                  </li>
                ))}
              </ul>
            </div>
          )}

          {heuristic.length > 0 && (
            <div className="text-xs">
              <div className="font-semibold">{t('HarnessAssumptions')}</div>
              <ul className="list-disc pl-4">
                {heuristic.slice(0, 4).map(fact => (
                  <li key={fact.key}>
                    {fact.key} = {String(fact.value)}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {result.warnings.length > 0 && (
            <div className="text-muted-foreground text-xs">
              {result.warnings.slice(0, 3).map(warning => (
                <div key={warning}>{warning}</div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export { PROFILE_OPTIONS };

/**
 * A refusal from the patient/study check, in the interface language.
 *
 * The harness throws `StudyScopeError` with a code; any other error keeps its
 * own message, which is already specific (burned-in pixels, missing instances).
 */
function scopeErrorText(error: Error, translate: (key: string) => string): string {
  if (!(error instanceof StudyScopeError)) {
    return error.message;
  }

  if (error.code === 'mixed-patients') {
    return translate('ChatScopeMixed');
  }

  if (error.code === 'ambiguous-study') {
    return translate('ChatScopeAmbiguous');
  }

  return translate('ChatScopeNoStudy');
}
