import type { RawInstance } from '../../harness/schema/rawInstance';
import {
  patientKeyOf,
  resolveStudyScope,
  scopeInstancesToPatient,
  type ScopeEvidence,
} from '../patientScope';

const STUDY_A = '1.2.3.study.a';
const STUDY_B = '1.2.3.study.b';

function instance(overrides: Partial<RawInstance> = {}): RawInstance {
  return {
    sopInstanceUID: '1.2.3.4',
    seriesInstanceUID: '1.2.3.4.5',
    studyInstanceUID: STUDY_A,
    modality: 'CR',
    numberOfFrames: 1,
    tags: { PatientID: 'PATIENT_A' },
    ...overrides,
  };
}

function evidence(overrides: ScopeEvidence = {}): ScopeEvidence {
  return {
    storedStudyUIDs: [STUDY_A],
    patientKeyByStudy: { [STUDY_A]: 'id:PATIENT_A' },
    ...overrides,
  };
}

describe('patientKeyOf', () => {
  it('prefers the patient ID', () => {
    expect(patientKeyOf({ PatientID: 'P1', PatientName: 'IVANOV^IVAN' })).toBe('id:P1');
  });

  it('falls back to the name when the ID is absent', () => {
    expect(patientKeyOf({ PatientName: 'Ivanov^Ivan' })).toBe('name:IVANOV IVAN');
  });

  it('treats an emptied ID as absent', () => {
    // Anonymizers leave empty strings behind; they are not an identity.
    expect(patientKeyOf({ PatientID: '' })).toBeUndefined();
  });

  it('reads a person name from its component object', () => {
    expect(patientKeyOf({ PatientName: { Alphabetic: 'PETROV^PETR' } })).toBe('name:PETROV PETR');
  });
});

describe('resolveStudyScope', () => {
  it('uses the study the hanging protocol hung', () => {
    const scope = resolveStudyScope(
      evidence({
        hangingProtocolStudyUID: STUDY_A,
        storedStudyUIDs: [STUDY_A, STUDY_B],
        patientKeyByStudy: { [STUDY_A]: 'id:A', [STUDY_B]: 'id:B' },
      })
    );

    expect(scope.studyInstanceUID).toBe(STUDY_A);
    expect(scope.source).toBe('hanging-protocol');
    expect(scope.warnings.join(' ')).not.toMatch(/another patient/);
  });

  it('refuses when several studies are loaded and none is active', () => {
    const scope = resolveStudyScope(
      evidence({ storedStudyUIDs: [STUDY_A, STUDY_B], viewportStudyUIDs: [] })
    );

    expect(scope.studyInstanceUID).toBeUndefined();
    expect(scope.problem).toBe('ambiguous-study');
  });

  it('never falls back to the first stored study', () => {
    // The old behaviour sent `getStudyInstanceUIDs()[0]`; that is the bug.
    const scope = resolveStudyScope(
      evidence({ storedStudyUIDs: [STUDY_B, STUDY_A], viewportStudyUIDs: [STUDY_A, STUDY_B] })
    );

    expect(scope.studyInstanceUID).toBeUndefined();
    expect(scope.problem).toBe('ambiguous-study');
  });

  it('takes the only study the grid displays', () => {
    const scope = resolveStudyScope(
      evidence({ storedStudyUIDs: [STUDY_A, STUDY_B], viewportStudyUIDs: [STUDY_B] })
    );

    expect(scope.studyInstanceUID).toBe(STUDY_B);
    expect(scope.source).toBe('viewport');
  });

  it('takes the only study in the metadata store', () => {
    const scope = resolveStudyScope(evidence({ viewportStudyUIDs: [] }));

    expect(scope.studyInstanceUID).toBe(STUDY_A);
    expect(scope.source).toBe('single-study');
  });

  it('reports the other patient on screen without widening the scope', () => {
    const scope = resolveStudyScope(
      evidence({
        hangingProtocolStudyUID: STUDY_A,
        viewportStudyUIDs: [STUDY_A, STUDY_B],
        storedStudyUIDs: [STUDY_A, STUDY_B],
        patientKeyByStudy: { [STUDY_A]: 'id:A', [STUDY_B]: 'id:B' },
      })
    );

    expect(scope.studyInstanceUID).toBe(STUDY_A);
    expect(scope.otherPatientStudies).toEqual([STUDY_B]);
    expect(scope.warnings.join(' ')).toMatch(/another patient/);
  });

  it('does not treat a prior of the same patient as another patient', () => {
    const scope = resolveStudyScope(
      evidence({
        hangingProtocolStudyUID: STUDY_A,
        viewportStudyUIDs: [STUDY_A, STUDY_B],
        storedStudyUIDs: [STUDY_A, STUDY_B],
        patientKeyByStudy: { [STUDY_A]: 'id:A', [STUDY_B]: 'id:A' },
      })
    );

    expect(scope.otherPatientStudies).toEqual([]);
    expect(scope.otherStudies).toEqual([STUDY_B]);
  });

  it('says so when DICOM declares no patient identity', () => {
    const scope = resolveStudyScope(
      evidence({ hangingProtocolStudyUID: STUDY_A, patientKeyByStudy: {} })
    );

    expect(scope.patientKey).toBeUndefined();
    expect(scope.warnings.join(' ')).toMatch(/patient identity is not declared/);
  });
});

