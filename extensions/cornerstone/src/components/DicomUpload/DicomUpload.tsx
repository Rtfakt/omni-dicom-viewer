import React, { useCallback, useState } from 'react';
import { ReactElement } from 'react';
import Dropzone from 'react-dropzone';
import PropTypes from 'prop-types';
import classNames from 'classnames';
import { useSystem } from '@ohif/core';
import DicomFileUploader from '../../utils/DicomFileUploader';
import { bindDirectoryFileInput } from '../../utils/pickLocalDicomFiles';
import DicomUploadProgress from './DicomUploadProgress';
import { Button } from '@ohif/ui-next';

type DicomUploadProps = {
  dataSource;
  onComplete: () => void;
  onStarted: () => void;
};

function DicomUpload({ dataSource, onComplete, onStarted }: DicomUploadProps): ReactElement {
  const baseClassNames =
    'min-h-[375px] flex flex-col bg-background select-none rounded-lg overflow-hidden';
  const [dicomFileUploaderArr, setDicomFileUploaderArr] = useState([]);
  const { servicesManager } = useSystem();
  const { uiNotificationService } = servicesManager.services;

  const onDrop = useCallback(
    async acceptedFiles => {
      if (!acceptedFiles?.length) {
        return;
      }
      onStarted();
      setDicomFileUploaderArr(acceptedFiles.map(file => new DicomFileUploader(file, dataSource)));
    },
    [dataSource, onStarted]
  );

  const notifyEmptyFolder = () => {
    uiNotificationService.show({
      title: 'Local files',
      message: 'No files were found in the selected folder.',
      type: 'error',
    });
  };

  const handleFilesInputChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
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

  const getDropZoneComponent = (): ReactElement => {
    return (
      <Dropzone
        onDrop={acceptedFiles => {
          onDrop(acceptedFiles);
        }}
        noClick
      >
        {({ getRootProps }) => (
          <div
            {...getRootProps()}
            className="m-5 flex h-full flex-col items-center justify-center rounded-2xl border"
            style={{ borderColor: 'hsl(var(--muted-foreground) / 0.25)' }}
          >
            <div className="flex gap-2">
              <Button
                asChild
                variant="default"
                size="lg"
              >
                <label
                  className="cursor-pointer"
                  onClick={event => event.stopPropagation()}
                >
                  {'Add files'}
                  <input
                    type="file"
                    multiple
                    accept="*/*"
                    className="sr-only"
                    tabIndex={-1}
                    onChange={handleFilesInputChange}
                  />
                </label>
              </Button>
              <Button
                asChild
                variant="secondary"
                size="lg"
              >
                <label
                  className="cursor-pointer"
                  onClick={event => event.stopPropagation()}
                >
                  {'Add folder'}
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
            <div className="text-foreground pt-6 text-base">or drag images or folders here</div>
            <div className="text-muted-foreground pt-1 text-base">(DICOM files supported)</div>
          </div>
        )}
      </Dropzone>
    );
  };

  return (
    <>
      {dicomFileUploaderArr.length ? (
        <div className={classNames('h-[calc(100vh-300px)]', baseClassNames)}>
          <DicomUploadProgress
            dicomFileUploaderArr={Array.from(dicomFileUploaderArr)}
            onComplete={onComplete}
          />
        </div>
      ) : (
        <div className={classNames('h-[480px]', baseClassNames)}>{getDropZoneComponent()}</div>
      )}
    </>
  );
}

DicomUpload.propTypes = {
  dataSource: PropTypes.object.isRequired,
  onComplete: PropTypes.func.isRequired,
  onStarted: PropTypes.func.isRequired,
};

export default DicomUpload;
