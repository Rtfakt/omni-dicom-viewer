import React from 'react';
import { useTranslation } from 'react-i18next';

import { useDescriptionSheetStore } from '../../../stores';
import RegionHeading from './RegionHeading';

export default function AbdomenConstructor() {
  const { t } = useTranslation('AI');
  const peek = useDescriptionSheetStore(state => state.peek);

  return (
    <div className="flex flex-1 flex-col gap-2 p-4" onClick={peek}>
      <RegionHeading labelKey="RegionAbdomen" />
      <p className="text-muted-foreground text-sm">{t('RegionConstructorPlaceholder')}</p>
    </div>
  );
}
