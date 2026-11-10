/**
 * A single DICOM instance reduced to what the normalizer needs.
 *
 * The reader (`harness/io/dicom.ts`) fills this from a `dcmjs` dataset; tests
 * fill it by hand. Keeping the normalizer free of `dcmjs` is what makes the
 * rules testable without a browser, a network or a real file.
 */
export interface RawPixelFrame {
  rows: number;
  columns: number;
  bitsAllocated: number;
  bitsStored: number;
  pixelRepresentation: 0 | 1;
  /** Samples in row-major order; 16-bit values are already numeric. */
  data: ArrayLike<number>;
}

export interface RawInstance {
  sopInstanceUID: string;
  seriesInstanceUID: string;
  studyInstanceUID: string;
  sopClassUID?: string;
  frameOfReferenceUID?: string;
  modality: string;
  instanceNumber?: number;
  seriesNumber?: number;
  numberOfFrames: number;
  /** Naturalized dataset: DICOM keyword → value. */
  tags: Record<string, unknown>;
  /** DICOM keyword → "(gggg,eeee)", for fact provenance. */
  tagPaths?: Record<string, string>;
  /** Where the bytes came from, e.g. `dicomfile:/tmp/study/img_01.dcm`. */
  sourceUri?: string;
  /** Decoded frames; absent when the transfer syntax is not supported yet. */
  pixelFrames?: RawPixelFrame[];
}

export function tagPathOf(instance: RawInstance, keyword: string): string | undefined {
  return instance.tagPaths?.[keyword];
}
