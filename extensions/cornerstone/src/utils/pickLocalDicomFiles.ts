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
