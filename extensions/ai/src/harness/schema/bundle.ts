/**
 * Contract of the study context bundle — the artifact that is handed to a
 * model (or to the scorer) instead of a raw DICOM dump.
 *
 * Design rules that the types below encode:
 * - every value that came from DICOM carries its provenance (`Fact.from`,
 *   `Fact.tagPath`), so an answer can be traced back to a tag;
 * - every useful attribute that is *absent* is listed in `unknowns`, so the
 *   model cannot quietly fill the gap with a plausible guess;
 * - the bundle is deterministic: `bundleId` is a hash of the canonical JSON and
 *   nothing time-dependent except `generatedAt` takes part in it.
 *
 * Everything here is data only; there is no behaviour, so the schema can be
 * imported by the browser panel, the CLI and the tests alike.
 */

export const BUNDLE_SCHEMA_VERSION = '1.0.0';
export const GENERATOR_NAME = 'omni-xray-harness';
export const GENERATOR_VERSION = '0.1.0';

/** Where a fact came from. Only `tag` and `derived` may be stated as fact. */
export type FactSource = 'tag' | 'derived' | 'heuristic';

export type Laterality = 'R' | 'L' | null;

export interface Fact {
  /** Dotted path, e.g. `series.viewPosition`, `study.modality`. */
  key: string;
  value: string | number | boolean | null;
  source: FactSource;
  /** 0..1, only for `heuristic`. */
  confidence?: number;
  /** DICOM keyword (`ViewPosition`) or a formula (`derived:orientation`). */
  from: string;
  /** DICOM tag path, e.g. `(0018,5101)`. */
  tagPath?: string;
  /** Set for instance-level facts. */
  sopInstanceUID?: string;
  note?: string;
}

export type UnknownReason = 'absent' | 'empty' | 'ambiguous' | 'private-tag' | 'unsupported-vr';

export interface Unknown {
  key: string;
  reason: UnknownReason;
  /** What was attempted before giving up, e.g. `['ViewPosition', 'PatientOrientation']`. */
  attemptedFrom?: string[];
  /** `true` means the model is forbidden to fill this key with a guess. */
  mustNotGuess: boolean;
}

/**
 * What exactly went into the bundle. v1 is always a whole study with all
 * series and all frames; the `subset` branch exists so CT/MR frame selection
 * can be added later without a breaking schema change.
 */
export interface BundleScope {
  level: 'study';
  seriesSelection: 'all';
  frameSelection: 'all' | 'subset';
  selectionPolicy?: {
    kind: 'sequential' | 'spacing' | 'roi' | 'view';
    params: Record<string, string | number>;
    selectedSopInstanceUIDs: string[];
    reason: string;
  };
}

export interface PrivacyReport {
  profile: 'basic' | 'clean-pixel' | 'none';
  removedTags: number;
  emptiedTags: number;
  privateTagsRemoved: number;
  uidsRemapped: boolean;
  /** sha256 of the salt, never the salt itself. */
  saltFingerprint?: string;
  burnedInAnnotation: 'no' | 'yes' | 'not-declared';
  pixelRedactionApplied: boolean;
  overrides: Array<{ key: string; reason: string; by: 'operator' }>;
}

export interface StudyCard {
  studyInstanceUID: string;
  /** Anonymized patient reference. Absent when the profile removed it. */
  patient?: {
    id?: string;
    name?: string;
    birthDate?: string;
    sex?: string;
  };
  studyDate?: string;
  studyTime?: string;
  modality: string;
  modalities: string[];
  description?: string;
  accessionNumber?: string;
  referringPhysician?: string;
  institution?: string;
  seriesCount: number;
  instanceCount: number;
  equipment: {
    manufacturer?: string;
    model?: string;
    stationName?: string;
    softwareVersions?: string;
  };
}

