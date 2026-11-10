/**
 * @jest-environment node
 *
 * The WASM codec loads its `.wasm` file through the Node file system; the
 * default jsdom environment has no usable `fetch` for a `file://` URL and the
 * decoder reports a configuration error instead of decoding.
 */
import { createRequire } from 'node:module';
import path from 'node:path';

import {
  decodePixelData,
  decodeRle,
  isCompressedSyntax,
  setDecoderLoader,
  TRANSFER_SYNTAX,
  unwrapFragments,
} from '../io/codecs';

// The default loader uses a runtime `import()`, which jest's module registry does
// not intercept. Injecting a `require`-based loader exercises the same code path
// with the same WASM build, and keeps the production loader untouched.
const nodeRequire = createRequire(__filename);

setDecoderLoader(async moduleName => ({
  default: async () => {
    // Resolve by path, not by name: the shared jest config maps bare
    // `@cornerstonejs/*` specifiers to a `dist/esm` layout that the codec
    // packages do not have.
    const modulePath = path.join(__dirname, '../../../../../node_modules', moduleName);
    const module = await nodeRequire(modulePath);
    const factory = module.default ?? module;
    return typeof factory === 'function' ? await factory() : factory;
  },
}));

/**
 * A real 16x16 JPEG baseline frame, embedded so the decoder test does not depend
 * on `sharp`, an image library or a network fetch.
 */
const JPEG_BASE64 =
  '/9j/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT/wAARCAAQABADASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAABwj/xAAZEAABBQAAAAAAAAAAAAAAAAAABgcjMqH/xAAVAQEBAAAAAAAAAAAAAAAAAAADBv/EABkRAAMAAwAAAAAAAAAAAAAAAAAGIgUxMv/aAAwDAQACEQMRAD8AjFPN/WLBNTzf1jwSk839Y8ExPN/WLCoyTJugEhu4o//Z';

function jpegBytes(): Uint8Array {
  return new Uint8Array(Buffer.from(JPEG_BASE64, 'base64'));
}

function item(payload: Uint8Array): Uint8Array {
  const out = new Uint8Array(8 + payload.length);
  const view = new DataView(out.buffer);

  view.setUint16(0, 0xfffe, true);
  view.setUint16(2, 0xe000, true);
  view.setUint32(4, payload.length, true);
  out.set(payload, 8);

  return out;
}

function encapsulated(frames: Uint8Array[], offsetTable: boolean): Uint8Array {
  const parts: Uint8Array[] = [];

  if (offsetTable) {
    const table = new Uint8Array(frames.length * 4);
    const view = new DataView(table.buffer);
    let running = 0;

    frames.forEach((frame, index) => {
      view.setUint32(index * 4, running, true);
      running += 8 + frame.length + (frame.length % 2);
    });

    parts.push(item(table));
  } else {
    parts.push(item(new Uint8Array(0)));
  }

  frames.forEach(frame => parts.push(item(frame)));
  parts.push(new Uint8Array([0xfe, 0xff, 0xdd, 0xe0, 0, 0, 0, 0]));

  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;

  parts.forEach(part => {
    out.set(part, offset);
    offset += part.length;
  });

  return out;
}

describe('isCompressedSyntax', () => {
  it('treats the three uncompressed syntaxes as raw', () => {
    expect(isCompressedSyntax(TRANSFER_SYNTAX.IMPLICIT_LE)).toBe(false);
    expect(isCompressedSyntax(TRANSFER_SYNTAX.EXPLICIT_LE)).toBe(false);
    expect(isCompressedSyntax(TRANSFER_SYNTAX.EXPLICIT_BE)).toBe(false);
  });

  it('treats JPEG family and RLE as compressed', () => {
    expect(isCompressedSyntax(TRANSFER_SYNTAX.JPEG_BASELINE)).toBe(true);
    expect(isCompressedSyntax(TRANSFER_SYNTAX.JPEG2000)).toBe(true);
    expect(isCompressedSyntax(TRANSFER_SYNTAX.RLE)).toBe(true);
    expect(isCompressedSyntax(undefined)).toBe(false);
  });
});

describe('unwrapFragments', () => {
  it('drops the empty basic offset table and returns the fragments', () => {
    const fragments = unwrapFragments(encapsulated([jpegBytes()], false));

    expect(fragments).toHaveLength(1);
    expect(fragments[0].length).toBe(jpegBytes().length);
    expect(Array.from(fragments[0].slice(0, 2))).toEqual([0xff, 0xd8]);
  });

  it('splits frames using a non-empty offset table', () => {
    const fragments = unwrapFragments(encapsulated([jpegBytes(), jpegBytes()], true));

    expect(fragments).toHaveLength(2);
    expect(fragments.every(fragment => fragment.length === jpegBytes().length)).toBe(true);
  });

  it('passes a raw buffer through untouched', () => {
    const raw = new Uint8Array([1, 2, 3, 4]);
    expect(Array.from(unwrapFragments(raw)[0])).toEqual([1, 2, 3, 4]);
  });
});

