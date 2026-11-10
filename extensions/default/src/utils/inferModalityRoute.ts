import { DicomMetadataStore } from '@ohif/core';

const CBCT_HINT = /cbct|клкт|cone\s*beam|конусн/i;

/** Plain radiography — every modality that is read as one or two projections. */
const XRAY_MODALITIES = new Set(['CR', 'DX', 'XA', 'RF', 'PX']);

/**
 * Modalities whose study is a volume. A CT with a scout radiograph also contains
 * CR, and routing such a study to the radiography layout would hide the stack.
 */
const VOLUME_MODALITIES = new Set(['CT', 'MR', 'PT']);

type SeriesLike = {
  Modality?: string;
  SeriesDescription?: string;
  instances?: Array<{
    Modality?: string;
    SeriesDescription?: string;
    StudyDescription?: string;
  }>;
};

type StudyLike = {
  StudyDescription?: string;
  series?: SeriesLike[];
};

function textOf(...values: unknown[]): string {
  return values
    .filter(value => value != null && value !== '')
    .map(value => String(value))
    .join(' ');
}

function seriesModality(series: SeriesLike): string {
  return String(series.Modality ?? series.instances?.[0]?.Modality ?? '');
}

export function inferModalityRouteFromStudies(
  studies: Array<StudyLike | undefined | null>
): string {
  let hasMammo = false;
  let hasCbct = false;
  let hasXray = false;
  let hasVolume = false;

  for (const study of studies) {
    if (!study) {
      continue;
    }

    const studyDescription = textOf(
      study.StudyDescription,
      study.series?.[0]?.instances?.[0]?.StudyDescription
    );

    for (const series of study.series || []) {
      const modality = seriesModality(series);
      if (modality === 'MG') {
        hasMammo = true;
        continue;
      }

      if (XRAY_MODALITIES.has(modality)) {
        hasXray = true;
        continue;
      }

      if (VOLUME_MODALITIES.has(modality)) {
        hasVolume = true;
      }

      if (modality !== 'CT') {
        continue;
      }

      const description = textOf(
        studyDescription,
        series.SeriesDescription,
        series.instances?.[0]?.SeriesDescription
      );
      if (CBCT_HINT.test(description)) {
        hasCbct = true;
      }
    }
  }

  if (hasMammo) {
    return 'mammo';
  }
  if (hasCbct) {
    return 'cbct';
  }
  if (hasXray && !hasVolume) {
    return 'xray';
  }
  return 'viewer';
}

export function inferModalityRoute(studyInstanceUIDs: string[]): string {
  return inferModalityRouteFromStudies(
    studyInstanceUIDs.filter(Boolean).map(uid => DicomMetadataStore.getStudy(uid))
  );
}
