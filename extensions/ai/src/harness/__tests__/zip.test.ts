/**
 * @jest-environment node
 *
 * `TextEncoder`/`TextDecoder` are absent from the jsdom environment the rest of
 * the suite uses; the zip writer targets Node and the browser, so it is tested
 * where both encoders exist.
 */
import { createZip } from '../bundle/zip';

/** Reads back a stored-only zip without a dependency, to prove the format. */
function unzip(bytes: Uint8Array): Record<string, Uint8Array> {
  const view = new DataView(bytes.buffer);
  const out: Record<string, Uint8Array> = {};
  let offset = 0;

  while (view.getUint32(offset, true) === 0x04034b50) {
    const size = view.getUint32(offset + 18, true);
    const nameLength = view.getUint16(offset + 26, true);
    const extraLength = view.getUint16(offset + 28, true);
    const name = new TextDecoder().decode(bytes.subarray(offset + 30, offset + 30 + nameLength));
    const dataStart = offset + 30 + nameLength + extraLength;

    out[name] = bytes.subarray(dataStart, dataStart + size);
    offset = dataStart + size;
  }

  return out;
}

describe('createZip', () => {
  it('writes entries that read back byte for byte', () => {
    const payload = Uint8Array.from([1, 2, 3, 4, 5]);
    const zip = createZip([{ name: 'bundle.json', data: payload }]);
    const files = unzip(zip);

    expect(Object.keys(files)).toEqual(['bundle.json']);
    expect(Array.from(files['bundle.json'])).toEqual([1, 2, 3, 4, 5]);
  });

  it('keeps several entries and unicode names', () => {
    const zip = createZip([
      { name: 'bundle.json', data: new TextEncoder().encode('{"a":1}') },
      { name: 'ru/имя.txt', data: new TextEncoder().encode('привет') },
    ]);
    const files = unzip(zip);

    expect(Object.keys(files)).toEqual(['bundle.json', 'ru/имя.txt']);
    expect(new TextDecoder().decode(files['ru/имя.txt'])).toBe('привет');
  });

  it('is deterministic: the same entries give the same bytes', () => {
    const entries = [{ name: 'a.txt', data: new TextEncoder().encode('a') }];

    expect(Array.from(createZip(entries))).toEqual(Array.from(createZip(entries)));
  });

  it('handles an empty archive', () => {
    const zip = createZip([]);
    const view = new DataView(zip.buffer);

    expect(view.getUint32(zip.length - 22, true)).toBe(0x06054b50);
    expect(view.getUint16(zip.length - 22 + 10, true)).toBe(0);
  });
});