describe('decodePixelData', () => {
  it('asks the injected loader for a known syntax', async () => {
    // The real WASM decode is covered end-to-end by `harness:export` on the
    // compressed fixture (see tools/xray-harness/fixtures.ts); inside jest the
    // emscripten loader needs a file-system module context it does not get, so
    // here the loader contract itself is checked.
    const warnings: string[] = [];
    let asked: string | undefined;

    setDecoderLoader(async moduleName => {
      asked = moduleName;
      return {
        default: async () => ({
          JPEGDecoder: class {
            getEncodedBuffer(length: number) {
              return new Uint8Array(length);
            }
            decode() {
              // no-op
            }
            getDecodedBuffer() {
              return new Uint8Array(16 * 16);
            }
            getFrameInfo() {
              return { width: 16, height: 16, bitsPerSample: 8, componentCount: 1 };
            }
          },
        }),
      };
    });

    const result = await decodePixelData(
      TRANSFER_SYNTAX.JPEG_BASELINE,
      encapsulated([jpegBytes()], false),
      1,
      warnings
    );

    expect(asked).toBe('@cornerstonejs/codec-libjpeg-turbo-8bit');
    expect(result.frames).toHaveLength(1);
    expect(result.frames[0].rows).toBe(16);
    expect(result.frames[0].columns).toBe(16);
    expect(result.frames[0].data.length).toBe(256);
    expect(warnings).toEqual([]);
  });

  it('reports a loader that fails instead of throwing', async () => {
    const warnings: string[] = [];

    setDecoderLoader(async () => {
      throw new Error('module not found');
    });

    const result = await decodePixelData(
      TRANSFER_SYNTAX.JPEG_BASELINE,
      encapsulated([jpegBytes()], false),
      1,
      warnings
    );

    expect(result.frames).toEqual([]);
    expect(warnings.join(' ')).toMatch(/no JPEG decoder/);
  });

  it('returns nothing for an uncompressed syntax', async () => {
    const result = await decodePixelData(
      TRANSFER_SYNTAX.EXPLICIT_LE,
      new Uint8Array([1, 2, 3]),
      1,
      []
    );

    expect(result.frames).toEqual([]);
  });

  it('reports a missing decoder instead of throwing', async () => {
    const warnings: string[] = [];
    const result = await decodePixelData(
      TRANSFER_SYNTAX.JPEG_LOSSLESS,
      encapsulated([jpegBytes()], false),
      1,
      warnings
    );

    expect(result.frames).toEqual([]);
    expect(warnings.join(' ')).toMatch(/no decoder for transfer syntax/);
  });

  it('survives a corrupt frame', async () => {
    const warnings: string[] = [];
    const result = await decodePixelData(
      TRANSFER_SYNTAX.JPEG_BASELINE,
      encapsulated([new Uint8Array([0xff, 0xd8, 0xff, 0x00])], false),
      1,
      warnings
    );

    expect(result.frames).toEqual([]);
    expect(warnings.length).toBeGreaterThan(0);
  });
});

describe('decodeRle', () => {
  /** Builds one RLE frame: 64-byte header + one segment, 8-bit. */
  function rleFrame(segment: Uint8Array): Uint8Array {
    const frame = new Uint8Array(64 + segment.length);
    const view = new DataView(frame.buffer);

    view.setUint32(0, 64, true);
    view.setUint32(4, 64, true); // first segment starts right after the header

    frame.set(segment, 64);
    return frame;
  }

  it('decodes a literal run', () => {
    const segment = new Uint8Array([2, 10, 20, 30]); // copy 3 bytes
    const warnings: string[] = [];
    const result = decodeRle(encapsulated([rleFrame(segment)], false), 1, warnings);

    expect(result.frames).toHaveLength(1);
    expect(Array.from(result.frames[0].data)).toEqual([10, 20, 30]);
  });

  it('decodes a repeated run', () => {
    const segment = new Uint8Array([255, 7]); // 257-255 = 2 copies of 7
    const result = decodeRle(encapsulated([rleFrame(segment)], false), 1, []);

    expect(Array.from(result.frames[0].data)).toEqual([7, 7]);
  });

  it('decodes a mixed run', () => {
    const segment = new Uint8Array([0, 5, 254, 9]); // literal 5, then 3 copies of 9
    const result = decodeRle(encapsulated([rleFrame(segment)], false), 1, []);

    expect(Array.from(result.frames[0].data)).toEqual([5, 9, 9, 9]);
  });

  it('rejects a truncated frame', () => {
    const warnings: string[] = [];
    const result = decodeRle(new Uint8Array([0xfe, 0xff, 0x00, 0xe0, 0, 0, 0, 0]), 1, warnings);

    expect(result.frames).toEqual([]);
  });
});
