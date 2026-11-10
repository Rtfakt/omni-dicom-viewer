/**
 * Compressed pixel data decoding.
 *
 * A CR/DX/MG file in the wild is usually JPEG-compressed, not raw: `1.2.840.10008.1.2.4.50`
 * (baseline 8-bit) and `1.2.840.10008.1.2.4.90/.91` (JPEG 2000) cover most of what
 * PACS produce. Without decoding, those studies are silently unrenderable and the
 * harness quietly reports "no pixels" — which is the worst failure mode, because a
 * bundle with an empty `images[]` still validates.
 *
 * The decoders come from `@cornerstonejs/codec-*` (the same WASM builds the viewer
 * uses), are loaded lazily, and are optional: if a build has no decoder for a
 * syntax, the caller gets `undefined` and a warning, never an exception.
 */

export interface DecodedFrame {
  rows: number;
  columns: number;
  bitsAllocated: number;
  data: ArrayLike<number>;
  /** Samples per pixel the decoder reported (1 = grayscale). */
  components: number;
}

export interface DecodeResult {
  frames: DecodedFrame[];
  warnings: string[];
}

export const TRANSFER_SYNTAX = {
  IMPLICIT_LE: '1.2.840.10008.1.2',
  EXPLICIT_LE: '1.2.840.10008.1.2.1',
  EXPLICIT_BE: '1.2.840.10008.1.2.2',
  JPEG_BASELINE: '1.2.840.10008.1.2.4.50',
  JPEG_EXTENDED: '1.2.840.10008.1.2.4.51',
  JPEG_LOSSLESS: '1.2.840.10008.1.2.4.57',
  JPEG_LOSSLESS_SV1: '1.2.840.10008.1.2.4.70',
  JPEG_LS_LOSSLESS: '1.2.840.10008.1.2.4.80',
  JPEG_LS_NEAR_LOSSLESS: '1.2.840.10008.1.2.4.81',
  JPEG2000_LOSSLESS: '1.2.840.10008.1.2.4.90',
  JPEG2000: '1.2.840.10008.1.2.4.91',
  RLE: '1.2.840.10008.1.2.5',
} as const;

export const UNCOMPRESSED_SYNTAXES = new Set<string>([
  TRANSFER_SYNTAX.IMPLICIT_LE,
  TRANSFER_SYNTAX.EXPLICIT_LE,
  TRANSFER_SYNTAX.EXPLICIT_BE,
]);

type DecoderClass = new () => {
  getEncodedBuffer(length: number): Uint8Array;
  decode(): void;
  getDecodedBuffer?: () => Uint8Array;
  getFrameInfo?: () => {
    width: number;
    height: number;
    bitsPerSample: number;
    componentCount: number;
  };
};

const decoderCache = new Map<string, DecoderClass | null>();

/**
 * How a WASM decoder module is obtained.
 *
 * The default uses a `Function`-constructed dynamic import because the
 * repository's babel setup cannot transform `import(variable)` (the regenerator
 * plugin throws), and because the CLI needs to load a module by name at runtime.
 * A bundler cannot follow that call, so the browser panel injects a loader that
 * uses literal specifiers instead — see `setDecoderLoader`.
 */
/**
 * Returns the imported module namespace. Typed as `any` on purpose: every cast
 * in this file would be a `TSAsExpression`, which the repository's babel
 * regenerator plugin cannot transform inside async functions.
 */
export type DecoderLoader = (moduleName: string) => Promise<any>;

// No `as` cast here on purpose: the repository's babel pipeline runs the
// regenerator plugin before TypeScript strips types, and it chokes on a
// TSAsExpression around `new Function`. Returning the call result keeps the type
// without a cast.
const nodeImport: DecoderLoader = (specifier: string) =>
  new Function('specifier', 'return import(specifier)')(specifier);

let decoderLoader: DecoderLoader = nodeImport;

export function setDecoderLoader(loader: DecoderLoader): void {
  decoderLoader = loader;
  // Cached failures were produced by the previous loader; the new one may work.
  decoderCache.clear();
}

/**
 * Loads a WASM decoder once. A missing package is remembered as `null`, so a bulk
 * run does not retry an import for every file.
 */
