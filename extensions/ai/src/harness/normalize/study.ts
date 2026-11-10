import type {
  Fact,
  SeriesAcquisition,
  SeriesDigest,
  SeriesGeometry,
  SeriesPresentation,
  StudyCard,
  Unknown,
} from '../schema/bundle';
import type { RawInstance } from '../schema/rawInstance';
import { createFactCollector } from './collector';
import { parsePersonName } from './pn';
import { deriveSeriesFacts, firstText } from './xray';

/**
 * Assembles the study card and the series digests — the L0/L1 levels of the
 * bundle — from raw instances.
 *
 * Everything that ends up in the card is either copied from a tag or left out;
 * nothing is invented here. The reasoning about projections and body parts
 * lives in `xray.ts`, and the strength of each statement is preserved as a
 * `Fact.source`.
 */

export interface NormalizedStudy {
  study: StudyCard;
  series: SeriesDigest[];
  facts: Fact[];
  unknowns: Unknown[];
}

export function normalizeStudy(instances: RawInstance[]): NormalizedStudy {
  if (!instances.length) {
    throw new Error('normalizeStudy needs at least one instance');
  }

  const collector = createFactCollector();
  const studyUID = instances[0].studyInstanceUID;

  const seriesGroups = groupBySeries(instances);
  const series: SeriesDigest[] = [];

  seriesGroups.forEach((group, index) => {
    const first = group[0];
    const descriptorText = [
      firstText(first.tags.SeriesDescription),
      firstText(first.tags.ProtocolName),
      firstText(first.tags.StudyDescription),
    ]
      .filter(Boolean)
      .join(' ');

    // Each series gets its own key prefix: a study has an AP and a lateral
    // series, and both facts would otherwise collide on `series.viewPosition`.
    const prefix = `series.${index + 1}`;

    deriveSeriesFacts({ instances: group, descriptorText, prefix }, collector);
    series.push(buildSeriesDigest(group, collector.facts, prefix));
  });

  const study = buildStudyCard(instances, studyUID, series.length);

  deriveStudyFacts(study, collector, instances[0]);

  return {
    study,
    series,
    facts: collector.facts,
    unknowns: collector.unknowns,
  };
}

function groupBySeries(instances: RawInstance[]): RawInstance[][] {
  const groups = new Map<string, RawInstance[]>();

  instances.forEach(instance => {
    const key = instance.seriesInstanceUID;
    const list = groups.get(key);

    if (list) {
      list.push(instance);
    } else {
      groups.set(key, [instance]);
    }
  });

  return Array.from(groups.values())
    .map(group => group.slice().sort(compareInstances))
    .sort((a, b) => compareSeries(a[0], b[0]));
}

function compareInstances(a: RawInstance, b: RawInstance): number {
  const seriesA = a.seriesNumber ?? Number.MAX_SAFE_INTEGER;
  const seriesB = b.seriesNumber ?? Number.MAX_SAFE_INTEGER;

  if (seriesA !== seriesB) {
    return seriesA - seriesB;
  }

  const instanceA = a.instanceNumber ?? Number.MAX_SAFE_INTEGER;
  const instanceB = b.instanceNumber ?? Number.MAX_SAFE_INTEGER;

  if (instanceA !== instanceB) {
    return instanceA - instanceB;
  }

  return a.sopInstanceUID.localeCompare(b.sopInstanceUID);
}

function compareSeries(a: RawInstance, b: RawInstance): number {
  const numberA = a.seriesNumber ?? Number.MAX_SAFE_INTEGER;
  const numberB = b.seriesNumber ?? Number.MAX_SAFE_INTEGER;

  if (numberA !== numberB) {
    return numberA - numberB;
  }

  return a.seriesInstanceUID.localeCompare(b.seriesInstanceUID);
}

