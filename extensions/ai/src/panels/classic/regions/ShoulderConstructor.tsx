import React from 'react';
import { useTranslation } from 'react-i18next';

import { useDescriptionSheetStore } from '../../../stores';
import type { RegionConstructorProps } from '../regionRegistry';
import RegionHeading from './RegionHeading';

export default function ShoulderConstructor({ sides }: RegionConstructorProps) {
  const { t } = useTranslation('AI');
  const peek = useDescriptionSheetStore(state => state.peek);

  return (
    <div className="flex flex-1 flex-col gap-2 p-4" onClick={peek}>
      <RegionHeading labelKey="RegionShoulder" sides={sides} />
      <p className="text-muted-foreground text-sm">{t('RegionConstructorPlaceholder')}</p>
    </div>
  );
}
