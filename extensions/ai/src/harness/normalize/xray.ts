import type { Fact, Laterality } from '../schema/bundle';
import type { RawInstance } from '../schema/rawInstance';
import type { FactCollector } from './collector';
import { normalizeText } from './text';

/**
 * X-ray specifics: what a radiograph actually means.
 *
 * The rule for every field is a chain — DICOM tag first, then a derivation from
 * other tags, then a heuristic from free text — and the strength of the chain
 * is written into the fact (`tag` / `derived` / `heuristic`). A model is allowed
 * to quote the first two and must hedge the third.
 *
 * Fact keys are scoped by a prefix (`series.1.viewPosition`) because a study
 * routinely has two series — AP and lateral — and each has its own projection.
 */

export interface SeriesContext {
  instances: RawInstance[];
  /** Text that may describe the projection: series description, protocol, study description. */
  descriptorText: string;
  /** Fact key prefix, e.g. `series.1`. */
  prefix: string;
}

export function deriveSeriesFacts(context: SeriesContext, collector: FactCollector): void {
  const { instances, descriptorText, prefix } = context;
  const first = instances[0];
  const tag = (keyword: string) => lookupTag(instances, keyword);
  const key = (name: string) => `${prefix}.${name}`;

  // --- projection ---------------------------------------------------------
  const viewPosition = tag('ViewPosition');

  if (viewPosition) {
    collector.addTag(
      key('viewPosition'),
      normalizeViewPosition(viewPosition.value),
      'ViewPosition',
      viewPosition.tagPath,
      first.sopInstanceUID
    );
  } else {
    const orientation = tag('PatientOrientation');
    const derivedFromOrientation = orientation
      ? viewPositionFromPatientOrientation(orientation.value)
      : undefined;

    if (derivedFromOrientation) {
      collector.addDerived(
        key('viewPosition'),
        derivedFromOrientation,
        'derived:PatientOrientation',
        first.sopInstanceUID
      );
    } else {
      const guessed = guessViewPosition(descriptorText);
      if (guessed) {
        collector.addHeuristic(key('viewPosition'), guessed, 'heuristic:description-text', 0.6);
      }
    }
  }

  // --- laterality ---------------------------------------------------------
  const imageLaterality = tag('ImageLaterality') ?? tag('Laterality');
  const laterality = toLaterality(imageLaterality?.value);

  if (laterality) {
    collector.addTag(
      key('laterality'),
      laterality,
      imageLaterality?.keyword === 'Laterality' ? 'Laterality' : 'ImageLaterality',
      imageLaterality?.tagPath,
      first.sopInstanceUID
    );
  } else {
    const fromView = lateralityFromViewPosition(collector.facts, prefix);
    if (fromView) {
      collector.addDerived(
        key('laterality'),
        fromView,
        'derived:ViewPosition',
        first.sopInstanceUID
      );
    }
  }

  // --- body part ----------------------------------------------------------
  const bodyPart = tag('BodyPartExamined');
  if (bodyPart) {
    collector.addTag(
      key('bodyPart'),
      normalizeBodyPart(bodyPart.value),
      'BodyPartExamined',
      bodyPart.tagPath,
      first.sopInstanceUID
    );
  } else {
    const guessed = guessBodyPart(descriptorText);
    if (guessed) {
      collector.addHeuristic(
        key('bodyPart'),
        guessed.canonical,
        'heuristic:description-text',
        guessed.confidence
      );
    }
  }

  // --- geometry -----------------------------------------------------------
  const rows = tag('Rows');
  const columns = tag('Columns');

  if (rows) {
    collector.addTag(
      key('geometry.rows'),
      Number(rows.value),
      'Rows',
      rows.tagPath,
      first.sopInstanceUID
    );
  }
  if (columns) {
    collector.addTag(
      key('geometry.columns'),
      Number(columns.value),
      'Columns',
      columns.tagPath,
      first.sopInstanceUID
    );
  }

  const pixelSpacingHit = tag('PixelSpacing');
  const imagerSpacingHit = tag('ImagerPixelSpacing');
  const pixelSpacing = asPair(pixelSpacingHit?.value);
  const imagerSpacing = asPair(imagerSpacingHit?.value);

  if (pixelSpacing) {
    collector.addTag(
      key('geometry.pixelSpacingMm'),
      pixelSpacing.join(' x '),
      'PixelSpacing',
      pixelSpacingHit?.tagPath,
      first.sopInstanceUID
    );
  }

  if (imagerSpacing) {
    collector.addTag(
      key('geometry.imagerPixelSpacingMm'),
      imagerSpacing.join(' x '),
      'ImagerPixelSpacing',
      imagerSpacingHit?.tagPath,
      first.sopInstanceUID
    );
  }

  if (!pixelSpacing && imagerSpacing) {
    collector.addDerived(
      key('geometry.pixelSpacingMm'),
      imagerSpacing.join(' x '),
      'derived:ImagerPixelSpacing',
      first.sopInstanceUID
    );
  }

  // --- acquisition --------------------------------------------------------
  addNumericFact(collector, tag('KVP'), key('acquisition.kvp'), first);
  addNumericFact(collector, tag('ExposureTime'), key('acquisition.exposureTimeMs'), first, 'ms');
  addNumericFact(
    collector,
    tag('XRayTubeCurrent'),
    key('acquisition.xrayTubeCurrentMa'),
    first,
    'mA'
  );

  const mas = tag('ExposureInmAs') ?? tag('Exposure');
  if (mas) {
    collector.addTag(
      key('acquisition.exposureMas'),
      Number(mas.value),
      mas.keyword,
      mas.tagPath,
      first.sopInstanceUID
    );
  }

  addTextFact(collector, tag('DetectorType'), key('acquisition.detectorType'), first);
  addNumericFact(
    collector,
    tag('DistanceSourceToDetector'),
    key('acquisition.distanceSourceToDetectorMm'),
    first,
    'mm'
  );
  addNumericFact(
    collector,
    tag('DistanceSourceToPatient'),
    key('acquisition.distanceSourceToPatientMm'),
    first,
    'mm'
  );
  addTextFact(collector, tag('Grid'), key('acquisition.grid'), first);
  addTextFact(collector, tag('FilterType'), key('acquisition.filterType'), first);

  // --- presentation -------------------------------------------------------
  addTextFact(
    collector,
    tag('PhotometricInterpretation'),
    key('presentation.photometricInterpretation'),
    first
  );
  addTextFact(
    collector,
    tag('PresentationLUTShape'),
    key('presentation.presentationLutShape'),
    first
  );
  addTextFact(
    collector,
    tag('PresentationIntentType'),
    key('presentation.presentationIntentType'),
    first
  );
  addTextFact(collector, tag('VOILUTFunction'), key('presentation.voiLutFunction'), first);

  const windowCenter = tag('WindowCenter');
  const windowWidth = tag('WindowWidth');

  if (windowCenter) {
    collector.addTag(
      key('presentation.windowCenter'),
      asNumberList(windowCenter.value).join(', '),
      'WindowCenter',
      windowCenter.tagPath,
      first.sopInstanceUID
    );
  }
  if (windowWidth) {
    collector.addTag(
      key('presentation.windowWidth'),
      asNumberList(windowWidth.value).join(', '),
      'WindowWidth',
      windowWidth.tagPath,
      first.sopInstanceUID
    );
  }

  addNumericFact(collector, tag('RescaleSlope'), key('presentation.rescaleSlope'), first);
  addNumericFact(collector, tag('RescaleIntercept'), key('presentation.rescaleIntercept'), first);

  const burnedIn = tag('BurnedInAnnotation');
  if (burnedIn) {
    addTextFact(collector, burnedIn, key('burnedInAnnotation'), first);
  }

  // --- unknowns -----------------------------------------------------------
  if (!collector.has(key('viewPosition'))) {
    collector.addUnknown(key('viewPosition'), 'absent', [
      'ViewPosition',
      'PatientOrientation',
      'description text',
    ]);
  }

  if (!collector.has(key('laterality')) && requiresLaterality(collector.facts, prefix)) {
    collector.addUnknown(key('laterality'), 'absent', [
      'ImageLaterality',
      'Laterality',
      'ViewPosition',
    ]);
  }

  if (!collector.has(key('bodyPart'))) {
    collector.addUnknown(key('bodyPart'), 'absent', ['BodyPartExamined', 'description text']);
  }

  if (!collector.has(key('geometry.pixelSpacingMm'))) {
    collector.addUnknown(key('geometry.pixelSpacingMm'), 'absent', [
      'PixelSpacing',
      'ImagerPixelSpacing',
    ]);
  }

  if (!collector.has(key('presentation.windowCenter'))) {
    // Not an error: the renderer falls back to a percentile window and records
    // that origin in the image manifest.
    collector.addDerived(
      key('presentation.voiOrigin'),
      'percentile',
      'derived:no WindowCenter/WindowWidth in dataset',
      first.sopInstanceUID
    );
  } else {
    collector.addDerived(
      key('presentation.voiOrigin'),
      'dicom-tag',
      'derived:WindowCenter/WindowWidth present',
      first.sopInstanceUID
    );
  }
}

