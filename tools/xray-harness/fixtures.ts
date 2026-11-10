/**
 * Synthetic DICOM studies for the harness tests and for a first run.
 *
 * Everything here is invented: no patient data, no hospital, no real device.
 * The set deliberately covers the cases the normalizer has to get right —
 * a paired projection study, a lateral knee, an image with no projection tags at
 * all, a multiframe fluoroscopy series, a MONOCHROME1 mammogram and a private
 * tag that must disappear.
 *
 * Run with: node tools/xray-harness/fixtures.ts <output dir>
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import dcmjs from 'dcmjs';

const { datasetToBuffer } = dcmjs.data;

/**
 * A real 16x16 JPEG baseline frame, embedded so the fixture set can exercise the
 * compressed path without shipping an image encoder or a binary blob.
 */
const JPEG_FRAME = Uint8Array.from(
  Buffer.from(
    '/9j/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT/wAARCAAQABADASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAABwj/xAAZEAABBQAAAAAAAAAAAAAAAAAABgcjMqH/xAAVAQEBAAAAAAAAAAAAAAAAAAADBv/EABkRAAMAAwAAAAAAAAAAAAAAAAAGIgUxMv/aAAwDAQACEQMRAD8AjFPN/WLBNTzf1jwSk839Y8ExPN/WLCoyTJugEhu4o//Z',
    'base64'
  )
);

export interface FixtureFile {
  file: string;
  description: string;
}

interface InstanceSpec {
  studyUID: string;
  seriesUID: string;
  sopUID: string;
  seriesNumber: number;
  instanceNumber: number;
  modality: string;
  rows: number;
  columns: number;
  bits: 8 | 16;
  /** Pixel generator: (x, y, frame) → raw sample value. */
  value: (x: number, y: number, frame: number) => number;
  /** Frames to encode; defaults to `NumberOfFrames` from tags, or 1. */
  frames?: number;
  tags: Record<string, unknown>;
  /** Extra private tag, written straight into the denaturalized dict. */
  privateTag?: { tag: string; value: string };
  /** Write JPEG Baseline encapsulated pixel data instead of raw pixels. */
  jpeg?: boolean;
}

const STUDY_CHEST = {
  study: '1.2.826.0.1.3680043.10.1234.1',
  patient: { name: 'ÌÅËÈÕÎÂÀ^ÒÀÌÀÐÀ^ÈÂÀÍÎÂÍÀ', id: 'P-0001', sex: 'F', birthDate: '19710312' },
  description: 'Грудная клетка, 2 проекции',
  date: '20260114',
};

const STUDY_KNEE = {
  study: '1.2.826.0.1.3680043.10.1234.2',
  patient: { name: 'IVANOV^IVAN', id: 'P-0002', sex: 'M', birthDate: '19850620' },
  description: 'Right knee',
  date: '20260203',
};

const STUDY_UNKNOWN = {
  study: '1.2.826.0.1.3680043.10.1234.3',
  patient: { name: 'PETROVA^ANNA', id: 'P-0003', sex: 'F', birthDate: '19900815' },
  description: 'Обзорная Rо ОГК',
  date: '20260210',
};

const STUDY_RF = {
  study: '1.2.826.0.1.3680043.10.1234.4',
  patient: { name: 'SIDOROV^PETR', id: 'P-0004', sex: 'M', birthDate: '19600505' },
  description: 'Fluoroscopy swallow',
  date: '20260212',
};

const STUDY_MG = {
  study: '1.2.826.0.1.3680043.10.1234.5',
  patient: { name: 'KOZLOVA^MARIA', id: 'P-0005', sex: 'F', birthDate: '19720909' },
  description: 'Mammography screening',
  date: '20260215',
};

const STUDY_JPEG = {
  study: '1.2.826.0.1.3680043.10.1234.7',
  patient: { name: 'MOROZOV^ANDREY', id: 'P-0007', sex: 'M', birthDate: '19770404' },
  description: 'Chest, JPEG compressed',
  date: '20260220',
};

const STUDY_PRIVATE = {
  study: '1.2.826.0.1.3680043.10.1234.6',
  patient: { name: 'ORLOV^SERGEY', id: 'P-0006', sex: 'M', birthDate: '19800101' },
  description: 'Chest with vendor payload',
  date: '20260218',
};