async function loadDecoder(syntax: string): Promise<DecoderClass | null> {
  if (decoderCache.has(syntax)) {
    return decoderCache.get(syntax) ?? null;
  }

  const moduleName = decoderModuleFor(syntax);

  if (!moduleName) {
    decoderCache.set(syntax, null);
    return null;
  }

  try {
    const module = await decoderLoader(moduleName);
    const wasm = await module.default();
    const decoder = wasm.JPEGDecoder ?? wasm.J2KDecoder ?? wasm.JLSDecoder;

    if (!decoder) {
      decoderCache.set(syntax, null);
      return null;
    }

    decoderCache.set(syntax, decoder);
    return decoder;
  } catch (error) {
    decoderCache.set(syntax, null);
    return null;
  }
}

function decoderModuleFor(syntax: string): string | undefined {
  switch (syntax) {
    case TRANSFER_SYNTAX.JPEG_BASELINE:
    case TRANSFER_SYNTAX.JPEG_EXTENDED:
      return '@cornerstonejs/codec-libjpeg-turbo-8bit';
    case TRANSFER_SYNTAX.JPEG2000:
    case TRANSFER_SYNTAX.JPEG2000_LOSSLESS:
      return '@cornerstonejs/codec-openjpeg';
    case TRANSFER_SYNTAX.JPEG_LS_LOSSLESS:
    case TRANSFER_SYNTAX.JPEG_LS_NEAR_LOSSLESS:
      return '@cornerstonejs/codec-charls';
    default:
      return undefined;
  }
}

export function isCompressedSyntax(syntax: string | undefined): boolean {
  return Boolean(syntax) && !UNCOMPRESSED_SYNTAXES.has(syntax as string);
}

export async function decodePixelData(
  syntax: string | undefined,
  pixelData: Uint8Array,
  declaredFrames: number,
  warnings: string[]
): Promise<DecodeResult> {
  if (!syntax || UNCOMPRESSED_SYNTAXES.has(syntax)) {
    return { frames: [], warnings };
  }

  if (syntax === TRANSFER_SYNTAX.RLE) {
    return decodeRle(pixelData, declaredFrames, warnings);
  }

  const bytes = unwrapFragments(pixelData);
  const results: DecodedFrame[] = [];

  // Indexed rather than `for...of`: the repository's babel regenerator transform
  // fails on an async loop over a non-array iterable.
  for (let index = 0; index < bytes.length; index++) {
    const frame = await decodeFrame(syntax, bytes[index], warnings);

    if (frame) {
      results.push(frame);
    }
  }

  if (!results.length) {
    warnings.push(noDecoderMessage(syntax));
  }

  if (declaredFrames > 1 && results.length === 1) {
    warnings.push(
      `NumberOfFrames=${declaredFrames} but only one compressed frame could be decoded`
    );
  }

  return { frames: results, warnings };
}

async function decodeFrame(
  syntax: string,
  bytes: Uint8Array,
  warnings: string[]
): Promise<DecodedFrame | undefined> {
  const Decoder = await loadDecoder(syntax);

  if (!Decoder) {
    return undefined;
  }

  try {
    const decoder = new Decoder();
    const encoded = decoder.getEncodedBuffer(bytes.length);
    encoded.set(bytes);
    decoder.decode();

    const info = decoder.getFrameInfo?.();
    const decoded = decoder.getDecodedBuffer?.();

    if (!info || !decoded) {
      warnings.push(`decoder for ${syntax} produced no frame info`);
      return undefined;
    }

    return {
      rows: info.height,
      columns: info.width,
      bitsAllocated: info.bitsPerSample <= 8 ? 8 : 16,
      components: info.componentCount,
      // A single-channel 8-bit frame maps straight to bytes; a 16-bit one is
      // little-endian in the decoded buffer.
      data:
        info.bitsPerSample <= 8
          ? decoded
          : new Uint16Array(decoded.buffer, decoded.byteOffset, Math.floor(decoded.byteLength / 2)),
    };
  } catch (error) {
    warnings.push(`failed to decode ${syntax}: ${(error as Error).message}`);
    return undefined;
  }
}

