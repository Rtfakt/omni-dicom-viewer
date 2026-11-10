/**
 * `dcmjs` ships no type declarations. Only the handful of entry points the
 * harness uses are declared here, so the rest of the harness stays typed.
 */
declare module 'dcmjs' {
  export interface DicomDictEntry {
    vr?: string;
    Value?: unknown[];
    _rawValue?: unknown;
  }

  export interface DicomMessageInstance {
    dict: Record<string, DicomDictEntry>;
    meta?: Record<string, DicomDictEntry>;
  }

  export const data: {
    DicomMessage: {
      readFile(
        buffer: ArrayBuffer,
        options?: { ignoreErrors?: boolean; noCopy?: boolean }
      ): DicomMessageInstance;
    };
    DicomMetaDictionary: {
      naturalizeDataset(dataset: Record<string, DicomDictEntry>): Record<string, unknown>;
      denaturalizeDataset(dataset: Record<string, unknown>): Record<string, DicomDictEntry>;
      nameMap: Record<string, { tag?: string; vr?: string; name?: string }>;
    };
    datasetToBuffer(dataset: Record<string, unknown>): Uint8Array;
    datasetToDict(dataset: Record<string, unknown>): {
      dict: Record<string, DicomDictEntry>;
      write(): ArrayBuffer;
    };
  };

  const dcmjs: { data: typeof data };
  export default dcmjs;
}
