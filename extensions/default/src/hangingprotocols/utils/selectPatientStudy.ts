import {
  getDisplaySetPatientIdentity,
  getStudyPatientIdentity,
  isSamePatient,
  type PatientIdentity,
} from './patientMammography';

type SeriesLike = {
  instances?: Array<Record<string, unknown>>;
};

type StudyLike = {
  StudyInstanceUID?: string;
  PatientID?: string;
  PatientName?: unknown;
  StudyDate?: unknown;
  StudyTime?: unknown;
  series?: SeriesLike[];
};

type DisplaySetLike = {
  displaySetInstanceUID?: string;
  StudyInstanceUID?: string;
  SeriesNumber?: unknown;
  numImageFrames?: number;
  unsupported?: boolean;
  isOverlayDisplaySet?: boolean;
  PatientID?: string;
  PatientName?: unknown;
  images?: Array<Record<string, unknown>>;
  instance?: Record<string, unknown>;
};

function digits(value: unknown): string {
  return String(value ?? '').replace(/\D/g, '');
}

function firstInstance(study: StudyLike | undefined): Record<string, unknown> | undefined {
  return study?.series?.flatMap(series => series.instances || []).find(Boolean);
}

/**
 * DICOM StudyDate (YYYYMMDD) then StudyTime. Missing dates sort last.
 */
export function compareStudiesByNewestFirst(left: StudyLike, right: StudyLike): number {
  const leftInstance = firstInstance(left);
  const rightInstance = firstInstance(right);
  const leftDate = digits(left.StudyDate ?? leftInstance?.StudyDate);
  const rightDate = digits(right.StudyDate ?? rightInstance?.StudyDate);

  if (leftDate && !rightDate) {
    return -1;
  }
  if (!leftDate && rightDate) {
    return 1;
  }
  if (!leftDate && !rightDate) {
    return 0;
  }

  const byDate = rightDate.localeCompare(leftDate);
  if (byDate !== 0) {
    return byDate;
  }

  const leftTime = digits(left.StudyTime ?? leftInstance?.StudyTime).padEnd(6, '0');
  const rightTime = digits(right.StudyTime ?? rightInstance?.StudyTime).padEnd(6, '0');
  return rightTime.localeCompare(leftTime);
}

export function isImageDisplaySet(displaySet: DisplaySetLike | undefined): boolean {
  if (!displaySet || displaySet.unsupported || displaySet.isOverlayDisplaySet) {
    return false;
  }
  return displaySet.numImageFrames !== 0;
}

function seriesNumber(displaySet: DisplaySetLike): number {
  const value = Number(displaySet.SeriesNumber);
  return Number.isFinite(value) ? value : Number.POSITIVE_INFINITY;
}

function resolveIdentity(
  displaySet: DisplaySetLike | undefined,
  study: StudyLike | undefined
): PatientIdentity {
  const fromDisplaySet = getDisplaySetPatientIdentity(displaySet);
  const fromStudy = getStudyPatientIdentity(study);
  return {
    id: fromDisplaySet.id || fromStudy.id,
    name: fromDisplaySet.name || fromStudy.name,
  };
}

/**
 * Newest study of the patient who owns `studyInstanceUID`, plus that study's
 * first image series (lowest SeriesNumber with frames). Other patients omitted.
 */
export function selectPatientNewestStudy<
  TStudy extends StudyLike,
  TDisplaySet extends DisplaySetLike,
>({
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
  const clickedDisplaySet = displaySets.find(
    displaySet => displaySet?.StudyInstanceUID === studyInstanceUID
  );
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

  const patientStudies = studies.filter(study => {
    if (!study?.StudyInstanceUID) {
      return false;
    }
    if (belongsToPatient(getStudyPatientIdentity(study), study.StudyInstanceUID)) {
      return true;
    }
    return displaySets.some(displaySet => {
      if (displaySet.StudyInstanceUID !== study.StudyInstanceUID) {
        return false;
      }
      return belongsToPatient(
        resolveIdentity(displaySet, study),
        displaySet.StudyInstanceUID
      );
    });
  });

  if (!patientStudies.length) {
    if (clickedStudy) {
      return {
        studies: [clickedStudy],
        displaySets: pickFirstImageSeries(
          displaySets.filter(displaySet => displaySet.StudyInstanceUID === studyInstanceUID)
        ),
      };
    }
    return empty;
  }

  const newestStudy = [...patientStudies].sort(compareStudiesByNewestFirst)[0];
  const newestDisplaySets = displaySets.filter(
    displaySet => displaySet.StudyInstanceUID === newestStudy.StudyInstanceUID
  );

  return {
    studies: [newestStudy],
    displaySets: pickFirstImageSeries(newestDisplaySets),
  };
}

function pickFirstImageSeries<TDisplaySet extends DisplaySetLike>(
  displaySets: TDisplaySet[]
): TDisplaySet[] {
  const first = [...displaySets]
    .filter(isImageDisplaySet)
    .sort((left, right) => seriesNumber(left) - seriesNumber(right))[0];
  return first ? [first] : [];
}