/**
 * Laterality is only expected where the anatomy is paired; a chest AP has no
 * side and demanding one would produce noise for every such study.
 */
function requiresLaterality(facts: Fact[], prefix: string): boolean {
  const bodyPart = facts.find(fact => fact.key === `${prefix}.bodyPart`)?.value;

  if (typeof bodyPart !== 'string') {
    return false;
  }

  const paired = [
    'SHOULDER',
    'ELBOW',
    'WRIST',
    'HAND',
    'HIP',
    'KNEE',
    'ANKLE',
    'FOOT',
    'FEMUR',
    'HUMERUS',
    'TIBIA',
    'FIBULA',
    'RADIUS',
    'ULNA',
    'BREAST',
  ];

  return paired.includes(bodyPart.toUpperCase());
}

interface TagHit {
  keyword: string;
  value: unknown;
  tagPath?: string;
}

function lookupTag(instances: RawInstance[], keyword: string): TagHit | undefined {
  for (const instance of instances) {
    const value = instance.tags[keyword];

    if (value === undefined || value === null || value === '') {
      continue;
    }

    return { keyword, value, tagPath: instance.tagPaths?.[keyword] };
  }

  return undefined;
}

function addNumericFact(
  collector: FactCollector,
  hit: TagHit | undefined,
  key: string,
  instance: RawInstance,
  unit?: string
): void {
  if (!hit) {
    return;
  }

  const numeric = Number(hit.value);

  if (!Number.isFinite(numeric)) {
    return;
  }

  const value = unit ? `${numeric} ${unit}` : numeric;
  collector.addTag(key, value, hit.keyword, hit.tagPath, instance.sopInstanceUID);
}

