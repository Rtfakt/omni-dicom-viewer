import React from 'react';
import { useTranslation } from 'react-i18next';

import { useDescriptionSheetStore } from '../../../stores';

export default function ThoracicSpineConstructor() {
  const { t } = useTranslation('AI');
  const peek = useDescriptionSheetStore(state => state.peek);

  return (
    <div className="flex flex-1 flex-col gap-2 p-4" onClick={peek}>
      <h3 className="text-foreground text-base font-medium">{t('RegionThoracicSpine')}</h3>
      <p className="text-muted-foreground text-sm">{t('RegionConstructorPlaceholder')}</p>
    </div>
  );
}
