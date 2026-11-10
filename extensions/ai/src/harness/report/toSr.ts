import dcmjs from 'dcmjs';

import type { StudyContextBundle } from '../schema/bundle';
import type { ModelReport } from '../eval/report';
import { sha256Hex } from '../crypto/sha256';

/**
 * Writes the report as a DICOM Structured Report next to the bundle.
 *
 * Why SR at all: it is the only format that carries the report *and* its link to
 * the images in one object a PACS, a viewer and a research pipeline all accept.
 * JSON is easier to score, SR is what a radiologist can open.
 *
 * Two details that are easy to get wrong:
 * - the text must be UTF-8 with `SpecificCharacterSet = ISO_IR 192`, otherwise
 *   Cyrillic turns into Latin-1 garbage in every consumer;
 * - the document needs evidence (the referenced series), or it is a floating
 *   report that no viewer can attach to a study.
 *
 * Known limitation of `dcmjs` itself: on read, it applies the character set to
 * the top-level dataset but not inside sequence items, so a Cyrillic `TextValue`
 * comes back as mojibake in `dcmjs`-based readers (including OHIF v3.14). The
 * bytes on disk are correct and third-party viewers show them correctly; the
 * authoritative copy for scoring stays `report.json` / `report.txt`.
 */

export interface SrOptions {
  /** Answer to write; when absent only the description paragraphs are written. */
  report?: ModelReport;
  /** Plain text fallback: region, paragraphs, conclusion from the sheet. */
  region?: string;
  paragraphs?: string[];
  conclusion?: string;
  /** Salt used for deterministic UIDs; empty means "derive from the bundle id". */
  salt?: string;
  /** Pins the content date/time so the file is byte-reproducible. */
  contentDate?: string;
  /** Overrides for tests and for a future "write to PACS" step. */
  sopInstanceUID?: string;
  seriesInstanceUID?: string;
  seriesNumber?: number;
}

export interface SrResult {
  bytes: Uint8Array;
  sopInstanceUID: string;
  seriesInstanceUID: string;
  /** Non-fatal notes: unsupported characters, empty sections, missing evidence. */
  warnings: string[];
}

const SOP_CLASS_COMPREHENSIVE_SR = '1.2.840.10008.5.1.4.1.1.88.33';
const SOP_CLASS_VERIFICATION = '1.2.840.10008.5.1.4.1.1.1';

/** Code values from the DICOM controlled vocabulary (`DCM` scheme). */
const CODE = {
  container: { value: '126000', meaning: 'Imaging Measurement Report' },
  title: { value: '121070', meaning: 'Findings' },
  description: { value: '121071', meaning: 'Finding' },
  conclusion: { value: '121073', meaning: 'Impression' },
  limitation: { value: '121106', meaning: 'Comment' },
  region: { value: '121123', meaning: 'Study Description' },
} as const;

