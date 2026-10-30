import { persistSessionStorageValue } from '@ohif/ui-next';

const SKIP_NAMES = new Set(['.DS_Store', 'Thumbs.db']);

const STUDY_LIST_TABLE_STATE_KEY = 'studyList.tableState';

type FileSystemFileHandleLike = {
  kind?: string;
  name?: string;
  getFile: () => Promise<File>;
};

type FileSystemDirectoryHandleLike = {
  kind?: string;
  name?: string;
  values?: () => AsyncIterable<FileSystemHandleLike>;
  entries?: () => AsyncIterable<[string, FileSystemHandleLike]>;
};

type FileSystemHandleLike = FileSystemFileHandleLike | FileSystemDirectoryHandleLike;

function isFileHandle(entry: FileSystemHandleLike): entry is FileSystemFileHandleLike {
  return (
    typeof (entry as FileSystemFileHandleLike).getFile === 'function' && entry.kind !== 'directory'
  );
}

function isDirectoryHandle(entry: FileSystemHandleLike): entry is FileSystemDirectoryHandleLike {
  if (entry.kind === 'file') {
    return false;
  }
  if (entry.kind === 'directory') {
    return true;
  }
  const dir = entry as FileSystemDirectoryHandleLike;
  return typeof dir.values === 'function' || typeof dir.entries === 'function';
}

type MaybeAsyncIterable<T> = AsyncIterable<T> | Iterable<T> | AsyncIterator<T> | Iterator<T>;

async function consumeAsyncIterable<T>(iterable: MaybeAsyncIterable<T>): Promise<T[]> {
  const items: T[] = [];
  const obj = iterable as {
    [Symbol.asyncIterator]?: () => AsyncIterator<T>;
    [Symbol.iterator]?: () => Iterator<T>;
    next?: () => Promise<IteratorResult<T>> | IteratorResult<T>;
  };

  let iterator: AsyncIterator<T> | Iterator<T> | undefined;
  // Prefer an existing `.next()` reader. Calling @@asyncIterator() on a
  // FileSystemDirectoryIterator can open a second directory reader and hang
  // (Chromium File System Access + iterator polyfills).
  if (typeof obj.next === 'function') {
    iterator = obj as AsyncIterator<T>;
  } else if (typeof obj[Symbol.asyncIterator] === 'function') {
    iterator = obj[Symbol.asyncIterator]();
  } else if (typeof obj[Symbol.iterator] === 'function') {
    iterator = obj[Symbol.iterator]();
  }
  if (!iterator) {
    throw new Error('Cannot list directory entries');
  }

  while (true) {
    const step = await iterator.next();
    if (step.done) {
      break;
    }
    items.push(step.value);
  }
  return items;
}

async function listDirectoryEntries(
  dir: FileSystemDirectoryHandleLike
): Promise<FileSystemHandleLike[]> {
  const unwrap = (item: FileSystemHandleLike | [string, FileSystemHandleLike]) =>
    Array.isArray(item) ? item[1] : item;

  if (typeof dir.values === 'function') {
    return (await consumeAsyncIterable(dir.values())).map(unwrap);
  }
  if (typeof dir.entries === 'function') {
    const pairs = await consumeAsyncIterable(dir.entries());
    return pairs.map(unwrap);
  }
  const self = dir as unknown as MaybeAsyncIterable<
    FileSystemHandleLike | [string, FileSystemHandleLike]
  >;
  return (await consumeAsyncIterable(self)).map(unwrap);
}

/**
 * Recursively collect every file in a directory handle, including those
 * without a `.dcm` extension.
 */
export async function collectFilesFromDirectoryHandle(
  dirHandle: FileSystemDirectoryHandleLike
): Promise<File[]> {
  const files: File[] = [];

  async function walk(dir: FileSystemDirectoryHandleLike) {
    const children = await listDirectoryEntries(dir);
    for (const entry of children) {
      if (isDirectoryHandle(entry) && !isFileHandle(entry)) {
        await walk(entry);
        continue;
      }
      if (!isFileHandle(entry)) {
        continue;
      }
      const name = entry.name;
      if (name && SKIP_NAMES.has(name)) {
        continue;
      }
      try {
        files.push(await entry.getFile());
      } catch (_error) {
        // Skip unreadable entries (permissions, aliases, etc.)
      }
    }
  }

  await walk(dirHandle);
  return files;
}

type DirectoryInput = HTMLInputElement & {
  webkitdirectory?: boolean;
  mozdirectory?: boolean;
};

/**
 * React does not reliably persist the non-standard `webkitdirectory` property.
 * Without it the OS folder picker never opens (or `change` never fires).
 */
export function bindDirectoryFileInput(input: HTMLInputElement | null) {
  if (!input) {
    return;
  }
  const el = input as DirectoryInput;
  el.webkitdirectory = true;
  el.mozdirectory = true;
  el.setAttribute('webkitdirectory', 'true');
  el.setAttribute('mozdirectory', 'true');
  el.setAttribute('directory', 'true');
}

/**
 * Worklist table filters persist in sessionStorage. Loading local DICOM after
 * a filtered PACS search would otherwise hide the new studies (different
 * dates / patient names).
 *
 * Writes through {@link persistSessionStorageValue} so a visibilitychange
 * restore (native file picker) cannot put the old filters back.
 */
export function clearWorkListFiltersForLocalLoad() {
  try {
    const raw = window.sessionStorage.getItem(STUDY_LIST_TABLE_STATE_KEY);
    const prev = raw ? JSON.parse(raw) : {};
    persistSessionStorageValue(STUDY_LIST_TABLE_STATE_KEY, {
      ...prev,
      filters: [],
      dataSources: 'dicomlocal',
    });
  } catch (_error) {
    // ignore quota / private-mode failures
  }
}