describe('scopeInstancesToPatient', () => {
  it('keeps instances of the study', () => {
    const result = scopeInstancesToPatient([instance(), instance({ sopInstanceUID: '2' })], {
      studyInstanceUID: STUDY_A,
      patientKey: 'id:PATIENT_A',
    });

    expect(result.kept).toHaveLength(2);
    expect(result.dropped).toHaveLength(0);
    expect(result.mixedPatients).toBe(false);
  });

  it('drops an instance from another study', () => {
    const result = scopeInstancesToPatient(
      [instance(), instance({ sopInstanceUID: '2', studyInstanceUID: STUDY_B })],
      { studyInstanceUID: STUDY_A, patientKey: 'id:PATIENT_A' }
    );

    expect(result.kept.map(item => item.sopInstanceUID)).toEqual(['1.2.3.4']);
    expect(result.dropped).toEqual([{ sopInstanceUID: '2', reason: 'other-study' }]);
  });

  it('drops an instance of another patient', () => {
    const result = scopeInstancesToPatient(
      [instance(), instance({ sopInstanceUID: '2', tags: { PatientID: 'PATIENT_B' } })],
      { studyInstanceUID: STUDY_A, patientKey: 'id:PATIENT_A' }
    );

    expect(result.kept).toHaveLength(1);
    expect(result.dropped[0].reason).toBe('other-patient');
  });

  it('keeps an instance that declares no patient', () => {
    // DICOM allows the tag to be absent; dropping it would thin the study.
    const result = scopeInstancesToPatient([instance({ tags: {} })], {
      studyInstanceUID: STUDY_A,
      patientKey: 'id:PATIENT_A',
    });

    expect(result.kept).toHaveLength(1);
  });

  it('refuses a study whose instances name two patients', () => {
    const result = scopeInstancesToPatient(
      [instance(), instance({ sopInstanceUID: '2', tags: { PatientID: 'PATIENT_B' } })],
      { studyInstanceUID: STUDY_A }
    );

    expect(result.mixedPatients).toBe(true);
    expect(result.warnings.join(' ')).toMatch(/more than one patient/);
  });

  it('counts both kinds of exclusion in the warning', () => {
    const result = scopeInstancesToPatient(
      [
        instance({ sopInstanceUID: 'keep' }),
        instance({ sopInstanceUID: 'other-study', studyInstanceUID: STUDY_B }),
        instance({ sopInstanceUID: 'other-patient', tags: { PatientID: 'PATIENT_B' } }),
      ],
      { studyInstanceUID: STUDY_A, patientKey: 'id:PATIENT_A' }
    );

    expect(result.dropped).toHaveLength(2);
    expect(result.warnings.join(' ')).toMatch(/1 from another study, 1 from another patient/);
  });
});
