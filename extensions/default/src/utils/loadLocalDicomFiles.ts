import dicomImageLoader from '@cornerstonejs/dicom-image-loader';
import dcmjs from 'dcmjs';
import { DicomMetadataStore } from '@ohif/core';

import { inferModalityRoute } from './inferModalityRoute';

const SKIP_NAMES = new Set(['.DS_Store', 'Thumbs.db']);

type DirectoryInput = HTMLInputElement & {
  webkitdirectory?: boolean;
  mozdirectory?: boolean;
};

async function processFile(file: File): Promise<void> {
  try {
    const imageId = dicomImageLoader.wadouri.fileManager.add(file);
    const image = await dicomImageLoader.wadouri.loadFileRequest(imageId);
    const dicomData = dcmjs.data.DicomMessage.readFile(image);
    const dataset = dcmjs.data.DicomMetaDictionary.naturalizeDataset(dicomData.dict);

    dataset.url = imageId;
    dataset._meta = dcmjs.data.DicomMetaDictionary.namifyDataset(dicomData.meta);
    dataset.AvailableTransferSyntaxUID =
      dataset.AvailableTransferSyntaxUID || dataset._meta.TransferSyntaxUID?.Value?.[0];

    DicomMetadataStore.addInstance(dataset);
  } catch (error) {
    console.log(
      (error as Error).name,
      ':Error when trying to load and process local files:',
      (error as Error).message
    );
  }
}

export async function filesToStudies(files: File[]): Promise<string[]> {
  await Promise.all(
    files
      .filter(file => file && file.size > 0 && !SKIP_NAMES.has(file.name))
      .map(file => processFile(file))
  );

  return DicomMetadataStore.getStudyInstanceUIDs().filter(Boolean);
}

function pickFiles({ directory = false }: { directory?: boolean }): Promise<File[]> {
  return new Promise(resolve => {
    const input = document.createElement('input') as DirectoryInput;
    input.type = 'file';
    input.multiple = true;
    input.accept = '*/*';
    if (directory) {
      input.webkitdirectory = true;
      input.mozdirectory = true;
      input.setAttribute('webkitdirectory', 'true');
      input.setAttribute('mozdirectory', 'true');
      input.setAttribute('directory', 'true');
    }
    input.style.display = 'none';
    input.addEventListener('change', () => {
      const files = Array.from(input.files || []);
      input.remove();
      resolve(files);
    });
    input.addEventListener('cancel', () => {
      input.remove();
      resolve([]);
    });
    document.body.appendChild(input);
    input.click();
  });
}

async function collectDroppedFiles(dataTransfer: DataTransfer): Promise<File[]> {
  const items = Array.from(dataTransfer.items || []);
  if (!items.length) {
    return Array.from(dataTransfer.files || []);
  }

  const files: File[] = [];

  async function walkEntry(entry: FileSystemEntry | null | undefined): Promise<void> {
    if (!entry) {
      return;
    }
    if (entry.isFile) {
      const file = await new Promise<File | null>(resolve => {
        (entry as FileSystemFileEntry).file(resolve, () => resolve(null));
      });
      if (file && !SKIP_NAMES.has(file.name)) {
        files.push(file);
      }
      return;
    }
    if (entry.isDirectory) {
      const reader = (entry as FileSystemDirectoryEntry).createReader();
      const children = await new Promise<FileSystemEntry[]>(resolve => {
        const collected: FileSystemEntry[] = [];
        const read = () => {
          reader.readEntries(batch => {
            if (!batch.length) {
              resolve(collected);
              return;
            }
            collected.push(...batch);
            read();
          }, () => resolve(collected));
        };
        read();
      });
      for (const child of children) {
        await walkEntry(child);
      }
    }
  }

  const hasEntries = items.some(item => typeof item.webkitGetAsEntry === 'function');
  if (!hasEntries) {
    return Array.from(dataTransfer.files || []);
  }

  for (const item of items) {
    await walkEntry(item.webkitGetAsEntry?.() ?? null);
  }

  return files;
}

export async function pickLocalDicomFiles(directory = false): Promise<File[]> {
  return pickFiles({ directory });
}

export async function filesFromDataTransfer(dataTransfer: DataTransfer): Promise<File[]> {
  return collectDroppedFiles(dataTransfer);
}

export function buildLocalViewerPath(studyInstanceUIDs: string[]): string {
  const route = inferModalityRoute(studyInstanceUIDs);
  const query = new URLSearchParams();
  studyInstanceUIDs.filter(Boolean).forEach(id => query.append('StudyInstanceUIDs', id));
  return `/${route}/dicomlocal?${query.toString()}`;
}
