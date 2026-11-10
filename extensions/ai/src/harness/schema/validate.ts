import type { StudyContextBundle } from './bundle';
import { BUNDLE_SCHEMA_VERSION } from './bundle';

export interface ValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

const HEX_64 = /^[0-9a-f]{64}$/;
const FACT_SOURCES = new Set(['tag', 'derived', 'heuristic']);
const UNKNOWN_REASONS = new Set(['absent', 'empty', 'ambiguous', 'private-tag', 'unsupported-vr']);

/**
 * Hand-written validator: no schema library, so the check has no dependency
 * and can run in the browser panel as cheaply as in the CLI.
 *
 * It validates the contract, not the clinical meaning: that a value is
 * traceable and complete enough for a model.
 */
export function validateBundle(input: unknown): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  const bundle = input as StudyContextBundle;

  if (!bundle || typeof bundle !== 'object') {
    return { valid: false, errors: ['bundle is not an object'], warnings };
  }

  if (bundle.schemaVersion !== BUNDLE_SCHEMA_VERSION) {
    errors.push(
      `schemaVersion must be "${BUNDLE_SCHEMA_VERSION}", got ${JSON.stringify(bundle.schemaVersion)}`
    );
  }

  if (!HEX_64.test(String(bundle.bundleId || ''))) {
    errors.push('bundleId must be a 64-character hex sha256');
  }

  if (!bundle.generatedAt || Number.isNaN(Date.parse(bundle.generatedAt))) {
    errors.push('generatedAt must be an ISO date-time');
  }

  validateScope(bundle, errors);
  validatePrivacy(bundle, errors);
  validateStudy(bundle, errors);
  validateSeries(bundle, errors);
  validateImages(bundle, errors, warnings);
  validateAnnotations(bundle, errors);
  validateFacts(bundle, errors, warnings);
  validateUnknowns(bundle, errors, warnings);

  return { valid: errors.length === 0, errors, warnings };
}

function validateScope(bundle: StudyContextBundle, errors: string[]): void {
  const scope = bundle.scope;

  if (!scope || typeof scope !== 'object') {
    errors.push('scope is required');
    return;
  }

  if (scope.level !== 'study') {
    errors.push('scope.level must be "study" in v1');
  }

  if (scope.seriesSelection !== 'all') {
    errors.push('scope.seriesSelection must be "all" in v1');
  }

  if (scope.frameSelection !== 'all' && scope.frameSelection !== 'subset') {
    errors.push('scope.frameSelection must be "all" or "subset"');
    return;
  }

  if (scope.frameSelection === 'subset') {
    // A subset is only meaningful when it says which instances it kept and why;
    // otherwise a partial bundle is indistinguishable from a complete one.
    const policy = scope.selectionPolicy;

    if (!policy) {
      errors.push('scope.frameSelection "subset" requires selectionPolicy');
      return;
    }

    if (
      !Array.isArray(policy.selectedSopInstanceUIDs) ||
      policy.selectedSopInstanceUIDs.length === 0
    ) {
      errors.push('scope.selectionPolicy.selectedSopInstanceUIDs must be a non-empty array');
    }

    if (!policy.reason) {
      errors.push('scope.selectionPolicy.reason is required');
    }

    if (!['sequential', 'spacing', 'roi', 'view'].includes(policy.kind)) {
      errors.push('scope.selectionPolicy.kind must be sequential, spacing, roi or view');
    }

    const listed = new Set(policy.selectedSopInstanceUIDs ?? []);
    const available = new Set<string>();

    (bundle.series ?? []).forEach(series => {
      (series.instanceUIDs ?? []).forEach(uid => available.add(uid));
    });

    listed.forEach(uid => {
      if (!available.has(uid)) {
        errors.push(`scope.selectionPolicy lists "${uid}", which is not in any series`);
      }
    });

    if (bundle.images.length === 0) {
      errors.push('scope.frameSelection "subset" requires rendered images');
    }
  }
}