function studyTags(spec: {
  study: string;
  patient: { name: string; id: string; sex: string; birthDate: string };
  description: string;
  date: string;
}): Record<string, unknown> {
  return {
    StudyInstanceUID: spec.study,
    PatientName: spec.patient.name,
    PatientID: spec.patient.id,
    PatientSex: spec.patient.sex,
    PatientBirthDate: spec.patient.birthDate,
    StudyDate: spec.date,
    StudyTime: '101500',
    StudyDescription: spec.description,
    AccessionNumber: `ACC-${spec.date}`,
    ReferringPhysicianName: 'DOCTOR^REFERRER',
    InstitutionName: 'Synthetic Hospital',
    Manufacturer: 'Synthetic Vendor',
    ManufacturerModelName: 'Model X',
    SpecificCharacterSet: 'ISO_IR 192',
  };
}

function buildDataset(spec: InstanceSpec): ArrayBuffer {
  const { rows, columns, bits } = spec;
  const declaredFrames = Number((spec.tags as Record<string, unknown>).NumberOfFrames ?? 1);
  const frames = Math.max(1, spec.frames ?? (Number.isFinite(declaredFrames) ? declaredFrames : 1));
  const count = rows * columns;
  const data = bits === 8 ? new Uint8Array(count * frames) : new Uint16Array(count * frames);

  for (let frame = 0; frame < frames; frame++) {
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < columns; x++) {
        data[frame * count + y * columns + x] = spec.value(x, y, frame);
      }
    }
  }

  const dataset: Record<string, unknown> = {
    _meta: {},
    SOPClassUID: spec.tags.SOPClassUID ?? '1.2.840.10008.5.1.4.1.1.1',
    SOPInstanceUID: spec.sopUID,
    SeriesInstanceUID: spec.seriesUID,
    StudyInstanceUID: spec.studyUID,
    Modality: spec.modality,
    SeriesNumber: spec.seriesNumber,
    InstanceNumber: spec.instanceNumber,
    Rows: rows,
    Columns: columns,
    SamplesPerPixel: 1,
    BitsAllocated: bits,
    BitsStored: bits === 8 ? 8 : 12,
    HighBit: bits === 8 ? 7 : 11,
    PixelRepresentation: 0,
    PixelData: new Uint8Array(data.buffer.slice(0)),
    ...(frames > 1 ? { NumberOfFrames: frames } : {}),
    ...spec.tags,
  };

  if (spec.jpeg) {
    // JPEG Baseline (1.2.840.10008.1.2.4.50): the pixel stream is an encapsulated
    // item list, and the transfer syntax lives in the file meta.
    const dicomDict = dcmjs.data.datasetToDict(dataset);
    const fragment = new Uint8Array(8 + JPEG_FRAME.length);
    const fragmentView = new DataView(fragment.buffer);

    fragmentView.setUint16(0, 0xfffe, true);
    fragmentView.setUint16(2, 0xe000, true);
    fragmentView.setUint32(4, JPEG_FRAME.length, true);
    fragment.set(JPEG_FRAME, 8);

    const emptyTable = new Uint8Array([0xfe, 0xff, 0x00, 0xe0, 0, 0, 0, 0]);
    const delimiter = new Uint8Array([0xfe, 0xff, 0xdd, 0xe0, 0, 0, 0, 0]);
    const pixelData = new Uint8Array(emptyTable.length + fragment.length + delimiter.length);

    pixelData.set(emptyTable, 0);
    pixelData.set(fragment, emptyTable.length);
    pixelData.set(delimiter, emptyTable.length + fragment.length);

    dicomDict.dict['7FE00010'] = { vr: 'OB', Value: [pixelData.buffer] };
    dicomDict.meta['00020010'] = { vr: 'UI', Value: ['1.2.840.10008.1.2.4.50'] };

    return dicomDict.write();
  }

  if (spec.privateTag) {
    const dicomDict = dcmjs.data.datasetToDict(dataset);
    dicomDict.dict[spec.privateTag.tag] = {
      vr: 'LO',
      Value: [spec.privateTag.value],
    };
    return dicomDict.write();
  }

  const buffer = datasetToBuffer(dataset);
  return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
}

/** A smooth gradient with a darker "lesion" blob, so PNGs are not flat. */
function chestValue(x: number, y: number): number {
  const base = 1200 + Math.round((x / 256) * 1600);
  const dx = x - 170;
  const dy = y - 90;
  const blob = dx * dx + dy * dy < 900 ? -600 : 0;

  return Math.max(0, base + blob);
}

function kneeValue(x: number, y: number): number {
  const base = 800 + Math.round((y / 256) * 1800);
  const dx = x - 60;
  const dy = y - 140;

  return (dx * dx) / 40 + dy * dy < 800 ? base + 500 : base;
}

function fluoroscopyValue(x: number, y: number, frame: number): number {
  return 500 + frame * 300 + ((x * 7 + y * 13 + frame * 31) % 700);
}

