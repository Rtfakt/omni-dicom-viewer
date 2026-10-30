import React from 'react';
import { useTranslation } from 'react-i18next';

function EmptyViewport() {
  const { t } = useTranslation('StudyList');

  return (
    <div className="text-muted-foreground flex h-full w-full items-center justify-center px-6 text-center text-base">
      {t('Drag and drop your DICOM files and folders here to load them locally.')}
    </div>
  );
}

export default EmptyViewport;
