import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ToggleGroup, ToggleGroupItem } from '@ohif/ui-next';

import { type TextProtocol } from '../../../protocols/textProtocol';
import {
  DESCRIPTION_SHEET_COLLAPSED_HEIGHT,
  DESCRIPTION_SHEET_OPEN_HEIGHT,
  useDescriptionSheetStore,
} from '../../../stores';

const PRESET_IDS = {
  NORMAL: 'normal',
} as const;

/**
 * Normal chest protocol. The sheet renders `region` as the study area,
 * `paragraphs` as the description, and `conclusion` after a blank line.
 * Wording stays Russian regardless of the UI language.
 */
export const LUNGS_NORMAL_PROTOCOL: TextProtocol = {
  region: 'Rо ОГК (обзорная прямая):',
  paragraphs: [
    'В легких видимых очагово-инфильтративных теней не выявлено; легочный рисунок не изменен; корни структурны; синусы свободны; Соr и диафрагма без особенностей.',
  ],
  conclusion: 'ЗАКЛЮЧЕНИЕ:  Видимой патологии легких и плевральных полостей не выявлено.',
};

export default function LungsConstructor() {
  const { t } = useTranslation('AI');
  const setText = useDescriptionSheetStore(state => state.setText);
  const setProtocol = useDescriptionSheetStore(state => state.setProtocol);
  const setHeight = useDescriptionSheetStore(state => state.setHeight);
  const [preset, setPreset] = useState<string>(PRESET_IDS.NORMAL);

  useEffect(() => {
    setProtocol(LUNGS_NORMAL_PROTOCOL);

    if (useDescriptionSheetStore.getState().height <= DESCRIPTION_SHEET_COLLAPSED_HEIGHT) {
      setHeight(DESCRIPTION_SHEET_OPEN_HEIGHT);
    }

    return () => {
      setText(t('DescriptionText'));
      setHeight(DESCRIPTION_SHEET_COLLAPSED_HEIGHT);
    };
  }, [setProtocol, setText, setHeight, t]);

  return (
    <div className="flex flex-1 flex-col gap-3 p-4">
      <h3 className="text-foreground text-base font-medium">{t('RegionLungs')}</h3>
      <ToggleGroup
        type="single"
        value={preset}
        onValueChange={value => {
          if (value) {
            setPreset(value);
          }
        }}
        variant="outline"
        className="w-full"
      >
        <ToggleGroupItem
          value={PRESET_IDS.NORMAL}
          className="flex-1 px-3 text-sm"
        >
          {t('PresetNormal')}
        </ToggleGroupItem>
      </ToggleGroup>
    </div>
  );
}
