import { utils } from '@ohif/core';

const { formatPN } = utils;

export type PatientIdentity = {
  id: string;
  name: string;
};

type SeriesLike = {
  instances?: Array<Record<string, unknown>>;
};

type StudyLike = {
  StudyInstanceUID?: string;
  PatientID?: string;
  PatientName?: unknown;
  series?: SeriesLike[];
};

type DisplaySetLike = {
  displaySetInstanceUID?: string;
  StudyInstanceUID?: string;
  Modality?: string;
  PatientID?: string;
  PatientName?: unknown;
  numImageFrames?: number;
  unsupported?: boolean;
  isOverlayDisplaySet?: boolean;
  images?: Array<Record<string, unknown>>;
  instance?: Record<string, unknown>;
};

function normalizeName(value: unknown): string {
  return (
    formatPN(value)
      ?.replace(/\s+/g, ' ')
      .toLocaleLowerCase('ru') ?? ''
  );
}

function normalizeId(value: unknown): string {
  return String(value ?? '').trim();
}

function identityFromInstance(instance: Record<string, unknown> | undefined, fallback?: PatientIdentity): PatientIdentity {
  return {
    id: normalizeId(instance?.PatientID) || fallback?.id || '',
    name: normalizeName(instance?.PatientName) || fallback?.name || '',
  };
}

export function getStudyPatientIdentity(study: StudyLike | undefined): PatientIdentity {
  const instance = study?.series?.flatMap(series => series.instances || []).find(Boolean);
  return identityFromInstance(instance, {
    id: normalizeId(study?.PatientID),
    name: normalizeName(study?.PatientName),
  });
}

export function getDisplaySetPatientIdentity(displaySet: DisplaySetLike | undefined): PatientIdentity {
  const instance = displaySet?.images?.[0] ?? displaySet?.instance;
  return identityFromInstance(instance, {
    id: normalizeId(displaySet?.PatientID),
    name: normalizeName(displaySet?.PatientName),
  });
}

/**
 * Same Patient ID is the same person. When an ID is missing, the name is used.
 * Studies with neither value stay separate.
 */
export function isSamePatient(left: PatientIdentity, right: PatientIdentity): boolean {
  if (left.id && right.id) {
    return left.id.toLowerCase() === right.id.toLowerCase();
  }
  if (left.name && right.name && !left.id && !right.id) {
    return left.name === right.name;
  }
  return false;
}

export function isMammoImageDisplaySet(displaySet: DisplaySetLike | undefined): boolean {
  if (!displaySet || displaySet.unsupported || displaySet.isOverlayDisplaySet) {
    return false;
  }
  const modality = displaySet.Modality ?? displaySet.images?.[0]?.Modality;
  if (modality !== 'MG') {
    return false;
  }
  if (displaySet.numImageFrames === 0) {
    return false;
  }
  return true;
}

/**
 * Mammography for the patient who owns `studyInstanceUID`.
 * The clicked study is first when it contains mammography, so the hanging
 * protocol's current-study slot shows that exam. Other patients are omitted.
 */
export function selectPatientMammography<TStudy extends StudyLike, TDisplaySet extends DisplaySetLike>({
  studyInstanceUID,
  studies,
  displaySets,
}: {
  studyInstanceUID: string;
  studies: TStudy[];
  displaySets: TDisplaySet[];
}): { studies: TStudy[]; displaySets: TDisplaySet[] } {
  const empty = { studies: [] as TStudy[], displaySets: [] as TDisplaySet[] };
  if (!studyInstanceUID) {
    return empty;
  }

  const studiesByUid = new Map(
    studies.filter(study => study?.StudyInstanceUID).map(study => [study.StudyInstanceUID, study])
  );
  const clickedStudy = studiesByUid.get(studyInstanceUID);
  const clickedDisplaySet = displaySets.find(displaySet => displaySet?.StudyInstanceUID === studyInstanceUID);
  const clickedIdentity = clickedStudy
    ? getStudyPatientIdentity(clickedStudy)
    : getDisplaySetPatientIdentity(clickedDisplaySet);

  if (!clickedIdentity.id && !clickedIdentity.name && !clickedStudy && !clickedDisplaySet) {
    return empty;
  }

  const belongsToPatient = (identity: PatientIdentity, ownerStudyUID?: string) => {
    if (clickedIdentity.id || clickedIdentity.name) {
      if (identity.id || identity.name) {
        return isSamePatient(clickedIdentity, identity);
      }
    }
    return ownerStudyUID === studyInstanceUID;
  };

  const patientDisplaySets = displaySets.filter(displaySet => {
    if (!isMammoImageDisplaySet(displaySet)) {
      return false;
    }
    const owner = displaySet.StudyInstanceUID
      ? studiesByUid.get(displaySet.StudyInstanceUID)
      : undefined;
    const fromDisplaySet = getDisplaySetPatientIdentity(displaySet);
    const fromStudy = getStudyPatientIdentity(owner);
    // An image with its own patient id can disagree with the study. An image
    // without one inherits the study, which is where local DICOM usually stores it.
    const resolved = {
      id: fromDisplaySet.id || fromStudy.id,
      name: fromDisplaySet.name || fromStudy.name,
    };
    return belongsToPatient(resolved, displaySet.StudyInstanceUID);
  });

  if (!patientDisplaySets.length) {
    return empty;
  }

  const patientStudyUIDs = new Set(
    patientDisplaySets.map(displaySet => displaySet.StudyInstanceUID).filter(Boolean)
  );

  const patientStudies = studies.filter(
    study => study?.StudyInstanceUID && patientStudyUIDs.has(study.StudyInstanceUID)
  );

  patientStudyUIDs.forEach(uid => {
    if (!patientStudies.some(study => study.StudyInstanceUID === uid)) {
      patientStudies.push({ StudyInstanceUID: uid } as TStudy);
    }
  });

  patientStudies.sort((left, right) => {
    if (left.StudyInstanceUID === studyInstanceUID) {
      return -1;
    }
    if (right.StudyInstanceUID === studyInstanceUID) {
      return 1;
    }
    return 0;
  });

  return {
    studies: patientStudies,
    displaySets: patientDisplaySets,
  };
}
