import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Button, Icons } from '@ohif/ui-next';
import { useAppConfig } from '@state';

/**
 * Opens the local DICOM dropzone (`/local`). Shipped as an `ohif.headerRightSide`
 * item so a site can reorder or drop it without touching the header.
 * Renders nothing when the `dicomlocal` data source is not configured.
 */
function HeaderOpenLocal() {
  const navigate = useNavigate();
  const { t } = useTranslation('Header');
  const [appConfig] = useAppConfig();
  const hasDicomLocal = appConfig?.dataSources?.some(ds => ds.sourceName === 'dicomlocal');

  if (!hasDicomLocal) {
    return null;
  }

  const label = t('Open local files');

  return (
    <Button
      variant="ghost"
      size="icon"
      className="text-primary hover:bg-muted"
      data-cy="open-local-files"
      aria-label={label}
      title={label}
      onClick={() => navigate('/local')}
    >
      <Icons.FolderOpen className="h-6 w-6" />
    </Button>
  );
}

export default HeaderOpenLocal;