function buildSeriesDigest(group: RawInstance[], facts: Fact[], prefix: string): SeriesDigest {
  const first = group[0];
  const factValue = (name: string): string | undefined => {
    const fact = facts.find(item => item.key === `${prefix}.${name}`);
    return fact && typeof fact.value === 'string' ? fact.value : undefined;
  };

  const geometry: SeriesGeometry = {
    rows: Number(first.tags.Rows ?? 0),
    columns: Number(first.tags.Columns ?? 0),
    pixelSpacingMm: asSpacing(first.tags.PixelSpacing),
    imagerPixelSpacingMm: asSpacing(first.tags.ImagerPixelSpacing),
  };

  const sliceThickness = Number(first.tags.SliceThickness);
  if (Number.isFinite(sliceThickness) && sliceThickness > 0) {
    geometry.sliceThicknessMm = sliceThickness;
  }

  const acquisition: SeriesAcquisition = {};

  assignNumber(acquisition, 'kvp', first.tags.KVP);
  assignNumber(acquisition, 'exposureTimeMs', first.tags.ExposureTime);
  assignNumber(acquisition, 'xrayTubeCurrentMa', first.tags.XRayTubeCurrent);
  assignNumber(acquisition, 'exposureMas', first.tags.ExposureInmAs ?? first.tags.Exposure);
  assignNumber(acquisition, 'distanceSourceToDetectorMm', first.tags.DistanceSourceToDetector);
  assignNumber(acquisition, 'distanceSourceToPatientMm', first.tags.DistanceSourceToPatient);

  const detectorType = firstText(first.tags.DetectorType);
  if (detectorType) {
    acquisition.detectorType = detectorType;
  }

  const grid = firstText(first.tags.Grid);
  if (grid) {
    acquisition.grid = grid;
  }

  const filterType = firstText(first.tags.FilterType);
  if (filterType) {
    acquisition.filterType = filterType;
  }

  const focalSpots = asNumbers(first.tags.FocalSpots);
  if (focalSpots.length) {
    acquisition.focalSpotsMm = focalSpots;
  }

  const presentation: SeriesPresentation = {};
  const photometric = firstText(first.tags.PhotometricInterpretation);
  if (photometric) {
    presentation.photometricInterpretation = photometric;
  }
  const lutShape = firstText(first.tags.PresentationLUTShape);
  if (lutShape) {
    presentation.presentationLutShape = lutShape;
  }
  const intent = firstText(first.tags.PresentationIntentType);
  if (intent) {
    presentation.presentationIntentType = intent;
  }
  const voiFunction = firstText(first.tags.VOILUTFunction);
  if (voiFunction) {
    presentation.voiLutFunction = voiFunction;
  }

  const windowCenter = first.tags.WindowCenter;
  if (windowCenter !== undefined) {
    presentation.windowCenter = Array.isArray(windowCenter)
      ? asNumbers(windowCenter)
      : Number(windowCenter);
  }

  const windowWidth = first.tags.WindowWidth;
  if (windowWidth !== undefined) {
    presentation.windowWidth = Array.isArray(windowWidth)
      ? asNumbers(windowWidth)
      : Number(windowWidth);
  }

  assignNumber(presentation, 'rescaleSlope', first.tags.RescaleSlope);
  assignNumber(presentation, 'rescaleIntercept', first.tags.RescaleIntercept);

  const laterality = factValue('laterality');
  const frameCount = group.reduce(
    (sum, instance) => sum + Math.max(1, instance.numberOfFrames || 1),
    0
  );

  const digest: SeriesDigest = {
    seriesInstanceUID: first.seriesInstanceUID,
    modality: firstText(first.tags.Modality) || first.modality,
    laterality: laterality === 'R' || laterality === 'L' ? laterality : null,
    instanceCount: group.length,
    frameCount,
    instanceUIDs: group.map(instance => instance.sopInstanceUID),
    geometry,
    acquisition,
    presentation,
  };

  if (typeof first.seriesNumber === 'number') {
    digest.seriesNumber = first.seriesNumber;
  }

  const description = firstText(first.tags.SeriesDescription);
  if (description) {
    digest.description = description;
  }

  const protocolName = firstText(first.tags.ProtocolName);
  if (protocolName) {
    digest.protocolName = protocolName;
  }

  const bodyPart = factValue('bodyPart');
  if (bodyPart) {
    digest.bodyPart = bodyPart;
  }

  const viewPosition = factValue('viewPosition');
  if (viewPosition) {
    digest.viewPosition = viewPosition;
  }

  const frameOfReferenceUID =
    first.frameOfReferenceUID || firstText(first.tags.FrameOfReferenceUID);
  if (frameOfReferenceUID) {
    digest.frameOfReferenceUID = frameOfReferenceUID;
  }

  return digest;
}

