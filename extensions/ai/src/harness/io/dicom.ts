import dcmjs from 'dcmjs';

import type { RawInstance, RawPixelFrame } from '../schema/rawInstance';
import {
  decodePixelData,
  isCompressedSyntax,
  TRANSFER_SYNTAX,
  UNCOMPRESSED_SYNTAXES,
} from './codecs';

/**
 * DICOM → `RawInstance`.
 *
 * This is the only place in the harness that knows about `dcmjs`. Everything
 * downstream works with plain objects, which keeps the normalizer testable and
 * lets the same code run in the browser and in the CLI.
 */

const EXPLICIT_LITTLE_ENDIAN = TRANSFER_SYNTAX.EXPLICIT_LE;
const EXPLICIT_BIG_ENDIAN = TRANSFER_SYNTAX.EXPLICIT_BE;

// Kept as a named constant because the reader only needs to know whether the
// stream is compressed; the codec layer owns the syntax-specific details.
const UNCOMPRESSED_TRANSFER_SYNTAXES = UNCOMPRESSED_SYNTAXES;

export interface ReadDicomResult {
  instance: RawInstance;
  transferSyntaxUID?: string;
  /** Private tags dropped before naturalization. */
  privateTagCount: number;
  /** False when the pixels could not be decoded; the bundle still builds. */
  pixelDataSupported: boolean;
  warnings: string[];
}

export interface ReadDicomAsyncOptions extends ReadDicomOptions {
  /** Set to false to skip WASM decoders (uncompressed-only fast path). */
  decodeCompressed?: boolean;
}

export interface ReadDicomOptions {
  /** Private tags are dropped by default: they carry vendor payloads and PHI. */
  removePrivateTags?: boolean;
}

export function readDicom(buffer: ArrayBuffer, options: ReadDicomOptions = {}): ReadDicomResult {
  const warnings: string[] = [];
  const removePrivateTags = options.removePrivateTags !== false;

  const parsed = dcmjs.data.DicomMessage.readFile(buffer, { ignoreErrors: true });
  const dict = parsed.dict as Record<string, { vr?: string; Value?: unknown[] }>;
  const meta = (parsed.meta ?? {}) as Record<string, { Value?: unknown[] }>;

  const transferSyntaxUID = String(meta['00020010']?.Value?.[0] ?? '') || undefined;
  const privateTagCount = removePrivateTags ? stripPrivateTags(dict) : countPrivateTags(dict);

  const dataset = dcmjs.data.DicomMetaDictionary.naturalizeDataset(dict) as Record<string, unknown>;
  const tagPaths = buildTagPaths(dataset);

  const pixel = readPixelFrames(dataset, transferSyntaxUID, warnings);

  const instance: RawInstance = {
    sopInstanceUID: String(dataset.SOPInstanceUID ?? ''),
    seriesInstanceUID: String(dataset.SeriesInstanceUID ?? ''),
    studyInstanceUID: String(dataset.StudyInstanceUID ?? ''),
    sopClassUID: stringOrUndefined(dataset.SOPClassUID),
    frameOfReferenceUID: stringOrUndefined(dataset.FrameOfReferenceUID),
    modality: String(dataset.Modality ?? ''),
    instanceNumber: numberOrUndefined(dataset.InstanceNumber),
    seriesNumber: numberOrUndefined(dataset.SeriesNumber),
    numberOfFrames: pixel?.frames.length ?? numberOrUndefined(dataset.NumberOfFrames) ?? 1,
    tags: dataset,
    tagPaths,
  };

  if (pixel) {
    instance.pixelFrames = pixel.frames;
  }

  if (!transferSyntaxUID) {
    warnings.push('TransferSyntaxUID is missing; assumed a raw dataset');
  } else if (isCompressedSyntax(transferSyntaxUID)) {
    warnings.push(
      `Transfer syntax ${transferSyntaxUID} is compressed and was not decoded by the synchronous reader`
    );
  }

  return {
    instance,
    transferSyntaxUID,
    privateTagCount,
    pixelDataSupported: Boolean(pixel),
    warnings,
  };
}

function stripPrivateTags(dict: Record<string, unknown>): number {
  let removed = 0;

  Object.keys(dict).forEach(tag => {
    const group = parseInt(tag.slice(0, 4), 16);

    if (group % 2 === 1) {
      delete dict[tag];
      removed++;
    }
  });

  return removed;
}

