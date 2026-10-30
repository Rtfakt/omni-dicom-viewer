import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Button, Icons, useModal } from '@ohif/ui-next';
import { ServicesManager } from '@ohif/core';
import { useAppConfig } from '@state';

export function useWorkListToolbarActions(
  servicesManager: ServicesManager,
  dataSource: any,
  onRefresh: () => void
): React.ReactNode {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [appConfig] = useAppConfig();
  const { show, hide } = useModal();
  const { customizationService } = servicesManager.services;

  const DicomUploadComponent = customizationService.getCustomization('dicomUploadComponent') as any;
  const dataSourceConfigurationComponent = customizationService.getCustomization(
    'ohif.dataSourceConfigurationComponent'
  ) as any;

  const uploadEnabled = DicomUploadComponent && dataSource.getConfig()?.dicomUploadEnabled;
  const dataSourceConfigElement = dataSourceConfigurationComponent?.();
  const hasDicomLocal = appConfig?.dataSources?.some(ds => ds.sourceName === 'dicomlocal');

  if (!uploadEnabled && !dataSourceConfigElement && !hasDicomLocal) {
    return undefined;
  }

  const uploadProps = uploadEnabled
    ? {
        title: t('StudyList:Upload files'),
        containerClassName: DicomUploadComponent?.containerClassName,
        closeButton: true,
        shouldCloseOnEsc: false,
        shouldCloseOnOverlayClick: false,
        content: () => (
          <DicomUploadComponent
            dataSource={dataSource}
            onComplete={() => {
              hide();
              onRefresh();
            }}
            onStarted={() => {
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              show({ ...uploadProps, closeButton: false } as any);
            }}
          />
        ),
      }
    : undefined;

  const openLocalLabel = t('StudyList:Open local files');

  return (
    <div className="flex items-center gap-1">
      {hasDicomLocal && (
        <Button
          variant="ghost"
          size="icon"
          className="text-primary"
          data-cy="open-local-files"
          aria-label={openLocalLabel}
          title={openLocalLabel}
          onClick={() => navigate('/local')}
        >
          <Icons.FolderOpen className="h-4 w-4" />
        </Button>
      )}
      {uploadProps && (
        <Button
          variant="ghost"
          size="sm"
          className="gap-1"
          onClick={() => show(uploadProps as any)}
        >
          <Icons.Upload className="h-4 w-4" />
          {t('Upload')}
        </Button>
      )}
      {dataSourceConfigElement}
    </div>
  );
}