function validatePrivacy(bundle: StudyContextBundle, errors: string[]): void {
  const privacy = bundle.privacy;

  if (!privacy || typeof privacy !== 'object') {
    errors.push('privacy report is required');
    return;
  }

  if (!['basic', 'clean-pixel', 'none'].includes(privacy.profile)) {
    errors.push('privacy.profile must be basic, clean-pixel or none');
  }

  ['removedTags', 'emptiedTags', 'privateTagsRemoved'].forEach(key => {
    const value = (privacy as unknown as Record<string, unknown>)[key];
    if (typeof value !== 'number' || value < 0) {
      errors.push(`privacy.${key} must be a non-negative number`);
    }
  });

  if (typeof privacy.uidsRemapped !== 'boolean') {
    errors.push('privacy.uidsRemapped must be a boolean');
  }

  if (!['no', 'yes', 'not-declared'].includes(privacy.burnedInAnnotation)) {
    errors.push('privacy.burnedInAnnotation must be no, yes or not-declared');
  }

  if (privacy.burnedInAnnotation === 'yes' && privacy.overrides.length === 0) {
    errors.push(
      'privacy.burnedInAnnotation is "yes" but no override is recorded: burned-in images must not be exported silently'
    );
  }
}

function validateStudy(bundle: StudyContextBundle, errors: string[]): void {
  const study = bundle.study;

  if (!study || typeof study !== 'object') {
    errors.push('study is required');
    return;
  }

  if (!study.studyInstanceUID) {
    errors.push('study.studyInstanceUID is required');
  }

  if (!study.modality) {
    errors.push('study.modality is required');
  }

  if (typeof study.seriesCount !== 'number') {
    errors.push('study.seriesCount must be a number');
  }

  if (!Array.isArray(bundle.series)) {
    errors.push('series must be an array');
    return;
  }

  if (typeof study.seriesCount === 'number' && study.seriesCount !== bundle.series.length) {
    errors.push(
      `study.seriesCount (${study.seriesCount}) does not match series.length (${bundle.series.length})`
    );
  }

  if (typeof study.instanceCount === 'number') {
    const summed = bundle.series.reduce(
      (sum, series) => sum + (Array.isArray(series.instanceUIDs) ? series.instanceUIDs.length : 0),
      0
    );

    if (summed !== study.instanceCount) {
      errors.push(
        `study.instanceCount (${study.instanceCount}) does not match instances in series (${summed})`
      );
    }
  }
}

function validateSeries(bundle: StudyContextBundle, errors: string[]): void {
  if (!Array.isArray(bundle.series)) {
    return;
  }

  const seen = new Set<string>();

  bundle.series.forEach((series, index) => {
    const at = `series[${index}]`;

    if (!series || typeof series !== 'object') {
      errors.push(`${at} is not an object`);
      return;
    }

    if (!series.seriesInstanceUID) {
      errors.push(`${at}.seriesInstanceUID is required`);
    } else if (seen.has(series.seriesInstanceUID)) {
      errors.push(`${at}.seriesInstanceUID is duplicated`);
    } else {
      seen.add(series.seriesInstanceUID);
    }

    if (!series.modality) {
      errors.push(`${at}.modality is required`);
    }

    if (!Array.isArray(series.instanceUIDs) || series.instanceUIDs.length === 0) {
      errors.push(`${at}.instanceUIDs must be a non-empty array`);
    }

    if (series.laterality !== null && series.laterality !== 'R' && series.laterality !== 'L') {
      errors.push(`${at}.laterality must be "R", "L" or null`);
    }

    if (!series.geometry || typeof series.geometry.rows !== 'number') {
      errors.push(`${at}.geometry.rows is required`);
    }

    if (typeof series.frameCount !== 'number' || series.frameCount < 1) {
      errors.push(`${at}.frameCount must be at least 1`);
    }
  });
}

function validateImages(bundle: StudyContextBundle, errors: string[], warnings: string[]): void {
  if (!Array.isArray(bundle.images)) {
    errors.push('images must be an array');
    return;
  }

  const seriesIds = new Set(bundle.series.map(series => series.seriesInstanceUID));
  const renderIds = new Set<string>();

  bundle.images.forEach((image, index) => {
    const at = `images[${index}]`;

    if (!image || typeof image !== 'object') {
      errors.push(`${at} is not an object`);
      return;
    }

    if (!image.renderId) {
      errors.push(`${at}.renderId is required`);
    } else if (renderIds.has(image.renderId)) {
      errors.push(`${at}.renderId (${image.renderId}) is duplicated`);
    } else {
      renderIds.add(image.renderId);
    }

    if (!HEX_64.test(String(image.sha256 || ''))) {
      errors.push(`${at}.sha256 must be a 64-character hex sha256`);
    }

    if (!(image.width > 0) || !(image.height > 0)) {
      errors.push(`${at}.width/height must be positive`);
    }

    if (image.seriesInstanceUID && !seriesIds.has(image.seriesInstanceUID)) {
      errors.push(`${at}.seriesInstanceUID does not match any series`);
    }

    if (image.rendering) {
      if (!(image.rendering.voi?.windowWidth > 0)) {
        errors.push(`${at}.rendering.voi.windowWidth must be positive`);
      }
      if (image.rendering.bitDepth !== 8) {
        errors.push(`${at}.rendering.bitDepth must be 8`);
      }
    }
  });

  if (bundle.images.length === 0) {
    warnings.push('images[] is empty: the bundle describes a study without pixels');
  }
}

