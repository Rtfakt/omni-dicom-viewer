import type { PrivacyReport, StudyContextBundle } from '../schema/bundle';
import type { RawInstance } from '../schema/rawInstance';
import { hmacSha256 } from '../crypto/sha256';
import { remapUid, saltFingerprint } from '../canonical';
import { normalizeText } from './text';

/**
 * De-identification, applied before a bundle leaves the machine.
 *
 * Two decisions are recorded in the plan and encoded here:
 * - profile `basic` empties the identifying attributes and drops private tags;
 * - UIDs are remapped deterministically (`2.25.*`), so the same file and the
 *   same salt always give the same `bundleId`, while the original identifiers
 *   cannot be recovered without the salt.
 *
 * Pixel-level redaction (burned-in text) is *not* attempted: the flag is
 * reported and the CLI refuses to render such a series unless the operator
 * overrides it explicitly.
 */

export interface AnonymizeOptions {
  profile: 'basic' | 'none';
  uids: 'remap' | 'keep';
  /** Machine-local salt; never written into the bundle. */
  salt: string;
}

export interface AnonymizeResult {
  instances: RawInstance[];
  privacy: PrivacyReport;
}

/**
 * Attributes that identify the patient, the operator or the institution.
 * Kept as a list of DICOM keywords so it is readable and reviewable.
 */
const EMPTY_TAGS = [
  'PatientName',
  'PatientID',
  'OtherPatientIDs',
  'OtherPatientNames',
  'PatientBirthName',
  'PatientMotherBirthName',
  'PatientBirthDate',
  'PatientBirthTime',
  'PatientAddress',
  'PatientTelephoneNumbers',
  'PatientComments',
  'PatientInsurancePlanCodeSequence',
  'PatientReligiousPreference',
  'EthnicGroup',
  'Occupation',
  'AdditionalPatientHistory',
  'MedicalRecordLocator',
  'AccessionNumber',
  'StudyID',
  'ReferringPhysicianName',
  'ReferringPhysicianAddress',
  'ReferringPhysicianTelephoneNumbers',
  'PerformingPhysicianName',
  'NameOfPhysiciansReadingStudy',
  'PhysiciansOfRecord',
  'RequestingPhysician',
  'ConsultingPhysicianName',
  'OperatorsName',
  'InstitutionName',
  'InstitutionAddress',
  'InstitutionalDepartmentName',
  'StationName',
  'DeviceSerialNumber',
  'StudyComments',
  'PatientState',
  'AdmissionID',
  'IssuerOfPatientID',
  'IssuerOfAdmissionID',
  'FillerOrderNumberImagingServiceRequest',
  'PlacerOrderNumberImagingServiceRequest',
];

/** UIDs that must be consistent between instances, so they are remapped once. */
const UID_TAGS = [
  'StudyInstanceUID',
  'SeriesInstanceUID',
  'SOPInstanceUID',
  'FrameOfReferenceUID',
  'MediaStorageSOPInstanceUID',
  'SynchronizationFrameOfReferenceUID',
  'ConcatenationUID',
  'DimensionOrganizationUID',
];