function addTextFact(
  collector: FactCollector,
  hit: TagHit | undefined,
  key: string,
  instance: RawInstance
): void {
  if (!hit) {
    return;
  }

  const text = firstText(hit.value);

  if (text) {
    collector.addTag(key, text, hit.keyword, hit.tagPath, instance.sopInstanceUID);
  }
}

export function firstText(value: unknown): string {
  if (Array.isArray(value)) {
    for (const item of value) {
      const text = firstText(item);
      if (text) {
        return text;
      }
    }
    return '';
  }

  if (typeof value === 'string') {
    return normalizeText(value);
  }

  if (typeof value === 'number') {
    return String(value);
  }

  return '';
}

function asNumberList(value: unknown): number[] {
  const source = Array.isArray(value) ? value : [value];

  return source.map(item => Number(firstText(item))).filter(number => Number.isFinite(number));
}

function asPair(value: unknown): [number, number] | undefined {
  if (!Array.isArray(value) || value.length < 2) {
    return undefined;
  }

  const first = Number(value[0]);
  const second = Number(value[1]);

  if (!Number.isFinite(first) || !Number.isFinite(second)) {
    return undefined;
  }

  return [first, second];
}

// --- vocabularies ---------------------------------------------------------

const VIEW_POSITION_ALIASES: Record<string, string> = {
  AP: 'AP',
  'A-P': 'AP',
  ANTEROPOSTERIOR: 'AP',
  PA: 'PA',
  'P-A': 'PA',
  POSTEROANTERIOR: 'PA',
  LL: 'LL',
  'L-L': 'LL',
  RL: 'RL',
  'R-R': 'RL',
  LAT: 'LAT',
  LATERAL: 'LAT',
  OBL: 'OBL',
  OBLIQUE: 'OBL',
  AXIAL: 'AXIAL',
  TANGENTIAL: 'TANGENTIAL',
};

export function normalizeViewPosition(value: unknown): string {
  const text = firstText(value).toUpperCase().replace(/\s+/g, ' ');

  if (!text) {
    return '';
  }

  // "AP OBLIQUE" and "AP OBL" mean the same thing.
  const parts = text.split(' ').map(part => VIEW_POSITION_ALIASES[part] || part);
  return parts.join(' ');
}

/**
 * `PatientOrientation` gives the direction of the image's rows and columns, not
 * the projection name. Only the two unambiguous frontal cases are derived; the
 * rest is left to `unknowns` instead of inventing a projection.
 */
export function viewPositionFromPatientOrientation(value: unknown): string | undefined {
  const text = firstText(value)
    .toUpperCase()
    .replace(/[^A-Z]/g, '');

  if (text.startsWith('A')) {
    return 'AP';
  }

  if (text.startsWith('P')) {
    return 'PA';
  }

  return undefined;
}

const VIEW_TO_LATERALITY: Record<string, Laterality> = {
  RL: 'R',
  'R LATERAL': 'R',
  LL: 'L',
  'L LATERAL': 'L',
};

function lateralityFromViewPosition(facts: Fact[], prefix: string): Laterality {
  const view = facts.find(fact => fact.key === `${prefix}.viewPosition`)?.value;

  if (typeof view !== 'string') {
    return null;
  }

  return VIEW_TO_LATERALITY[view.toUpperCase()] ?? null;
}

