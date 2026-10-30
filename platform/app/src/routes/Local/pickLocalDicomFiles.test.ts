import {
  collectFilesFromDirectoryHandle,
  clearWorkListFiltersForLocalLoad,
} from './pickLocalDicomFiles';

jest.mock('@ohif/ui-next', () => ({
  persistSessionStorageValue: (key: string, value: unknown) => {
    globalThis.sessionStorage.setItem(key, JSON.stringify(value));
  },
}));

function fileHandle(
  name: string,
  content = 'dicom',
  kind: 'file' | undefined = 'file'
): {
  kind?: 'file';
  name: string;
  getFile: () => Promise<File>;
} {
  const handle: {
    kind?: 'file';
    name: string;
    getFile: () => Promise<File>;
  } = {
    name,
    getFile: async () => new File([content], name),
  };
  if (kind) {
    handle.kind = kind;
  }
  return handle;
}

function dirHandle(
  entries: Array<ReturnType<typeof fileHandle> | ReturnType<typeof dirHandle>>,
  options: { kind?: 'directory'; useEntries?: boolean } = {}
) {
  const { kind = 'directory', useEntries = false } = options;
  const handle: {
    kind?: 'directory';
    values?: () => {
      [Symbol.asyncIterator](): unknown;
      next: () => Promise<{ done: boolean; value?: unknown }>;
    };
    entries?: () => {
      [Symbol.asyncIterator](): unknown;
      next: () => Promise<{ done: boolean; value?: unknown }>;
    };
  } = {};
  if (kind) {
    handle.kind = kind;
  }

  const iteratorOf = (values: unknown[]) => {
    let index = 0;
    return {
      [Symbol.asyncIterator]() {
        return this;
      },
      next: async () => {
        if (index >= values.length) {
          return { done: true as const, value: undefined };
        }
        const value = values[index];
        index += 1;
        return { done: false as const, value };
      },
    };
  };

  if (useEntries) {
    handle.entries = () => iteratorOf(entries.map(entry => [entry.name ?? '', entry]));
  } else {
    handle.values = () => iteratorOf(entries);
  }
  return handle;
}

describe('collectFilesFromDirectoryHandle', () => {
  it('includes nested and extensionless DICOM files', async () => {
    const files = await collectFilesFromDirectoryHandle(
      dirHandle([
        fileHandle('IM_0001'),
        dirHandle([fileHandle('00000001'), fileHandle('image.dcm')]),
        fileHandle('.DS_Store', 'junk'),
      ])
    );

    expect(files.map(file => file.name).sort()).toEqual(['00000001', 'IM_0001', 'image.dcm']);
  });

  it('includes nested files when handles have no kind', async () => {
    const files = await collectFilesFromDirectoryHandle(
      dirHandle(
        [
          fileHandle('IM_0001', 'dicom', undefined),
          dirHandle([fileHandle('00000001', 'dicom', undefined)], { kind: undefined }),
        ],
        { kind: undefined }
      )
    );

    expect(files.map(file => file.name).sort()).toEqual(['00000001', 'IM_0001']);
  });

  it('lists children via entries() when values() is missing', async () => {
    const files = await collectFilesFromDirectoryHandle(
      dirHandle([fileHandle('IM_0001'), fileHandle('image.dcm')], { useEntries: true })
    );

    expect(files.map(file => file.name).sort()).toEqual(['IM_0001', 'image.dcm']);
  });

  it('returns an empty list for an empty folder', async () => {
    const files = await collectFilesFromDirectoryHandle(dirHandle([]));
    expect(files).toEqual([]);
  });

  it('collects files when values() is a next()-only iterator', async () => {
    let index = 0;
    const children = [fileHandle('IM_0001')];
    const files = await collectFilesFromDirectoryHandle({
      kind: 'directory',
      values() {
        return {
          next: async () => {
            if (index >= children.length) {
              return { done: true as const, value: undefined };
            }
            const value = children[index];
            index += 1;
            return { done: false as const, value };
          },
        } as AsyncIterable<ReturnType<typeof fileHandle>>;
      },
    });

    expect(files.map(file => file.name)).toEqual(['IM_0001']);
  });

  it('does not start a second directory reader via @@asyncIterator', async () => {
    let iteratorStarts = 0;
    const files = await collectFilesFromDirectoryHandle({
      kind: 'directory',
      values() {
        iteratorStarts += 1;
        let index = 0;
        const children = [fileHandle('IM_0001')];
        return {
          [Symbol.asyncIterator]() {
            iteratorStarts += 1;
            return {
              next: async () => ({ done: true as const, value: undefined }),
            };
          },
          next: async () => {
            if (index >= children.length) {
              return { done: true as const, value: undefined };
            }
            const value = children[index];
            index += 1;
            return { done: false as const, value };
          },
        };
      },
    });

    expect(files.map(file => file.name)).toEqual(['IM_0001']);
    expect(iteratorStarts).toBe(1);
  });
});

describe('clearWorkListFiltersForLocalLoad', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
  });

  it('clears leftover worklist filters and pins dicomlocal', () => {
    window.sessionStorage.setItem(
      'studyList.tableState',
      JSON.stringify({
        filters: [{ id: 'patient', value: 'Alice' }],
        dataSources: 'ohif',
      })
    );

    clearWorkListFiltersForLocalLoad();

    expect(JSON.parse(window.sessionStorage.getItem('studyList.tableState') || '{}')).toEqual({
      filters: [],
      dataSources: 'dicomlocal',
    });
  });
});