/**
 * Splits encapsulated pixel data into frames using the Basic Offset Table, or by
 * treating every fragment as one frame when the table is empty (permitted by the
 * standard for single-frame images and common in practice).
 */
export function unwrapFragments(pixelData: Uint8Array): Uint8Array[] {
  // Encapsulated data starts with the item tag (FFFE,E000), little endian.
  if (
    pixelData.length < 8 ||
    pixelData[0] !== 0xfe ||
    pixelData[1] !== 0xff ||
    pixelData[2] !== 0x00 ||
    pixelData[3] !== 0xe0
  ) {
    return [pixelData];
  }

  const view = new DataView(pixelData.buffer, pixelData.byteOffset, pixelData.byteLength);
  let offset = 0;
  const items: Uint8Array[] = [];

  while (offset + 8 <= pixelData.length) {
    const group = view.getUint16(offset, true);
    const element = view.getUint16(offset + 2, true);

    if (group !== 0xfffe || (element !== 0xe000 && element !== 0xe0dd)) {
      break;
    }

    const length = view.getUint32(offset + 4, true);
    offset += 8;

    if (element === 0xe0dd) {
      // Sequence delimitation item: end of the encapsulated stream.
      break;
    }

    if (offset + length > pixelData.length) {
      break;
    }

    items.push(pixelData.subarray(offset, offset + length));
    offset += length;

    // Odd lengths are padded to even.
    if (length % 2 === 1) {
      offset++;
    }
  }

  if (!items.length) {
    return [pixelData];
  }

  // The first item is always the Basic Offset Table, even when it is empty —
  // and an empty table means "one frame per fragment" for a single-frame image.
  // Forgetting to drop it turns the table itself into a "frame" of zero bytes.
  const basicOffsetTable = items.shift();

  if (!basicOffsetTable || basicOffsetTable.length === 0) {
    return items;
  }

  // Non-empty offset table: group fragments into frames by offset. Offsets point
  // into the byte stream right after the table, and every frame starts at an
  // offset, so consecutive offsets delimit a frame's fragments.
  const offsets = readOffsets(basicOffsetTable);
  const frames: Uint8Array[] = [];

  for (let index = 0; index < offsets.length; index++) {
    const start = offsets[index];
    const end = index + 1 < offsets.length ? offsets[index + 1] : undefined;
    const frame = concatFragments(items, start, end);
    frames.push(frame);
  }

  return frames.length ? frames : items;
}

function readOffsets(table: Uint8Array): number[] {
  const view = new DataView(table.buffer, table.byteOffset, table.byteLength);
  const offsets: number[] = [];

  for (let offset = 0; offset + 4 <= table.byteLength; offset += 4) {
    offsets.push(view.getUint32(offset, true));
  }

  return offsets;
}