function mammoValue(x: number, y: number): number {
  // Low values are bright in MONOCHROME1; a dense area is a low value here.
  const base = 3000 - Math.round((x / 256) * 1800);
  const dx = x - 120;
  const dy = y - 100;

  return dx * dx + dy * dy < 2500 ? base - 900 : base;
}

const CHEST_PIXELS = { rows: 192, columns: 256, bits: 16 as const, value: chestValue };
const KNEE_PIXELS = { rows: 256, columns: 192, bits: 16 as const, value: kneeValue };

export function fixtureSpecs(): Array<{ file: string; spec: InstanceSpec }> {
  const files: Array<{ file: string; spec: InstanceSpec }> = [];

  files.push({
    file: 'chest/cr_chest_ap.dcm',
    spec: {
      ...CHEST_PIXELS,
      studyUID: STUDY_CHEST.study,
      seriesUID: `${STUDY_CHEST.study}.1`,
      sopUID: `${STUDY_CHEST.study}.1.1`,
      seriesNumber: 1,
      instanceNumber: 1,
      modality: 'CR',
      tags: {
        ...studyTags(STUDY_CHEST),
        SeriesDescription: 'CHEST_AP',
        ProtocolName: 'CHEST PA/AP',
        ViewPosition: 'AP',
        BodyPartExamined: 'CHEST',
        PatientOrientation: ['A', 'F'],
        KVP: 120,
        ExposureTime: 20,
        XRayTubeCurrent: 200,
        Exposure: 2.5,
        DistanceSourceToDetector: 1800,
        DistanceSourceToPatient: 1800,
        DetectorType: 'DIRECT',
        Grid: 'IN',
        PixelSpacing: [0.139, 0.139],
        ImagerPixelSpacing: [0.143, 0.143],
        PhotometricInterpretation: 'MONOCHROME2',
        PresentationIntentType: 'FOR PRESENTATION',
        WindowCenter: 2048,
        WindowWidth: 4096,
        RescaleSlope: 1,
        RescaleIntercept: 0,
        ImageOrientationPatient: [1, 0, 0, 0, 1, 0],
        BurnedInAnnotation: 'NO',
      },
    },
  });

  files.push({
    file: 'chest/cr_chest_lat.dcm',
    spec: {
      ...CHEST_PIXELS,
      value: (x, y) => 1000 + Math.round((y / 192) * 1500),
      studyUID: STUDY_CHEST.study,
      seriesUID: `${STUDY_CHEST.study}.2`,
      sopUID: `${STUDY_CHEST.study}.2.1`,
      seriesNumber: 2,
      instanceNumber: 1,
      modality: 'CR',
      tags: {
        ...studyTags(STUDY_CHEST),
        SeriesDescription: 'CHEST_LAT',
        ViewPosition: 'LL',
        BodyPartExamined: 'CHEST',
        KVP: 125,
        ExposureTime: 25,
        XRayTubeCurrent: 220,
        Exposure: 3,
        PixelSpacing: [0.139, 0.139],
        PhotometricInterpretation: 'MONOCHROME2',
        WindowCenter: 2048,
        WindowWidth: 4096,
      },
    },
  });

  files.push({
    file: 'knee/dx_knee_right.dcm',
    spec: {
      ...KNEE_PIXELS,
      studyUID: STUDY_KNEE.study,
      seriesUID: `${STUDY_KNEE.study}.1`,
      sopUID: `${STUDY_KNEE.study}.1.1`,
      seriesNumber: 1,
      instanceNumber: 1,
      modality: 'DX',
      tags: {
        ...studyTags(STUDY_KNEE),
        SeriesDescription: 'KNEE AP RIGHT',
        ViewPosition: 'AP',
        BodyPartExamined: 'KNEE',
        ImageLaterality: 'R',
        KVP: 70,
        ExposureTime: 10,
        XRayTubeCurrent: 320,
        PixelSpacing: [0.143, 0.143],
        PhotometricInterpretation: 'MONOCHROME2',
        WindowCenter: 1800,
        WindowWidth: 3000,
        BurnedInAnnotation: 'YES',
      },
    },
  });

  files.push({
    file: 'unknown/cr_chest_unknown.dcm',
    spec: {
      ...CHEST_PIXELS,
      studyUID: STUDY_UNKNOWN.study,
      seriesUID: `${STUDY_UNKNOWN.study}.1`,
      sopUID: `${STUDY_UNKNOWN.study}.1.1`,
      seriesNumber: 1,
      instanceNumber: 1,
      modality: 'CR',
      tags: {
        ...studyTags(STUDY_UNKNOWN),
        // No ViewPosition, no BodyPartExamined, no PatientOrientation.
        SeriesDescription: 'Обзорная Rо ОГК',
        ProtocolName: 'Грудная клетка',
        PhotometricInterpretation: 'MONOCHROME2',
      },
    },
  });

  files.push({
    file: 'rf/rf_swallow.dcm',
    spec: {
      rows: 64,
      columns: 64,
      bits: 16 as const,
      value: fluoroscopyValue,
      frames: 3,
      studyUID: STUDY_RF.study,
      seriesUID: `${STUDY_RF.study}.1`,
      sopUID: `${STUDY_RF.study}.1.1`,
      seriesNumber: 1,
      instanceNumber: 1,
      modality: 'RF',
      tags: {
        ...studyTags(STUDY_RF),
        SeriesDescription: 'RF SWALLOW',
        ViewPosition: 'AP',
        BodyPartExamined: 'ABDOMEN',
        PhotometricInterpretation: 'MONOCHROME2',
        PixelSpacing: [0.3, 0.3],
        WindowCenter: 900,
        WindowWidth: 1200,
      },
    },
  });

  files.push({
    file: 'mg/mg_breast_right.dcm',
    spec: {
      rows: 200,
      columns: 256,
      bits: 16 as const,
      value: mammoValue,
      studyUID: STUDY_MG.study,
      seriesUID: `${STUDY_MG.study}.1`,
      sopUID: `${STUDY_MG.study}.1.1`,
      seriesNumber: 1,
      instanceNumber: 1,
      modality: 'MG',
      tags: {
        ...studyTags(STUDY_MG),
        SeriesDescription: 'MG R CC',
        ViewPosition: 'CC',
        BodyPartExamined: 'BREAST',
        ImageLaterality: 'R',
        PhotometricInterpretation: 'MONOCHROME1',
        PresentationLUTShape: 'INVERSE',
        KVP: 29,
        ExposureTime: 120,
        XRayTubeCurrent: 90,
        PixelSpacing: [0.05, 0.05],
      },
    },
  });

  files.push({
    file: 'jpeg/cr_jpeg_chest.dcm',
    spec: {
      rows: 16,
      columns: 16,
      bits: 8,
      value: (x, y) => Math.round((x + y) * 8),
      studyUID: STUDY_JPEG.study,
      seriesUID: `${STUDY_JPEG.study}.1`,
      sopUID: `${STUDY_JPEG.study}.1.1`,
      seriesNumber: 1,
      instanceNumber: 1,
      modality: 'CR',
      tags: {
        ...studyTags(STUDY_JPEG),
        SeriesDescription: 'CHEST_AP JPEG',
        ViewPosition: 'AP',
        BodyPartExamined: 'CHEST',
        PhotometricInterpretation: 'MONOCHROME2',
        PixelSpacing: [0.2, 0.2],
      },
      jpeg: true,
    },
  });

  files.push({
    file: 'private/cr_with_private.dcm',
    spec: {
      ...CHEST_PIXELS,
      studyUID: STUDY_PRIVATE.study,
      seriesUID: `${STUDY_PRIVATE.study}.1`,
      sopUID: `${STUDY_PRIVATE.study}.1.1`,
      seriesNumber: 1,
      instanceNumber: 1,
      modality: 'CR',
      tags: {
        ...studyTags(STUDY_PRIVATE),
        SeriesDescription: 'CHEST_AP',
        ViewPosition: 'AP',
        BodyPartExamined: 'CHEST',
        PhotometricInterpretation: 'MONOCHROME2',
        WindowCenter: 2048,
        WindowWidth: 4096,
      },
      privateTag: { tag: '00090010', value: 'ACME PRIVATE PAYLOAD' },
    },
  });

  return files;
}

export async function writeFixtures(outDir: string): Promise<FixtureFile[]> {
  const written: FixtureFile[] = [];

  for (const { file, spec } of fixtureSpecs()) {
    const fullPath = path.join(outDir, file);
    await mkdir(path.dirname(fullPath), { recursive: true });
    await writeFile(fullPath, Buffer.from(buildDataset(spec)));
    written.push({ file, description: `${spec.modality} ${spec.rows}x${spec.columns}` });
  }

  return written;
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);

if (isMain) {
  const outDir = process.argv[2] || path.join(process.cwd(), 'tmp', 'xray-fixtures');
  writeFixtures(outDir).then(files => {
    files.forEach(item => console.log(`${item.file} (${item.description})`));
    console.log(`\n${files.length} files in ${outDir}`);
  });
}

export type { InstanceSpec };
