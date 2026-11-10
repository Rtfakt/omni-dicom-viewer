import { DicomMetadataStore } from '@ohif/core';

import { AiHarnessService } from '../AiHarnessService';
import type { RawInstance } from '../../harness/schema/rawInstance';

/**
 * End-to-end check of the patient boundary, through the real service.
 *
 * The unit tests cover the policy in isolation; this file checks that the
 * service actually *uses* it: the metadata store is mocked, the viewport grid is
 * mocked, and the assertion is on the bundle that a model would receive.
 */

// `@ohif/core` pulls the extension manager and, with it, cornerstone tools; the
// service only needs the metadata store, so the module is replaced by the shape
// it reads.
jest.mock('@ohif/core', () => ({
  DicomMetadataStore: {
    getStudyInstanceUIDs: jest.fn(),
    getStudy: jest.fn(),
  },
}));

jest.mock('@cornerstonejs/core', () => ({
  cache: { getImage: jest.fn() },
  imageLoader: { loadAndCacheImage: jest.fn() },
  metaData: { get: jest.fn() },
}));

function instance(studyInstanceUID: string, patientId: string, sop: string): RawInstance {
  const rows = 2;
  const columns = 2;
  const seriesInstanceUID = `${studyInstanceUID}.1`;

  return {
    sopInstanceUID: sop,
    seriesInstanceUID,
    studyInstanceUID,
    modality: 'CR',
    numberOfFrames: 1,
    tags: {
      // The metadata store holds naturalized datasets: the identity tags live in
      // `tags`, and the collection path reads them from there.
      SOPInstanceUID: sop,
      SeriesInstanceUID: seriesInstanceUID,
      StudyInstanceUID: studyInstanceUID,
      PatientID: patientId,
      PatientName: `${patientId}^PATIENT`,
      Modality: 'CR',
      Rows: rows,
      Columns: columns,
      PhotometricInterpretation: 'MONOCHROME2',
      BodyPartExamined: 'CHEST',
      ViewPosition: 'AP',
    },
    pixelFrames: [
      {
        rows,
        columns,
        bitsAllocated: 16,
        bitsStored: 16,
        pixelRepresentation: 0,
        data: new Uint16Array(rows * columns).fill(1000),
      },
    ],
  };
}

interface StudySpec {
  studyInstanceUID: string;
  patientId: string;
  instances: number;
}

function seedStore(studies: StudySpec[]) {
  const store = new Map<string, unknown>();

  studies.forEach(spec => {
    const instances = Array.from({ length: spec.instances }, (_, index) =>
      instance(spec.studyInstanceUID, spec.patientId, `${spec.studyInstanceUID}.${index}`)
    );

    store.set(spec.studyInstanceUID, {
      StudyInstanceUID: spec.studyInstanceUID,
      PatientID: spec.patientId,
      PatientName: `${spec.patientId}^PATIENT`,
      series: [
        {
          SeriesInstanceUID: `${spec.studyInstanceUID}.1`,
          Modality: 'CR',
          instances: instances.map(item => item.tags),
        },
      ],
      getPatient: () => spec.patientId,
    });
  });

  const getStudyInstanceUIDs = () => studies.map(spec => spec.studyInstanceUID);
  const getStudy = (uid: string) => store.get(uid);

  jest.spyOn(DicomMetadataStore, 'getStudyInstanceUIDs').mockImplementation(getStudyInstanceUIDs as never);
  jest.spyOn(DicomMetadataStore, 'getStudy').mockImplementation(getStudy as never);
}