function countPrivateTags(dict: Record<string, unknown>): number {
  return Object.keys(dict).filter(tag => parseInt(tag.slice(0, 4), 16) % 2 === 1).length;
}

/**
 * Keyword → "(gggg,eeee)", so a fact can point at the tag it came from even
 * after the dataset was naturalized and the numeric keys were lost.
 */
function buildTagPaths(dataset: Record<string, unknown>): Record<string, string> {
  const nameMap = dcmjs.data.DicomMetaDictionary.nameMap as Record<string, { tag?: string }>;
  const paths: Record<string, string> = {};

  Object.keys(dataset).forEach(keyword => {
    const tag = nameMap[keyword]?.tag;

    if (tag) {
      paths[keyword] = tag;
    }
  });

  return paths;
}

interface PixelResult {
  frames: RawPixelFrame[];
}

function readPixelFrames(
  dataset: Record<string, unknown>,
  transferSyntaxUID: string | undefined,
  warnings: string[]
): PixelResult | undefined {
  const raw = toArrayBuffer(dataset.PixelData);

  if (!raw) {
    return undefined;
  }

  if (transferSyntaxUID && !UNCOMPRESSED_TRANSFER_SYNTAXES.has(transferSyntaxUID)) {
    return undefined;
  }

  const rows = Number(dataset.Rows ?? 0);
  const columns = Number(dataset.Columns ?? 0);
  const samplesPerPixel = Number(dataset.SamplesPerPixel ?? 1);
  const bitsAllocated = Number(dataset.BitsAllocated ?? 8);
  const bitsStored = Number(dataset.BitsStored ?? bitsAllocated);
  const pixelRepresentation = Number(dataset.PixelRepresentation ?? 0) === 1 ? 1 : 0;
  const declaredFrames = Number(dataset.NumberOfFrames ?? 1);

  if (!rows || !columns) {
    warnings.push('PixelData is present but Rows/Columns are missing');
    return undefined;
  }

  if (samplesPerPixel !== 1) {
    warnings.push(
      `SamplesPerPixel=${samplesPerPixel}: only single-channel images are rendered in v1`
    );
    return undefined;
  }

  const bytesPerSample = Math.max(1, Math.ceil(bitsAllocated / 8));
  const bytesPerFrame = rows * columns * bytesPerSample;
  const availableFrames = Math.floor(raw.byteLength / bytesPerFrame);

  if (availableFrames === 0) {
    warnings.push('PixelData is shorter than one frame');
    return undefined;
  }

  const frames = Math.min(availableFrames, Math.max(1, declaredFrames));

  if (availableFrames < declaredFrames) {
    warnings.push(
      `NumberOfFrames=${declaredFrames} but only ${availableFrames} frame(s) of pixel data are present`
    );
  }

  const littleEndian = transferSyntaxUID !== EXPLICIT_BIG_ENDIAN;
  const result: RawPixelFrame[] = [];

  for (let index = 0; index < frames; index++) {
    const offset = index * bytesPerFrame;

    result.push({
      rows,
      columns,
      bitsAllocated,
      bitsStored,
      pixelRepresentation: pixelRepresentation as 0 | 1,
      data: readSamples(raw, offset, rows * columns, bitsAllocated, littleEndian),
    });
  }

  return { frames: result };
}

function readSamples(
  buffer: ArrayBuffer,
  offset: number,
  count: number,
  bitsAllocated: number,
  littleEndian: boolean
): ArrayLike<number> {
  if (bitsAllocated <= 8) {
    return new Uint8Array(buffer, offset, count);
  }

  if (bitsAllocated <= 16) {
    if (littleEndian) {
      return new Uint16Array(buffer, offset, count);
    }

    const view = new DataView(buffer, offset, count * 2);
    const out = new Uint16Array(count);

    for (let i = 0; i < count; i++) {
      out[i] = view.getUint16(i * 2, false);
    }

    return out;
  }

  if (littleEndian) {
    const view = new DataView(buffer, offset, count * 4);
    const out = new Uint32Array(count);

    for (let i = 0; i < count; i++) {
      out[i] = view.getUint32(i * 4, true);
    }

    return out;
  }

  const view = new DataView(buffer, offset, count * 4);
  const out = new Uint32Array(count);

  for (let i = 0; i < count; i++) {
    out[i] = view.getUint32(i * 4, false);
  }

  return out;
}