function concatFragments(items: Uint8Array[], start: number, end: number | undefined): Uint8Array {
  // `start` is the absolute offset of the frame within the encapsulated stream:
  // every item contributes 8 header bytes plus its padded length.
  const collected: Uint8Array[] = [];
  // Offset-table entries are byte offsets from the start of the first fragment
  // item, so the 8-byte item header is part of the cursor.
  let cursor = 0;

  for (const item of items) {
    const itemStart = cursor;
    const itemEnd = cursor + 8 + item.length;
    cursor = itemEnd + (item.length % 2 === 1 ? 1 : 0);

    if (itemEnd <= start) {
      continue;
    }

    if (end !== undefined && itemStart >= end) {
      break;
    }

    collected.push(item);
  }

  if (!collected.length) {
    return new Uint8Array(0);
  }

  if (collected.length === 1) {
    return collected[0];
  }

  const total = collected.reduce((sum, item) => sum + item.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;

  collected.forEach(item => {
    out.set(item, offset);
    offset += item.length;
  });

  return out;
}

/**
 * RLE (DICOM PS3.5 G) — a pure implementation is cheaper than a WASM dependency
 * and this is the one compressed syntax that is simple enough to get right here.
 */
export function decodeRle(
  pixelData: Uint8Array,
  declaredFrames: number,
  warnings: string[]
): DecodeResult {
  const fragments = unwrapFragments(pixelData);
  const frames: DecodedFrame[] = [];

  fragments.forEach((fragment, index) => {
    const decoded = decodeRleFrame(fragment, warnings, index);

    if (decoded) {
      frames.push(decoded);
    }
  });

  if (declaredFrames > 1 && frames.length !== declaredFrames) {
    warnings.push(`RLE: decoded ${frames.length} of ${declaredFrames} frame(s)`);
  }

  return { frames, warnings };
}

function decodeRleFrame(
  fragment: Uint8Array,
  warnings: string[],
  index: number
): DecodedFrame | undefined {
  if (fragment.length < 64) {
    warnings.push(`RLE frame ${index} is too short`);
    return undefined;
  }

  const view = new DataView(fragment.buffer, fragment.byteOffset, fragment.byteLength);
  const headerLength = view.getUint32(0, true);

  if (headerLength < 64 || headerLength > fragment.length) {
    warnings.push(`RLE frame ${index} has a bad header length`);
    return undefined;
  }

  const offsets: number[] = [];
  for (let segment = 0; segment < 15; segment++) {
    offsets.push(view.getUint32(4 + segment * 4, true));
  }

  const segments = offsets.filter(offset => offset > 0 && offset < headerLength + fragment.length);

  if (!segments.length) {
    warnings.push(`RLE frame ${index} has no segments`);
    return undefined;
  }

  // The number of segments equals the bytes per sample (1 for 8-bit, 2 for 16-bit).
  const bytesPerSample = segments.length;
  const decodedSegments = segments.map(offset => decodeRleSegment(fragment.subarray(offset)));

  const samplesPerSegment = decodedSegments[0].length;
  const samples = new Uint16Array(samplesPerSegment);

  if (bytesPerSample === 1) {
    decodedSegments[0].forEach((value, position) => {
      samples[position] = value;
    });
  } else {
    // DICOM RLE stores the most significant byte first.
    for (let position = 0; position < samplesPerSegment; position++) {
      let value = 0;

      for (let byte = 0; byte < 2; byte++) {
        value = (value << 8) | (decodedSegments[byte][position] ?? 0);
      }

      samples[position] = value;
    }
  }

  warnings.push(
    'RLE decoding has no row/column information in the stream; the caller supplies it from the dataset'
  );

  return {
    rows: 0,
    columns: 0,
    bitsAllocated: bytesPerSample === 2 ? 16 : 8,
    components: 1,
    data: samples,
  };
}

function decodeRleSegment(segment: Uint8Array): Uint8Array {
  const out: number[] = [];
  let position = 0;

  while (position < segment.length) {
    const control = segment[position++];

    if (control < 128) {
      // Copy the next `control + 1` literal bytes.
      const count = control + 1;

      for (let index = 0; index < count && position < segment.length; index++) {
        out.push(segment[position++]);
      }
    } else if (control > 128) {
      // Repeat the next byte `257 - control` times.
      const count = 257 - control;
      const value = segment[position++];

      for (let index = 0; index < count; index++) {
        out.push(value);
      }
    }
    // control === 128 is a no-op.
  }

  return Uint8Array.from(out);
}

function noDecoderMessage(syntax: string): string {
  switch (syntax) {
    case TRANSFER_SYNTAX.JPEG_BASELINE:
    case TRANSFER_SYNTAX.JPEG_EXTENDED:
      return `no JPEG decoder available for ${syntax} (install @cornerstonejs/codec-libjpeg-turbo-8bit)`;
    case TRANSFER_SYNTAX.JPEG2000:
    case TRANSFER_SYNTAX.JPEG2000_LOSSLESS:
      return `no JPEG 2000 decoder available for ${syntax} (install @cornerstonejs/codec-openjpeg)`;
    case TRANSFER_SYNTAX.JPEG_LS_LOSSLESS:
    case TRANSFER_SYNTAX.JPEG_LS_NEAR_LOSSLESS:
      return `no JPEG-LS decoder available for ${syntax} (install @cornerstonejs/codec-charls)`;
    default:
      return `no decoder for transfer syntax ${syntax}`;
  }
}