function buildStudyCard(
  instances: RawInstance[],
  studyUID: string,
  seriesCount: number
): StudyCard {
  const first = instances[0];
  const modalities = unique(
    instances
      .map(instance => firstText(instance.tags.Modality) || instance.modality)
      .filter(Boolean)
  ).sort();

  const patientName = parsePersonName(first.tags.PatientName);
  const patientId = firstText(first.tags.PatientID);
  const birthDate = firstText(first.tags.PatientBirthDate);

  const studyDate = formatDicomDate(firstText(first.tags.StudyDate));
  const studyTime = formatDicomTime(firstText(first.tags.StudyTime));

  const card: StudyCard = {
    studyInstanceUID: studyUID,
    modality: modalities[0] || first.modality,
    modalities,
    seriesCount,
    instanceCount: instances.length,
    equipment: {},
  };

  const patient: StudyCard['patient'] = {};

  if (patientId) {
    patient.id = patientId;
  }
  if (patientName?.formatted) {
    patient.name = patientName.formatted;
  }
  if (birthDate) {
    patient.birthDate = formatDicomDate(birthDate);
  }

  const sex = firstText(first.tags.PatientSex);
  if (sex) {
    patient.sex = sex;
  }

  if (Object.keys(patient).length) {
    card.patient = patient;
  }

  if (studyDate) {
    card.studyDate = studyDate;
  }
  if (studyTime) {
    card.studyTime = studyTime;
  }

  const description = firstText(first.tags.StudyDescription);
  if (description) {
    card.description = description;
  }

  const accession = firstText(first.tags.AccessionNumber);
  if (accession) {
    card.accessionNumber = accession;
  }

  const referring = parsePersonName(first.tags.ReferringPhysicianName);
  if (referring?.formatted) {
    card.referringPhysician = referring.formatted;
  }

  const institution = firstText(first.tags.InstitutionName);
  if (institution) {
    card.institution = institution;
  }

  const manufacturer = firstText(first.tags.Manufacturer);
  if (manufacturer) {
    card.equipment.manufacturer = manufacturer;
  }

  const model = firstText(first.tags.ManufacturerModelName);
  if (model) {
    card.equipment.model = model;
  }

  const station = firstText(first.tags.StationName);
  if (station) {
    card.equipment.stationName = station;
  }

  const softwareVersions = firstText(first.tags.SoftwareVersions);
  if (softwareVersions) {
    card.equipment.softwareVersions = softwareVersions;
  }

  return card;
}

function deriveStudyFacts(
  study: StudyCard,
  collector: ReturnType<typeof createFactCollector>,
  first: RawInstance
): void {
  collector.addDerived('study.modality', study.modality, 'derived:series modalities');
  collector.addDerived('study.seriesCount', study.seriesCount, 'derived:series count');
  collector.addDerived('study.instanceCount', study.instanceCount, 'derived:instance count');

  if (study.studyDate) {
    collector.addTag(
      'study.date',
      study.studyDate,
      'StudyDate',
      first.tagPaths?.StudyDate,
      first.sopInstanceUID
    );
  } else {
    collector.addUnknown('study.date', 'absent', ['StudyDate']);
  }

  if (study.description) {
    collector.addTag(
      'study.description',
      study.description,
      'StudyDescription',
      first.tagPaths?.StudyDescription,
      first.sopInstanceUID
    );
  }

  if (study.equipment.manufacturer) {
    collector.addTag(
      'study.equipment.manufacturer',
      study.equipment.manufacturer,
      'Manufacturer',
      first.tagPaths?.Manufacturer,
      first.sopInstanceUID
    );
  }

  if (study.equipment.model) {
    collector.addTag(
      'study.equipment.model',
      study.equipment.model,
      'ManufacturerModelName',
      first.tagPaths?.ManufacturerModelName,
      first.sopInstanceUID
    );
  }
}

export function formatDicomDate(value: string): string {
  const digits = value.replace(/[^0-9]/g, '');

  if (digits.length !== 8) {
    return value;
  }

  return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`;
}

export function formatDicomTime(value: string): string {
  const digits = value.replace(/[^0-9.]/g, '');

  if (digits.length < 4) {
    return value;
  }

  const hours = digits.slice(0, 2);
  const minutes = digits.slice(2, 4);
  const seconds = digits.slice(4, 6) || '00';

  return `${hours}:${minutes}:${seconds}`;
}

function asSpacing(value: unknown): [number, number] | null {
  if (!Array.isArray(value) || value.length < 2) {
    return null;
  }

  const first = Number(value[0]);
  const second = Number(value[1]);

  return Number.isFinite(first) && Number.isFinite(second) ? [first, second] : null;
}

function asNumbers(value: unknown): number[] {
  const list = Array.isArray(value) ? value : [value];

  return list.map(item => Number(item)).filter(number => Number.isFinite(number));
}

/**
 * Sets a numeric member only when the tag holds a finite number. Typed by key
 * so a typo in a property name is a compile error rather than a silent field.
 */
function assignNumber<T extends object, K extends keyof T>(
  target: T,
  key: K,
  value: unknown
): void {
  if (value === undefined || value === null || value === '') {
    return;
  }

  const numeric = Number(Array.isArray(value) ? value[0] : value);

  if (Number.isFinite(numeric)) {
    (target as Record<keyof T, number>)[key] = numeric;
  }
}

function unique(values: string[]): string[] {
  return Array.from(new Set(values));
}