/** Minimal viewer: a hanging protocol naming one study, a grid showing both. */
function viewer(hungStudyUID: string | undefined, gridStudyUIDs: string[]) {
  return {
    services: {
      hangingProtocolService: {
        getActiveProtocol: () => ({ activeStudy: hungStudyUID ? { StudyInstanceUID: hungStudyUID } : undefined }),
        getState: () => ({ activeStudyUID: hungStudyUID }),
      },
      viewportGridService: {
        getState: () => ({
          viewports: new Map(
            gridStudyUIDs.map((studyUID, index) => [
              `viewport-${index}`,
              { displaySetInstanceUIDs: [`ds-${studyUID}`] },
            ])
          ),
        }),
      },
      displaySetService: {
        getDisplaySetByUID: (uid: string) => {
          const studyUID = gridStudyUIDs.find(item => `ds-${item}` === uid);
          return studyUID ? { StudyInstanceUID: studyUID } : undefined;
        },
        getDisplaySetCache: () => new Map(),
        getActiveDisplaySets: () => [],
      },
    },
  } as never;
}

const STUDY_A = '1.2.3.study.a';
const STUDY_B = '1.2.3.study.b';

describe('AiHarnessService patient boundary', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('builds only the hung study when the grid also shows another patient', async () => {
    seedStore([
      { studyInstanceUID: STUDY_A, patientId: 'PATIENT_A', instances: 2 },
      { studyInstanceUID: STUDY_B, patientId: 'PATIENT_B', instances: 2 },
    ]);

    const service = new AiHarnessService(viewer(STUDY_A, [STUDY_A, STUDY_B]));
    const built = await service.buildBundle({ includeImages: false });

    expect(built.bundle.study.studyInstanceUID).toBe(STUDY_A);
    expect(built.scope.patientKey).toBe('id:PATIENT_A');
    expect(built.scope.otherPatientStudies).toEqual([STUDY_B]);
    expect(built.warnings.join(' ')).toMatch(/another patient/);

    // Every fact and image belongs to study A: nothing from patient B leaked in.
    const seriesUIDs = built.bundle.series.map(series => series.seriesInstanceUID);
    expect(seriesUIDs).toEqual([`${STUDY_A}.1`]);
    expect(built.bundle.study.instanceCount).toBe(2);
  });

  it('refuses when several studies are loaded and none is hung', async () => {
    seedStore([
      { studyInstanceUID: STUDY_A, patientId: 'PATIENT_A', instances: 1 },
      { studyInstanceUID: STUDY_B, patientId: 'PATIENT_B', instances: 1 },
    ]);

    const service = new AiHarnessService(viewer(undefined, [STUDY_A, STUDY_B]));

    await expect(service.buildBundle({ includeImages: false })).rejects.toMatchObject({
      code: 'ambiguous-study',
    });
  });

  it('takes the only displayed study when the protocol names none', async () => {
    seedStore([
      { studyInstanceUID: STUDY_A, patientId: 'PATIENT_A', instances: 1 },
      { studyInstanceUID: STUDY_B, patientId: 'PATIENT_B', instances: 1 },
    ]);

    const service = new AiHarnessService(viewer(undefined, [STUDY_B]));
    const built = await service.buildBundle({ includeImages: false });

    expect(built.bundle.study.studyInstanceUID).toBe(STUDY_B);
    expect(built.scope.source).toBe('viewport');
  });

  it('reports the scope without building', () => {
    seedStore([{ studyInstanceUID: STUDY_A, patientId: 'PATIENT_A', instances: 1 }]);

    const service = new AiHarnessService(viewer(STUDY_A, [STUDY_A]));
    const capabilities = service.getCapabilities();

    expect(capabilities.canRender).toBe(true);
    expect(capabilities.scope?.studyInstanceUID).toBe(STUDY_A);
    expect(capabilities.scope?.patientKey).toBe('id:PATIENT_A');
    expect(capabilities.limitations).toEqual([]);
  });

  it('says there is no study when the store is empty', () => {
    seedStore([]);

    const service = new AiHarnessService(viewer(undefined, []));
    const capabilities = service.getCapabilities();

    expect(capabilities.canRender).toBe(false);
    expect(capabilities.scope?.problem).toBe('no-study');
    expect(capabilities.limitations).toContain('no active study: open a study first');
  });
});