export function anonymizeInstances(
  instances: RawInstance[],
  options: AnonymizeOptions
): AnonymizeResult {
  if (options.profile === 'none') {
    return {
      instances,
      privacy: {
        profile: 'none',
        removedTags: 0,
        emptiedTags: 0,
        privateTagsRemoved: 0,
        uidsRemapped: false,
        burnedInAnnotation: burnedInStatus(instances),
        pixelRedactionApplied: false,
        overrides: [],
      },
    };
  }

  let emptiedTags = 0;
  let removedTags = 0;
  let privateTagsRemoved = 0;

  const anonymized = instances.map(instance => {
    const tags: Record<string, unknown> = {};
    const tagPaths: Record<string, string> = { ...(instance.tagPaths ?? {}) };
    const originalPatientId = String(instance.tags.PatientID ?? '');

    Object.keys(instance.tags).forEach(keyword => {
      const value = instance.tags[keyword];

      if (EMPTY_TAGS.includes(keyword)) {
        if (value !== undefined && value !== null && value !== '') {
          emptiedTags++;
        }
        // An emptied attribute is kept as an empty string: the fact that the
        // tag exists but was removed is itself information for the report.
        tags[keyword] = '';
        return;
      }

      tags[keyword] = value;
    });

    // Private tags (odd groups) carry vendor payloads and, in practice, PHI.
    // A naturalized dataset keys them by keyword, but a dataset that was not
    // naturalized (or a test fixture) can key them by the numeric tag itself,
    // so both spellings are checked.
    const cleaned: Record<string, unknown> = {};
    Object.keys(tags).forEach(keyword => {
      const path = tagPaths[keyword];
      const isPrivate = (path && isPrivateTagPath(path)) || isPrivateTagKeyword(keyword);

      if (isPrivate) {
        privateTagsRemoved++;
        delete tagPaths[keyword];
        return;
      }

      cleaned[keyword] = tags[keyword];
    });

    // The pseudonym keeps studies of one person groupable without carrying
    // the real identifier: it is an HMAC of it with the local salt.
    if (options.uids === 'remap' && originalPatientId) {
      cleaned.PatientID = pseudonymizePatientId(originalPatientId, options.salt);
    }

    if (options.uids === 'remap') {
      UID_TAGS.forEach(keyword => {
        const value = cleaned[keyword];

        if (typeof value === 'string' && value) {
          cleaned[keyword] = remapUid(value, options.salt);
        }
      });
    }

    return {
      ...instance,
      sopInstanceUID:
        options.uids === 'remap' && instance.sopInstanceUID
          ? remapUid(instance.sopInstanceUID, options.salt)
          : instance.sopInstanceUID,
      seriesInstanceUID:
        options.uids === 'remap' && instance.seriesInstanceUID
          ? remapUid(instance.seriesInstanceUID, options.salt)
          : instance.seriesInstanceUID,
      studyInstanceUID:
        options.uids === 'remap' && instance.studyInstanceUID
          ? remapUid(instance.studyInstanceUID, options.salt)
          : instance.studyInstanceUID,
      frameOfReferenceUID:
        options.uids === 'remap' && instance.frameOfReferenceUID
          ? remapUid(instance.frameOfReferenceUID, options.salt)
          : instance.frameOfReferenceUID,
      tags: cleaned,
      tagPaths,
    } as RawInstance;
  });

  // `removedTags` counts what the profile would remove outright; in v1 nothing
  // is dropped from the top level, which is why it stays 0 unless a caller
  // removed something itself. Kept in the report so the field is meaningful.
  removedTags = 0;

  return {
    instances: anonymized,
    privacy: {
      profile: 'basic',
      removedTags,
      emptiedTags,
      privateTagsRemoved,
      uidsRemapped: options.uids === 'remap',
      saltFingerprint: options.uids === 'remap' ? saltFingerprint(options.salt) : undefined,
      burnedInAnnotation: burnedInStatus(instances),
      pixelRedactionApplied: false,
      overrides: [],
    },
  };
}

/**
 * A stable, non-reversible label for a patient, so studies of the same person
 * can still be grouped after de-identification without carrying the real id.
 */
export function pseudonymizePatientId(patientId: string, salt: string): string {
  if (!patientId) {
    return '';
  }

  return `ANON-${hmacSha256(salt, `patient:${patientId}`).slice(0, 10).toUpperCase()}`;
}

export function burnedInStatus(instances: RawInstance[]): PrivacyReport['burnedInAnnotation'] {
  let declared = false;

  for (const instance of instances) {
    const value = instance.tags.BurnedInAnnotation;

    if (value === undefined || value === null || value === '') {
      continue;
    }

    declared = true;
    const text = normalizeText(String(value)).toUpperCase();

    if (text === 'YES' || text === 'Y' || text === 'TRUE') {
      return 'yes';
    }
  }

  return declared ? 'no' : 'not-declared';
}

/** True for a bare `ggggeeee` key whose group is odd. */
export function isPrivateTagKeyword(keyword: string): boolean {
  if (!/^[0-9a-fA-F]{8}$/.test(keyword)) {
    return false;
  }

  return parseInt(keyword.slice(0, 4), 16) % 2 === 1;
}

export function isPrivateTagPath(tagPath: string): boolean {
  const match = /^\(([0-9a-fA-F]{4}),/.exec(tagPath);

  if (!match) {
    return false;
  }

  const group = parseInt(match[1], 16);
  return group % 2 === 1;
}

/** Safety net used by the CLI before writing anything to disk. */
export function assertNoPhi(bundle: StudyContextBundle): string[] {
  const problems: string[] = [];
  const patient = bundle.study.patient;

  if (patient?.name && patient.name.trim()) {
    problems.push('study.patient.name is not empty after anonymization');
  }

  if (patient?.id && !/^ANON-/.test(patient.id)) {
    problems.push('study.patient.id does not look pseudonymized');
  }

  const uidFact = bundle.facts.find(fact => /InstanceUID$/.test(String(fact.from)));

  if (uidFact && typeof uidFact.value === 'string' && !uidFact.value.startsWith('2.25.')) {
    problems.push(`fact ${uidFact.key} exposes an original UID`);
  }

  return problems;
}
