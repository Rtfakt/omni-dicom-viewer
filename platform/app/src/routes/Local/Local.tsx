import React, { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { DicomMetadataStore, MODULE_TYPES, useSystem } from '@ohif/core';

import Dropzone from 'react-dropzone';
import filesToStudies from './filesToStudies';
import { inferModalityRoute } from '../../../../../extensions/default/src/utils/inferModalityRoute';
import { bindDirectoryFileInput, clearWorkListFiltersForLocalLoad } from './pickLocalDicomFiles';

import { extensionManager } from '../../App';

import { Button, Icons } from '@ohif/ui-next';

type LocalProps = {
  modePath: string;
};

function Local({ modePath }: LocalProps) {
  const { t } = useTranslation('StudyList');
  const { servicesManager } = useSystem();
  const { customizationService, uiNotificationService } = servicesManager.services;
  const navigate = useNavigate();
  const [dropInitiated, setDropInitiated] = React.useState(false);

  const LoadingIndicatorProgress = customizationService.getCustomization(
    'ui.loadingIndicatorProgress'
  );

  // Initializing the dicom local dataSource
  const dataSourceModules = extensionManager.modules[MODULE_TYPES.DATA_SOURCE];
  const localDataSources = dataSourceModules.reduce((acc, curr) => {
    const mods = [];
    curr.module.forEach(mod => {
      if (mod.type === 'localApi') {
        mods.push(mod);
      }
    });
    return acc.concat(mods);
  }, []);

  const firstLocalDataSource = localDataSources[0];
  const dataSource = firstLocalDataSource.createDataSource({});

  const microscopyExtensionLoaded = extensionManager.registeredExtensionIds.includes(
    '@ohif/extension-dicom-microscopy'
  );

  const onDrop = async (acceptedFiles: File[]) => {
    if (!acceptedFiles?.length) {
      return;
    }

    setDropInitiated(true);

    const studies = await filesToStudies(acceptedFiles, dataSource);

    if (!studies.length) {
      setDropInitiated(false);
      uiNotificationService.show({
        title: t('Local files'),
        message: t('No DICOM files were found in the selection.'),
        type: 'error',
      });
      return;
    }

    const query = new URLSearchParams();
    const inferredRoute = inferModalityRoute(studies);
    let nextModePath = inferredRoute === 'viewer' ? modePath : `${inferredRoute}/dicomlocal`;

    if (microscopyExtensionLoaded) {
      // TODO: for microscopy, we are forcing microscopy mode, which is not ideal.
      //     we should make the local drag and drop navigate to the worklist and
      //     there user can select microscopy mode
      const smStudies = studies.filter(id => {
        const study = DicomMetadataStore.getStudy(id);
        return (
          study.series.findIndex(s => s.Modality === 'SM' || s.instances[0].Modality === 'SM') >= 0
        );
      });

      if (smStudies.length > 0) {
        smStudies.forEach(id => query.append('StudyInstanceUIDs', id));

        nextModePath = 'microscopy';
      }
    }

    // Todo: navigate to work list and let user select a mode
    studies.forEach(id => query.append('StudyInstanceUIDs', id));
    query.append('datasources', 'dicomlocal');

    clearWorkListFiltersForLocalLoad();
    navigate(`/${nextModePath}?${decodeURIComponent(query.toString())}`);
  };

  const handleInputChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    if (!files.length) {
      return;
    }
    onDrop(files);
  };

  const handleFolderInputChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    if (!files.length) {
      notifyEmptyFolder();
      return;
    }
    onDrop(files);
  };

  const notifyEmptyFolder = () => {
    uiNotificationService.show({
      title: t('Local files'),
      message: t('No files were found in the selected folder.'),
      type: 'error',
    });
  };

  // Set body style
  useEffect(() => {
    document.body.classList.add('bg-background');
    return () => {
      document.body.classList.remove('bg-background');
    };
  }, []);

  return (
    <Dropzone
      onDrop={onDrop}
      noClick
    >
      {({ getRootProps }) => (
        <div
          {...getRootProps()}
          style={{ width: '100%', height: '100%' }}
        >
          <div className="flex h-screen w-screen items-center justify-center">
            <div className="bg-muted border-primary/60 mx-auto space-y-2 rounded-xl border border-dashed py-12 px-12 drop-shadow-md">
              <div className="flex items-center justify-center">
                <Icons.OmniLogoColorDarkBackground className="h-18" />
              </div>
              <div className="space-y-2 py-6 text-center">
                {dropInitiated ? (
                  <div className="flex flex-col items-center justify-center pt-12">
                    <LoadingIndicatorProgress className={'h-full w-full bg-background'} />
                  </div>
                ) : (
                  <div className="space-y-2">
                    <p className="text-primary pt-0 text-xl">
                      {t('Drag and drop your DICOM files and folders here to load them locally.')}
                    </p>
                    <p className="text-muted-foreground text-base">
                      {t(
                        'Note: Your data remains locally within your browser and is never uploaded to any server.'
                      )}
                    </p>
                  </div>
                )}
              </div>
              <div className="flex justify-center gap-2 pt-4">
                {/* Folder picker uses a label+input (webkitdirectory), not
                    showDirectoryPicker — FSA iteration can hang after the
                    dialog closes, and display:none inputs drop the change event. */}
                <Button
                  asChild
                  variant="default"
                  className="w-28"
                >
                  <label
                    className="cursor-pointer"
                    onClick={event => event.stopPropagation()}
                  >
                    {t('Load files')}
                    <input
                      type="file"
                      multiple
                      accept="*/*"
                      className="sr-only"
                      tabIndex={-1}
                      onChange={handleInputChange}
                    />
                  </label>
                </Button>
                <Button
                  asChild
                  variant="default"
                  className="w-28"
                >
                  <label
                    className="cursor-pointer"
                    onClick={event => event.stopPropagation()}
                  >
                    {t('Load folders')}
                    <input
                      ref={bindDirectoryFileInput}
                      type="file"
                      multiple
                      className="sr-only"
                      tabIndex={-1}
                      onChange={handleFolderInputChange}
                    />
                  </label>
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </Dropzone>
  );
}

export default Local;