export interface SeriesAcquisition {
  kvp?: number;
  exposureTimeMs?: number;
  xrayTubeCurrentMa?: number;
  exposureMas?: number;
  detectorType?: string;
  distanceSourceToDetectorMm?: number;
  distanceSourceToPatientMm?: number;
  grid?: string;
  filterType?: string;
  focalSpotsMm?: number[];
}

export interface SeriesGeometry {
  rows: number;
  columns: number;
  pixelSpacingMm: [number, number] | null;
  imagerPixelSpacingMm: [number, number] | null;
  sliceThicknessMm?: number;
}

export interface SeriesPresentation {
  photometricInterpretation?: string;
  presentationLutShape?: string;
  presentationIntentType?: string;
  windowCenter?: number | number[];
  windowWidth?: number | number[];
  voiLutFunction?: string;
  rescaleSlope?: number;
  rescaleIntercept?: number;
}

export interface SeriesDigest {
  seriesInstanceUID: string;
  seriesNumber?: number;
  modality: string;
  description?: string;
  protocolName?: string;
  bodyPart?: string;
  viewPosition?: string;
  laterality: Laterality;
  frameOfReferenceUID?: string;
  instanceCount: number;
  frameCount: number;
  instanceUIDs: string[];
  geometry: SeriesGeometry;
  acquisition: SeriesAcquisition;
  presentation: SeriesPresentation;
}

/** How the pixels that the model sees were produced. */
export interface ImageRendering {
  /** DICOM polarity of the source image. */
  polarity: 'MONOCHROME1' | 'MONOCHROME2' | string;
  /** True when the exported PNG is inverted relative to the DICOM polarity. */
  invertedForDisplay: boolean;
  voi: {
    windowCenter: number;
    windowWidth: number;
    function: 'LINEAR' | 'LINEAR_EXACT' | 'SIGMOID' | 'PERCENTILE';
    origin: 'dicom-tag' | 'presentation-lut-shape' | 'preset' | 'percentile';
  };
  rescale: { slope: number; intercept: number };
  bitDepth: 8;
  /** Anatomical direction of the top row / left column of the PNG. */
  orientation: { top: string; left: string } | null;
  burnedInLabels: string[];
  collimationMaskApplied: boolean;
  sourceRows: number;
  sourceColumns: number;
  scale: number;
}

export interface ImageManifest {
  /** Stable id: `img_01`, `img_02`, ... ordered by series/instance/frame. */
  renderId: string;
  imageId: string;
  sopInstanceUID: string;
  seriesInstanceUID: string;
  /** 1-based, matching DICOM's NumberOfFrames indexing. */
  frameNumber: number;
  file: string;
  width: number;
  height: number;
  sha256: string;
  rendering: ImageRendering;
}

export interface AnnotationMeasurement {
  uid: string;
  label: string;
  toolName: string;
  value: number;
  unit: string;
  frameOfReferenceUID: string;
  /** Points in the rendered PNG's pixel space. */
  pointsPixels: Array<[number, number]>;
  /** Points in patient space, mm. */
  pointsWorld: Array<[number, number, number]>;
  sopInstanceUID: string;
  text?: string;
}

export interface AnnotationSet {
  measurements: AnnotationMeasurement[];
  transformedTo: Array<{ imageId: string; scale: number; offset: [number, number] }>;
}

/** L2: full tag dump, only written on request and never sent to a model. */
export interface RawTagDump {
  instances: Array<{
    sopInstanceUID: string;
    seriesInstanceUID: string;
    tags: Record<string, { keyword?: string; vr?: string; value: unknown; tagPath?: string }>;
  }>;
}

export interface StudyContextBundle {
  schemaVersion: string;
  bundleId: string;
  generatedAt: string;
  generator: { name: string; version: string };
  scope: BundleScope;
  privacy: PrivacyReport;
  study: StudyCard;
  series: SeriesDigest[];
  images: ImageManifest[];
  annotations: AnnotationSet;
  facts: Fact[];
  unknowns: Unknown[];
  raw?: RawTagDump;
}

export function emptyAnnotationSet(): AnnotationSet {
  return { measurements: [], transformedTo: [] };
}