export function toLaterality(value: unknown): Laterality {
  const text = firstText(value).toUpperCase();

  if (text === 'R' || text === 'RIGHT' || text === 'ПРАВАЯ' || text === 'ПРАВЫЙ') {
    return 'R';
  }

  if (text === 'L' || text === 'LEFT' || text === 'ЛЕВАЯ' || text === 'ЛЕВЫЙ') {
    return 'L';
  }

  return null;
}

interface BodyPartGuess {
  canonical: string;
  confidence: number;
}

/**
 * A deliberately small dictionary: it covers the regions a plain radiograph is
 * routinely described with, in Russian and English, and nothing else. A miss is
 * better than a wrong hit, because a wrong hit silently removes an `unknown`.
 */
const BODY_PART_DICTIONARY: Array<{ canonical: string; patterns: RegExp[] }> = [
  { canonical: 'CERVICAL SPINE', patterns: [/cervical/i, /шейн/i] },
  {
    canonical: 'THORACIC SPINE',
    patterns: [/thoracic\s*spine/i, /грудн[а-яё]*\s*отдел/iu, /грудн[а-яё]*\s*позвон/iu],
  },
  { canonical: 'LUMBAR SPINE', patterns: [/lumbar/i, /пояснич/i] },
  { canonical: 'SKULL', patterns: [/skull/i, /cranium/i, /череп/i, /головн[а-яё]*\s*мозг/iu] },
  {
    canonical: 'CHEST',
    patterns: [/chest/i, /thorax/i, /огк/i, /грудн[а-яё]*\s*клетк/iu, /легк/i, /лёгк/i],
  },
  { canonical: 'ABDOMEN', patterns: [/abdomen/i, /abdominal/i, /живот/i, /брюшн/i] },
  { canonical: 'PELVIS', patterns: [/pelvi/i, /таз/i] },
  { canonical: 'SHOULDER', patterns: [/shoulder/i, /плеч/i, /плечев/i] },
  { canonical: 'ELBOW', patterns: [/elbow/i, /локт/i] },
  { canonical: 'WRIST', patterns: [/wrist/i, /запяст/i, /лучезапяст/i] },
  { canonical: 'HAND', patterns: [/hand/i, /кист/i] },
  { canonical: 'HIP', patterns: [/hip\b/i, /тазобедр/i] },
  { canonical: 'KNEE', patterns: [/knee/i, /колен/i] },
  { canonical: 'ANKLE', patterns: [/ankle/i, /голеностоп/i] },
  { canonical: 'FOOT', patterns: [/foot\b|feet\b/i, /стоп/i] },
  { canonical: 'BREAST', patterns: [/breast/i, /молочн/i, /мж\b/i] },
];

export function normalizeBodyPart(value: unknown): string {
  const text = firstText(value).toUpperCase();

  if (!text) {
    return '';
  }

  // BodyPartExamined is a DICOM-defined keyword ("CHEST", "ABDOMEN"), but PACS
  // also write free text there ("ГРУДНАЯ КЛЕТКА"). Inside this attribute a
  // dictionary hit can be trusted: the field is by definition a body part.
  const guess = guessBodyPart(text);
  return guess ? guess.canonical : text;
}

/**
 * Same dictionary as `guessBodyPart`, but also returns the fragment that
 * matched, so a metric can quote the evidence instead of asserting a verdict.
 */
export function matchBodyPart(text: string): { canonical: string; evidence: string } | undefined {
  if (!text) {
    return undefined;
  }

  for (const entry of BODY_PART_DICTIONARY) {
    for (const pattern of entry.patterns) {
      const found = pattern.exec(text);

      if (found) {
        return { canonical: entry.canonical, evidence: found[0] };
      }
    }
  }

  return undefined;
}

export function guessBodyPart(text: string): BodyPartGuess | undefined {
  if (!text) {
    return undefined;
  }

  for (const entry of BODY_PART_DICTIONARY) {
    if (entry.patterns.some(pattern => pattern.test(text))) {
      return { canonical: entry.canonical, confidence: 0.75 };
    }
  }

  return undefined;
}

export function guessViewPosition(text: string): string | undefined {
  const upper = text.toUpperCase();

  // Longest first: "AP OBLIQUE" must not be read as "AP".
  const candidates = Object.keys(VIEW_POSITION_ALIASES).sort((a, b) => b.length - a.length);

  for (const candidate of candidates) {
    const pattern = new RegExp(
      `(^|[^A-Z])${candidate.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^A-Z]|$)`
    );

    if (pattern.test(upper)) {
      return VIEW_POSITION_ALIASES[candidate];
    }
  }

  return undefined;
}
