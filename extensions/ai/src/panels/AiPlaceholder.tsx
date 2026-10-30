import React from 'react';
import { useTranslation } from 'react-i18next';

export default function AiPlaceholder() {
  const { t } = useTranslation('AI');

  return (
    <div className="flex flex-1 flex-col gap-2 p-4">
      <h3 className="text-foreground text-base font-medium">{t('AiButton')}</h3>
      <p className="text-muted-foreground text-sm">{t('AiPlaceholder')}</p>
    </div>
  );
}