function validateAnnotations(bundle: StudyContextBundle, errors: string[]): void {
  const annotations = bundle.annotations;

  if (!annotations || !Array.isArray(annotations.measurements)) {
    errors.push('annotations.measurements must be an array');
    return;
  }

  annotations.measurements.forEach((measurement, index) => {
    const at = `annotations.measurements[${index}]`;

    if (!measurement.uid) {
      errors.push(`${at}.uid is required`);
    }

    if (
      !Array.isArray(measurement.pointsPixels) ||
      measurement.pointsPixels.some(
        point =>
          !Array.isArray(point) || point.length !== 2 || point.some(v => typeof v !== 'number')
      )
    ) {
      errors.push(`${at}.pointsPixels must be an array of [x, y] numbers`);
    }
  });
}

function validateFacts(bundle: StudyContextBundle, errors: string[], warnings: string[]): void {
  if (!Array.isArray(bundle.facts)) {
    errors.push('facts must be an array');
    return;
  }

  const keys = new Set<string>();

  bundle.facts.forEach((fact, index) => {
    const at = `facts[${index}]`;

    if (!fact || typeof fact !== 'object') {
      errors.push(`${at} is not an object`);
      return;
    }

    if (!fact.key) {
      errors.push(`${at}.key is required`);
    } else {
      keys.add(fact.key);
    }

    if (!FACT_SOURCES.has(fact.source)) {
      errors.push(`${at}.source must be tag, derived or heuristic`);
    }

    if (!fact.from) {
      errors.push(`${at}.from is required (DICOM keyword or formula)`);
    }

    if (fact.source === 'tag' && !fact.tagPath) {
      warnings.push(`${at}.tagPath is missing for a tag-sourced fact`);
    }

    if (fact.source === 'heuristic') {
      if (typeof fact.confidence !== 'number' || fact.confidence < 0 || fact.confidence > 1) {
        errors.push(`${at}.confidence must be 0..1 for heuristic facts`);
      }
    } else if (fact.confidence !== undefined) {
      warnings.push(`${at}.confidence is only meaningful for heuristic facts`);
    }

    if (fact.value === undefined) {
      errors.push(`${at}.value must be set (use null with an Unknown instead)`);
    }
  });

  // A gap that is both "unknown" and "known" is contradictory.
  if (Array.isArray(bundle.unknowns)) {
    bundle.unknowns.forEach(unknown => {
      if (keys.has(unknown.key)) {
        errors.push(`unknowns contains "${unknown.key}" but facts also define it`);
      }
    });
  }
}

function validateUnknowns(bundle: StudyContextBundle, errors: string[], warnings: string[]): void {
  if (!Array.isArray(bundle.unknowns)) {
    errors.push('unknowns must be an array');
    return;
  }

  bundle.unknowns.forEach((unknown, index) => {
    const at = `unknowns[${index}]`;

    if (!unknown || typeof unknown !== 'object') {
      errors.push(`${at} is not an object`);
      return;
    }

    if (!unknown.key) {
      errors.push(`${at}.key is required`);
    }

    if (!UNKNOWN_REASONS.has(unknown.reason)) {
      errors.push(`${at}.reason is not a known reason`);
    }

    if (typeof unknown.mustNotGuess !== 'boolean') {
      errors.push(`${at}.mustNotGuess must be a boolean`);
    }
  });

  if (bundle.facts.length === 0 && bundle.unknowns.length === 0) {
    warnings.push('bundle has neither facts nor unknowns: nothing was extracted');
  }
}