export function buildStructuredReport(
  bundle: StudyContextBundle,
  options: SrOptions = {}
): SrResult {
  const warnings: string[] = [];
  const report = options.report;

  // The study description is *not* used as a fallback: it would make an empty
  // report look like a filled one, and the caller would never learn that the
  // model produced no text.
  const region = options.region ?? report?.region ?? '';
  const paragraphs = options.paragraphs ?? report?.paragraphs ?? [];
  const conclusion = options.conclusion ?? report?.conclusion ?? '';

  const seriesInstanceUID = options.seriesInstanceUID ?? derivedUid(bundle.bundleId, 'sr-series');
  const sopInstanceUID = options.sopInstanceUID ?? derivedUid(bundle.bundleId, 'sr-instance');

  // `generatedAt` is excluded from `bundleId`; the SR cannot ignore it, because a
  // report has a creation date. Pinning it is what makes an archive comparable.
  const stamp = options.contentDate ?? bundle.generatedAt;

  const content: unknown[] = [];

  if (region.trim()) {
    content.push(textItem(CODE.region, region.trim()));
  }

  paragraphs
    .filter(paragraph => paragraph.trim())
    .forEach(paragraph => content.push(textItem(CODE.description, paragraph.trim())));

  if (conclusion.trim()) {
    content.push(textItem(CODE.conclusion, conclusion.trim()));
  }

  (report?.limitations ?? [])
    .filter(limitation => limitation.trim())
    .forEach(limitation =>
      content.push(textItem(CODE.limitation, `Ограничение: ${limitation.trim()}`))
    );

  if (!content.length) {
    warnings.push('report has no text: the SR document will be empty');
  }

  const root = containerItem(CODE.container, 'CONTAINS');
  root.ContentSequence = content;

  const evidence = buildEvidence(bundle);

  if (!evidence.length) {
    warnings.push('bundle has no instances: the SR document references nothing');
  }

  const dataset = buildDataset({
    bundle,
    content: root,
    evidence,
    seriesInstanceUID,
    sopInstanceUID,
    seriesNumber: options.seriesNumber ?? 900,
    stamp,
  });

  const bytes = writeDataset(dataset);

  return { bytes, sopInstanceUID, seriesInstanceUID, warnings };
}

interface ContainerLike {
  RelationshipType: string;
  ValueType: string;
  ConceptNameCodeSequence: Array<Record<string, string>>;
  ContentSequence: unknown[];
}

/**
 * A content item as a plain object.
 *
 * Built by hand rather than with `dcmjs.sr.valueTypes` because the helper classes
 * wrap values in private fields that `denaturalizeDataset` does not see, and a
 * silent empty `ContentSequence` is worse than a few explicit fields.
 */
function containerItem(
  code: { value: string; meaning: string },
  relationship: string
): ContainerLike {
  return {
    RelationshipType: relationship,
    ValueType: 'CONTAINER',
    ConceptNameCodeSequence: [codeItem(code)],
    ContentSequence: [],
  };
}

function textItem(
  code: { value: string; meaning: string },
  value: string
): Record<string, unknown> {
  return {
    RelationshipType: 'CONTAINS',
    ValueType: 'TEXT',
    ConceptNameCodeSequence: [codeItem(code)],
    TextValue: value,
  };
}

function codeItem(code: { value: string; meaning: string }): Record<string, string> {
  return {
    CodeValue: code.value,
    CodingSchemeDesignator: 'DCM',
    CodeMeaning: code.meaning,
  };
}

interface EvidenceItem {
  StudyInstanceUID: string;
  SeriesInstanceUID: string;
  SOPInstanceUID: string;
  SOPClassUID: string;
  Modality: string;
  Rows: number;
  Columns: number;
  BitsAllocated: number;
  BitsStored: number;
  HighBit: number;
  PixelRepresentation: number;
  SamplesPerPixel: number;
  PhotometricInterpretation: string;
  _meta: Record<string, unknown>;
}

function buildEvidence(bundle: StudyContextBundle): EvidenceItem[] {
  return bundle.series.map(series => ({
    StudyInstanceUID: bundle.study.studyInstanceUID,
    SeriesInstanceUID: series.seriesInstanceUID,
    SOPInstanceUID: series.instanceUIDs[0] ?? series.seriesInstanceUID,
    SOPClassUID: SOP_CLASS_VERIFICATION,
    Modality: series.modality,
    Rows: series.geometry.rows,
    Columns: series.geometry.columns,
    BitsAllocated: 16,
    BitsStored: 12,
    HighBit: 11,
    PixelRepresentation: 0,
    SamplesPerPixel: 1,
    PhotometricInterpretation: 'MONOCHROME2',
    _meta: {},
  }));
}

interface DatasetInput {
  bundle: StudyContextBundle;
  content: ContainerLike;
  evidence: EvidenceItem[];
  seriesInstanceUID: string;
  sopInstanceUID: string;
  seriesNumber: number;
  /** Pinned creation time, so the SR is byte-reproducible. */
  stamp: string;
}

