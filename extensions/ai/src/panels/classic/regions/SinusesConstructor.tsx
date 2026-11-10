import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Switch, ToggleGroup, ToggleGroupItem } from '@ohif/ui-next';

import {
  buildSinusesProtocol,
  DEFAULT_SINUS_DARKENING,
  isNormalSinuses,
  SINUS_DARKENING_TYPES,
  type SinusDarkeningType,
} from '../../../protocols/sinusesProtocol';
import {
  DESCRIPTION_SHEET_COLLAPSED_HEIGHT,
  DESCRIPTION_SHEET_OPEN_HEIGHT,
  useDescriptionSheetStore,
} from '../../../stores';
import {
  BODY_SIDE_LABEL_KEYS,
  BODY_SIDE_MARKERS,
  BODY_SIDES,
  toBodySides,
  type BodySide,
} from '../bodySide';
import RegionHeading from './RegionHeading';

/** Label of the darkening pattern, one per pattern the report can word. */
const DARKENING_LABEL_KEYS: Record<SinusDarkeningType, string> = {
  mural: 'SinusesDarkeningMural',
  subtotal: 'SinusesDarkeningSubtotal',
  total: 'SinusesDarkeningTotal',
  cystic: 'SinusesDarkeningCystic',
  horizontal: 'SinusesDarkeningHorizontal',
};

/**
 * Paranasal sinuses (ППН) constructor. Opens on the normal report; every
 * structure is then marked independently, and the report is rebuilt from
 * exactly the findings that are on.
 *
 * The region itself is midline, which is why the panel's own side buttons are
 * not shown for it: only the maxillary sinuses are read per side, so the side
 * lives here, next to the finding it belongs to. The frontal sinuses and the
 * nasal septum carry no side at all — they are reported as a pair and as one
 * midline structure respectively.
 */
export default function SinusesConstructor() {
  const { t } = useTranslation('AI');
  const setText = useDescriptionSheetStore(state => state.setText);
  const setProtocol = useDescriptionSheetStore(state => state.setProtocol);
  const setHeight = useDescriptionSheetStore(state => state.setHeight);

  const [maxillarySides, setMaxillarySides] = useState<BodySide[]>([]);
  const [darkening, setDarkening] = useState<SinusDarkeningType>(DEFAULT_SINUS_DARKENING);
  const [frontalDarkening, setFrontalDarkening] = useState(false);
  const [septalDeviation, setSeptalDeviation] = useState(false);

  const findings = useMemo(
    () => ({ maxillarySides, maxillaryDarkening: darkening, frontalDarkening, septalDeviation }),
    [maxillarySides, darkening, frontalDarkening, septalDeviation]
  );

  const isNormal = isNormalSinuses(findings);

  // The sheet is the report: it follows the findings on every change, and opens
  // out of its collapsed state so the wording is visible without a drag.
  useEffect(() => {
    setProtocol(buildSinusesProtocol(findings));
  }, [findings, setProtocol]);

  useEffect(() => {
    if (useDescriptionSheetStore.getState().height <= DESCRIPTION_SHEET_COLLAPSED_HEIGHT) {
      setHeight(DESCRIPTION_SHEET_OPEN_HEIGHT);
    }

    return () => {
      setText(t('DescriptionText'));
      setHeight(DESCRIPTION_SHEET_COLLAPSED_HEIGHT);
    };
  }, [setText, setHeight, t]);

  const onMaxillarySidesChange = useCallback((values: string[]) => {
    setMaxillarySides(toBodySides(values));
  }, []);

  const onDarkeningChange = useCallback((value: string) => {
    if (SINUS_DARKENING_TYPES.includes(value as SinusDarkeningType)) {
      setDarkening(value as SinusDarkeningType);
    }
  }, []);

  const resetToNormal = useCallback(() => {
    setMaxillarySides([]);
    setDarkening(DEFAULT_SINUS_DARKENING);
    setFrontalDarkening(false);
    setSeptalDeviation(false);
  }, []);

  return (
    <div className="flex flex-1 flex-col gap-3 p-4">
      <div className="flex items-center justify-between gap-2">
        <RegionHeading labelKey="RegionSinuses" />
        <Button
          variant="ghost"
          size="sm"
          className="shrink-0 px-2 text-xs"
          disabled={isNormal}
          onClick={resetToNormal}
        >
          {t('PresetNormal')}
        </Button>
      </div>

      <section className="flex flex-col gap-1">
        <p className="text-foreground text-sm">{t('SinusesMaxillary')}</p>
        <p className="text-muted-foreground text-xs">{t('SinusesMaxillaryHint')}</p>
        <ToggleGroup
          type="multiple"
          value={maxillarySides}
          onValueChange={onMaxillarySidesChange}
          variant="outline"
          className="w-full"
        >
          {BODY_SIDES.map(side => (
            <ToggleGroupItem
              key={side}
              value={side}
              aria-label={t(BODY_SIDE_LABEL_KEYS[side])}
              className="h-7 flex-1 gap-1 px-3 text-sm"
            >
              <span className="font-semibold">{BODY_SIDE_MARKERS[side]}</span>
              <span>{t(BODY_SIDE_LABEL_KEYS[side])}</span>
            </ToggleGroupItem>
          ))}
        </ToggleGroup>

        {maxillarySides.length ? (
          <div className="mt-1 flex flex-col gap-1">
            <p className="text-muted-foreground text-xs">{t('SinusesDarkeningType')}</p>
            <ToggleGroup
              type="single"
              value={darkening}
              onValueChange={onDarkeningChange}
              variant="outline"
              className="grid w-full grid-cols-2 gap-1 bg-transparent p-0"
            >
              {SINUS_DARKENING_TYPES.map(type => (
                <ToggleGroupItem
                  key={type}
                  value={type}
                  // The horizontal level is a different finding from the four
                  // shadows, so it gets the full width of its own row.
                  className={
                    type === 'horizontal'
                      ? 'col-span-2 h-7 w-full justify-start px-2 text-xs'
                      : 'h-7 w-full justify-start px-2 text-xs'
                  }
                >
                  {t(DARKENING_LABEL_KEYS[type])}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </div>
        ) : null}
      </section>

      <section className="flex flex-col gap-2">
        <label className="flex items-center justify-between gap-2">
          <span className="text-foreground text-sm">{t('SinusesFrontalDarkening')}</span>
          <Switch
            checked={frontalDarkening}
            onCheckedChange={setFrontalDarkening}
            aria-label={t('SinusesFrontalDarkening')}
          />
        </label>
        <label className="flex items-center justify-between gap-2">
          <span className="text-foreground text-sm">{t('SinusesSeptumDeviated')}</span>
          <Switch
            checked={septalDeviation}
            onCheckedChange={setSeptalDeviation}
            aria-label={t('SinusesSeptumDeviated')}
          />
        </label>
        <p className="text-muted-foreground text-xs">{t('SinusesNoSideHint')}</p>
      </section>
    </div>
  );
}
