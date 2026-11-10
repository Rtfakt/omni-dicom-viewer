import type { RawInstance, RawPixelFrame } from '../schema/rawInstance';

/**
 * Hand-built instances for the unit tests. No `dcmjs`, no files: the normalizer
 * only needs plain objects, so the tests exercise the rules directly.
 */

/** The tags the normalizer reads, with their DICOM paths. */
export const DEFAULT_TAG_PATHS: Record<string, string> = {
  ViewPosition: '(0018,5101)',
  PatientOrientation: '(0020,0020)',
  BodyPartExamined: '(0018,0015)',
  ImageLaterality: '(0020,0062)',
  Laterality: '(0020,0060)',
  Rows: '(0028,0010)',
  Columns: '(0028,0011)',
  PixelSpacing: '(0028,0030)',
  ImagerPixelSpacing: '(0018,1164)',
  SliceThickness: '(0018,0050)',
  WindowCenter: '(0028,1050)',
  WindowWidth: '(0028,1051)',
  VOILUTFunction: '(0028,1056)',
  PhotometricInterpretation: '(0028,0004)',
  PresentationLUTShape: '(2050,0020)',
  PresentationIntentType: '(0008,0068)',
  RescaleSlope: '(0028,1053)',
  RescaleIntercept: '(0028,1052)',
  KVP: '(0018,0060)',
  ExposureTime: '(0018,1150)',
  XRayTubeCurrent: '(0018,1151)',
  Exposure: '(0018,1152)',
  ExposureInmAs: '(0018,1153)',
  DistanceSourceToDetector: '(0018,1110)',
  DistanceSourceToPatient: '(0018,1111)',
  DetectorType: '(0018,7004)',
  Grid: '(0018,9037)',
  FilterType: '(0018,1160)',
  FocalSpots: '(0018,1191)',
  BurnedInAnnotation: '(0028,0301)',
  PatientName: '(0010,0010)',
  PatientID: '(0010,0020)',
  PatientSex: '(0010,0040)',
  PatientBirthDate: '(0010,0030)',
  StudyDate: '(0008,0020)',
  StudyTime: '(0008,0030)',
  StudyDescription: '(0008,1030)',
  AccessionNumber: '(0008,0050)',
  ReferringPhysicianName: '(0008,0090)',
  InstitutionName: '(0008,0080)',
  Manufacturer: '(0008,0070)',
  ManufacturerModelName: '(0008,1090)',
  StationName: '(0008,1010)',
  SoftwareVersions: '(0018,1020)',
  SeriesDescription: '(0008,103E)',
  ProtocolName: '(0018,1030)',
  SeriesNumber: '(0020,0011)',
  InstanceNumber: '(0020,0013)',
  NumberOfFrames: '(0028,0008)',
  ImageOrientationPatient: '(0020,0037)',
};

export function makeFrame(
  rows = 4,
  columns = 4,
  fill = (x: number, y: number) => x + y * columns
): RawPixelFrame {
  const data = new Uint16Array(rows * columns);

  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < columns; x++) {
      data[y * columns + x] = fill(x, y);
    }
  }

  return {
    rows,
    columns,
    bitsAllocated: 16,
    bitsStored: 12,
    pixelRepresentation: 0,
    data,
  };
}

export function makeInstance(
  overrides: Partial<RawInstance> & { tags?: Record<string, unknown> } = {}
): RawInstance {
  const tags: Record<string, unknown> = {
    Modality: 'CR',
    Rows: 4,
    Columns: 4,
    PhotometricInterpretation: 'MONOCHROME2',
    // A real read always carries the raw bytes alongside the decoded frames.
    PixelData: new Uint8Array(32),
    ...overrides.tags,
  };

  const instance: RawInstance = {
    ...overrides,
    sopInstanceUID: overrides.sopInstanceUID ?? '1.2.3.4.1.1',
    seriesInstanceUID: overrides.seriesInstanceUID ?? '1.2.3.4.1',
    studyInstanceUID: overrides.studyInstanceUID ?? '1.2.3.4',
    modality: overrides.modality ?? String(tags.Modality ?? 'CR'),
    numberOfFrames: overrides.numberOfFrames ?? 1,
    // Assigned after the spread: `overrides.tags` is already merged into `tags`
    // above, and must not replace it with the partial object.
    tags,
    tagPaths: {
      ...DEFAULT_TAG_PATHS,
      ...overrides.tagPaths,
    },
    pixelFrames: overrides.pixelFrames ?? [makeFrame()],
  };

  return instance;
}

/** Two-series chest study: AP and lateral, the case that broke flat fact keys. */
export function makeChestStudy(): RawInstance[] {
  const ap = makeInstance({
    sopInstanceUID: '1.2.3.4.1.1',
    seriesInstanceUID: '1.2.3.4.1',
    seriesNumber: 1,
    instanceNumber: 1,
    tags: {
      Modality: 'CR',
      ViewPosition: 'AP',
      BodyPartExamined: 'CHEST',
      Rows: 4,
      Columns: 4,
      PixelSpacing: [0.139, 0.139],
      WindowCenter: 2048,
      WindowWidth: 4096,
      PhotometricInterpretation: 'MONOCHROME2',
      PatientName: 'IVANOV^IVAN^IVANOVICH',
      PatientID: 'P-1',
      PatientSex: 'M',
      StudyDate: '20260114',
      StudyDescription: 'Chest, 2 views',
      AccessionNumber: 'ACC-1',
      InstitutionName: 'Synthetic Hospital',
      Manufacturer: 'Acme',
      ManufacturerModelName: 'X1',
      BurnedInAnnotation: 'NO',
    },
  });

  const lateral = makeInstance({
    sopInstanceUID: '1.2.3.4.2.1',
    seriesInstanceUID: '1.2.3.4.2',
    seriesNumber: 2,
    instanceNumber: 1,
    tags: {
      Modality: 'CR',
      ViewPosition: 'LL',
      BodyPartExamined: 'CHEST',
      Rows: 4,
      Columns: 4,
      PixelSpacing: [0.139, 0.139],
      WindowCenter: 2048,
      WindowWidth: 4096,
      PhotometricInterpretation: 'MONOCHROME2',
      PatientName: 'IVANOV^IVAN^IVANOVICH',
      PatientID: 'P-1',
      PatientSex: 'M',
      StudyDate: '20260114',
      StudyDescription: 'Chest, 2 views',
    },
  });

  return [ap, lateral];
}