function toArrayBuffer(value: unknown): ArrayBuffer | undefined {
  if (value instanceof ArrayBuffer) {
    return value;
  }

  if (ArrayBuffer.isView(value)) {
    return value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength) as ArrayBuffer;
  }

  if (Array.isArray(value)) {
    const parts = value
      .map(item => toArrayBuffer(item))
      .filter((part): part is ArrayBuffer => part !== undefined);

    if (!parts.length) {
      return undefined;
    }

    if (parts.length === 1) {
      return parts[0];
    }

    const total = parts.reduce((sum, part) => sum + part.byteLength, 0);
    const out = new Uint8Array(total);
    let offset = 0;

    parts.forEach(part => {
      out.set(new Uint8Array(part), offset);
      offset += part.byteLength;
    });

    return out.buffer;
  }

  return undefined;
}

function stringOrUndefined(value: unknown): string | undefined {
  return typeof value === 'string' && value ? value : undefined;
}

function numberOrUndefined(value: unknown): number | undefined {
  const numeric = Number(value);

  return Number.isFinite(numeric) && value !== undefined && value !== '' ? numeric : undefined;
}

/**
 * Async reader with compressed-pixel support.
 *
 * The synchronous reader is deliberately dependency-free and is still used for
 * metadata-only work (raw dumps, tests). Decoding JPEG/JPEG 2000/JPEG-LS/RLE needs
 * a WASM module, which is loaded here and only when the file actually has
 * compressed pixels.
 */
export async function readDicomAsync(
  buffer: ArrayBuffer,
  options: ReadDicomAsyncOptions = {}
): Promise<ReadDicomResult> {
  const result = readDicom(buffer, options);

  if (options.decodeCompressed === false) {
    return result;
  }

  const syntax = result.transferSyntaxUID;

  if (!syntax || !isCompressedSyntax(syntax) || result.instance.pixelFrames?.length) {
    return result;
  }

  const raw = toArrayBuffer(result.instance.tags.PixelData);

  if (!raw) {
    return result;
  }

  const warnings = [...result.warnings];
  const declaredFrames = Number(result.instance.tags.NumberOfFrames ?? 1) || 1;

  const decoded = await decodePixelData(syntax, new Uint8Array(raw), declaredFrames, warnings);

  if (!decoded.frames.length) {
    return { ...result, warnings };
  }

  const rows = Number(result.instance.tags.Rows ?? 0);
  const columns = Number(result.instance.tags.Columns ?? 0);

  result.instance.pixelFrames = decoded.frames.map(frame => ({
    // RLE carries no geometry of its own; the dataset is authoritative.
    rows: frame.rows || rows,
    columns: frame.columns || columns,
    bitsAllocated: frame.bitsAllocated,
    bitsStored: Number(result.instance.tags.BitsStored ?? frame.bitsAllocated),
    pixelRepresentation: Number(result.instance.tags.PixelRepresentation ?? 0) === 1 ? 1 : 0,
    // A grayscale VL image has one component; a colour JPEG (rare in CR but
    // common in secondary capture) is reduced to luminance here, because the
    // renderer and the model only ever see one channel.
    data: frame.components > 1 ? toLuminance(frame.data, frame.components) : frame.data,
  }));

  result.instance.numberOfFrames = result.instance.pixelFrames.length;
  result.instance.tags.SamplesPerPixel = 1;
  result.pixelDataSupported = true;

  // The synchronous reader warned that it did not decode the pixels; that is no
  // longer true after this point and the warning would only confuse the report.
  const filtered = warnings.filter(
    warning => !warning.includes('was not decoded by the synchronous reader')
  );

  return { ...result, warnings: filtered };
}

/** ITU-R BT.601 luminance, rounded, for a multi-component decoded frame. */
function toLuminance(data: ArrayLike<number>, components: number): Uint8Array {
  const pixels = Math.floor(data.length / components);
  const out = new Uint8Array(pixels);

  for (let index = 0; index < pixels; index++) {
    const base = index * components;
    const r = data[base] ?? 0;
    const g = components > 1 ? (data[base + 1] ?? r) : r;
    const b = components > 2 ? (data[base + 2] ?? r) : r;

    out[index] = Math.max(0, Math.min(255, Math.round(0.299 * r + 0.587 * g + 0.114 * b)));
  }

  return out;
}