function buildDataset(input: DatasetInput): Record<string, unknown> {
  const { bundle, content, evidence, stamp } = input;

  const referencedSeries = uniqueSeries(evidence).map(item => ({
    SeriesInstanceUID: item.SeriesInstanceUID,
    ReferencedSOPSequence: [
      {
        ReferencedSOPClassUID: item.SOPClassUID,
        ReferencedSOPInstanceUID: item.SOPInstanceUID,
      },
    ],
  }));

  const dataset: Record<string, unknown> = {
    _meta: {},
    SOPClassUID: SOP_CLASS_COMPREHENSIVE_SR,
    SOPInstanceUID: input.sopInstanceUID,
    StudyInstanceUID: bundle.study.studyInstanceUID,
    SeriesInstanceUID: input.seriesInstanceUID,
    Modality: 'SR',
    SeriesNumber: input.seriesNumber,
    InstanceNumber: 1,
    SeriesDescription: 'X-ray harness report',
    Manufacturer: 'omni-xray-harness',
    ManufacturerModelName: 'harness',
    SoftwareVersions: '0.1.0',
    // UTF-8, so Cyrillic survives in every viewer that follows the standard.
    SpecificCharacterSet: 'ISO_IR 192',
    InstanceCreationDate: dicomDate(stamp),
    InstanceCreationTime: dicomTime(stamp),
    ContentDate: dicomDate(stamp),
    ContentTime: dicomTime(stamp),
    ValueType: 'CONTAINER',
    ConceptNameCodeSequence: [codeItem(CODE.container)],
    ContinuityOfContent: 'SEPARATE',
    CompletionFlag: 'COMPLETE',
    VerificationFlag: 'UNVERIFIED',
    PreliminaryFlag: 'PRELIMINARY',
    ContentSequence: [content],
  };

  if (bundle.study.modalities.length) {
    dataset.ModalitiesInStudy = bundle.study.modalities;
  }

  if (referencedSeries.length) {
    dataset.ReferencedSeriesSequence = referencedSeries;
  }

  return dataset;
}

function uniqueSeries(evidence: EvidenceItem[]): EvidenceItem[] {
  const seen = new Set<string>();
  const out: EvidenceItem[] = [];

  evidence.forEach(item => {
    if (seen.has(item.SeriesInstanceUID)) {
      return;
    }

    seen.add(item.SeriesInstanceUID);
    out.push(item);
  });

  return out;
}

function writeDataset(dataset: Record<string, unknown>): Uint8Array {
  const dict = (
    dcmjs as unknown as {
      data: {
        datasetToDict: (value: Record<string, unknown>) => {
          dict: Record<string, unknown>;
          meta: Record<string, unknown>;
          write: () => ArrayBuffer;
        };
      };
    }
  ).data.datasetToDict(dataset);

  // Explicit little endian and UTF-8 text: the most interoperable combination.
  dict.meta['00020010'] = { vr: 'UI', Value: ['1.2.840.10008.1.2.1'] };

  return new Uint8Array(dict.write());
}

/** Deterministic UID in the UUID-derived arc, so re-running gives the same SR. */
function derivedUid(seed: string, purpose: string): string {
  const digest = sha256Hex(`${seed}:${purpose}`).slice(0, 32);
  return `2.25.${BigInt(`0x${digest}`).toString(10)}`;
}

function dicomDate(iso: string): string {
  const date = new Date(iso);
  const year = date.getUTCFullYear();
  const month = `${date.getUTCMonth() + 1}`.padStart(2, '0');
  const day = `${date.getUTCDate()}`.padStart(2, '0');

  return `${year}${month}${day}`;
}

function dicomTime(iso: string): string {
  const date = new Date(iso);
  const hours = `${date.getUTCHours()}`.padStart(2, '0');
  const minutes = `${date.getUTCMinutes()}`.padStart(2, '0');
  const seconds = `${date.getUTCSeconds()}`.padStart(2, '0');

  return `${hours}${minutes}${seconds}`;
}
