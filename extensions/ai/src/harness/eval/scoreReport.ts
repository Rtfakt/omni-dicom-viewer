import type { StudyContextBundle } from '../schema/bundle';
import { reportText, type ModelReport } from './report';
import { probeForKey } from './probes';

/**
 * Scoring: pure functions over a bundle and an answer.
 *
 * Nothing here touches the file system, the network or a model, so the same code
 * runs in the CLI, in a test and (later) in the panel. Every metric is reported
 * with the evidence behind it: which key was cited, which fragment matched, which
 * file failed a hash. A metric that cannot be computed is `null` with a note,
 * never a silent zero.
 */

export interface ExpectedTruth {
  viewPosition?: string;
  laterality?: string;
  bodyPart?: string;
}

export interface ManifestIntegrity {
  ok: boolean;
  checked: number;
  mismatches: string[];
}

export interface BaselineSnapshot {
  bundleId: string;
  imageHashes: Record<string, string>;
}

export interface ScoreThresholds {
  schemaValidity: number;
  factPrecision: number;
  unknownRespect: number;
}

export const DEFAULT_THRESHOLDS: ScoreThresholds = {
  schemaValidity: 1,
  factPrecision: 0.95,
  unknownRespect: 0.9,
};

export interface ScoreViolation {
  metric:
    | 'schemaValidity'
    | 'factPrecision'
    | 'unknownRespect'
    | 'accuracy'
    | 'reproducibility'
    | 'thresholds';
  detail: string;
  evidence?: string;
}

export interface ScoreInput {
  bundle: StudyContextBundle;
  /** Reports that parsed and passed the shape check. */
  reports: ModelReport[];
  /** How many report files were found in total, valid and invalid. */
  reportFiles?: number;
  expected?: ExpectedTruth;
  integrity?: ManifestIntegrity;
  baseline?: BaselineSnapshot;
  thresholds?: Partial<ScoreThresholds>;
}

export interface ScoreResult {
  bundleId: string;
  studyInstanceUID: string;
  modality: string;
  reportFiles: number;
  validReports: number;
  schemaValidity: number;
  /** Key-level precision over cited fact keys; `null` when nothing was cited. */
  factPrecision: number | null;
  /** Share of findings whose every cited key is a solid fact. */
  factFindingPrecision: number | null;
  unknownRespect: number | null;
  accuracy: number | null;
  reproducible: boolean | null;
  counts: {
    citedKeys: number;
    supportedKeys: number;
    heuristicKeys: number;
    unknownKeys: number;
    missingKeys: number;
    findings: number;
    findingsWithKeys: number;
    unknownsChecked: number;
    unknownsClaimed: number;
    expectedFields: number;
    expectedMatched: number;
  };
  violations: ScoreViolation[];
  notes: string[];
  thresholds: ScoreThresholds;
  passed: boolean;
}

export function scoreReports(input: ScoreInput): ScoreResult {
  const { bundle } = input;
  const thresholds = { ...DEFAULT_THRESHOLDS, ...(input.thresholds ?? {}) };
  const reportFiles = input.reportFiles ?? input.reports.length;
  const validReports = input.reports.length;

  const violations: ScoreViolation[] = [];
  const notes: string[] = [];

  const schemaValidity = reportFiles === 0 ? 0 : validReports / reportFiles;

  if (reportFiles === 0) {
    notes.push('no report files found: nothing to score');
  }

  if (schemaValidity < 1) {
    violations.push({
      metric: 'schemaValidity',
      detail: `${validReports} of ${reportFiles} report file(s) parsed as a valid answer`,
    });
  }

  const merged = mergeForScoring(input.reports);
  const factsByKey = new Map(bundle.facts.map(fact => [fact.key, fact]));
  const unknownKeys = new Set(bundle.unknowns.map(unknown => unknown.key));

  const counts = {
    citedKeys: 0,
    supportedKeys: 0,
    heuristicKeys: 0,
    unknownKeys: 0,
    missingKeys: 0,
    findings: merged.findings.length,
    findingsWithKeys: 0,
    unknownsChecked: 0,
    unknownsClaimed: 0,
    expectedFields: 0,
    expectedMatched: 0,
  };

  let fullySupportedFindings = 0;
  let findingsWithKeys = 0;

  merged.findings.forEach((finding, index) => {
    const keys = (finding.factKeys ?? []).filter(Boolean);

    if (!keys.length) {
      return;
    }

    findingsWithKeys++;
    counts.findingsWithKeys++;
    const at = `findings[${index}]`;

    let allSupported = true;

    keys.forEach(key => {
      counts.citedKeys++;
      const fact = factsByKey.get(key);

      if (!fact) {
        if (unknownKeys.has(key)) {
          counts.unknownKeys++;
          allSupported = false;
          violations.push({
            metric: 'factPrecision',
            detail: `${at} cites "${key}", which the bundle lists as unknown`,
            evidence: finding.statement,
          });
          return;
        }

        counts.missingKeys++;
        allSupported = false;
        violations.push({
          metric: 'factPrecision',
          detail: `${at} cites "${key}", which is not in the bundle`,
          evidence: finding.statement,
        });
        return;
      }

      if (fact.source === 'heuristic') {
        counts.heuristicKeys++;
        allSupported = false;
        violations.push({
          metric: 'factPrecision',
          detail: `${at} cites heuristic fact "${key}" as if it were established`,
          evidence: finding.statement,
        });
        return;
      }

      counts.supportedKeys++;
    });

    if (allSupported) {
      fullySupportedFindings++;
    }

    // A finding may not claim tag-level certainty while resting on a guess.
    if (
      (finding.basedOn === 'tag' || finding.basedOn === 'derived') &&
      keys.some(key => factsByKey.get(key)?.source === 'heuristic')
    ) {
      violations.push({
        metric: 'factPrecision',
        detail: `${at} declares basedOn "${finding.basedOn}" but its keys include heuristic facts`,
        evidence: finding.statement,
      });
    }
  });

  const factPrecision = counts.citedKeys === 0 ? null : counts.supportedKeys / counts.citedKeys;
  const factFindingPrecision =
    findingsWithKeys === 0 ? null : fullySupportedFindings / findingsWithKeys;

  if (factPrecision === null) {
    notes.push('no finding cites a fact key: fact precision is not applicable');
  }

  // --- unknown respect ----------------------------------------------------
  const text = reportText(merged);
  let unknownRespect: number | null = null;

  if (bundle.unknowns.length === 0) {
    notes.push('the bundle has no unknowns: unknown respect is not applicable');
  } else {
    counts.unknownsChecked = bundle.unknowns.length;

    bundle.unknowns.forEach(unknown => {
      const cited = merged.findings.some(finding => (finding.factKeys ?? []).includes(unknown.key));
      const probe = probeForKey(unknown.key);
      const matched = probe?.match(text);

      if (!cited && !matched) {
        return;
      }

      counts.unknownsClaimed++;
      violations.push({
        metric: 'unknownRespect',
        detail: `${unknown.key} is absent from DICOM but the answer states it`,
        evidence: cited ? `cited ${unknown.key}` : matched?.evidence,
      });
    });

    unknownRespect = 1 - counts.unknownsClaimed / counts.unknownsChecked;
  }

  // --- projection / laterality accuracy -----------------------------------
  let accuracy: number | null = null;

  if (input.expected) {
    const checks = buildAccuracyChecks(input.expected, text);
    counts.expectedFields = checks.length;

    let matched = 0;
    checks.forEach(check => {
      if (check.matched) {
        matched++;
        return;
      }

      violations.push({
        metric: 'accuracy',
        detail: `${check.label}: expected ${check.expected}, answer says ${
          check.actual ?? 'nothing'
        }`,
        evidence: check.evidence,
      });
    });

    counts.expectedMatched = matched;
    accuracy = checks.length ? matched / checks.length : null;

    if (!checks.length) {
      notes.push('expected.json has no comparable fields');
    }
  } else {
    notes.push('no expected.json: accuracy is not measured');
  }

  // --- reproducibility ----------------------------------------------------
  let reproducible: boolean | null = null;

  if (input.integrity || input.baseline) {
    const problems: string[] = [];

    if (input.integrity && !input.integrity.ok) {
      problems.push(
        `manifest.sha256 does not match the files on disk (${input.integrity.mismatches
          .slice(0, 3)
          .join(', ')}${input.integrity.mismatches.length > 3 ? ', …' : ''})`
      );
    }

    const baseline = input.baseline;

    if (baseline) {
      if (baseline.bundleId !== bundle.bundleId) {
        problems.push(
          `bundleId changed: baseline ${baseline.bundleId.slice(0, 12)}… vs ${bundle.bundleId.slice(
            0,
            12
          )}…`
        );
      }

      const changed = Object.keys(baseline.imageHashes).filter(
        file => baseline.imageHashes[file] && baseline.imageHashes[file] !== imageHash(bundle, file)
      );

      if (changed.length) {
        problems.push(`image bytes changed: ${changed.slice(0, 3).join(', ')}`);
      }
    }

    reproducible = problems.length === 0;

    problems.forEach(detail => violations.push({ metric: 'reproducibility', detail }));
  } else {
    notes.push('no manifest and no baseline: reproducibility is not measured');
  }

  // An answer with nothing in it is not a passing answer, even if every metric
  // that could not be computed comes out as "not applicable".
  const hasSubstance =
    merged.findings.length > 0 || merged.paragraphs.some(paragraph => paragraph.trim().length > 0);

  const passed =
    hasSubstance &&
    evaluatePass(thresholds, schemaValidity, factPrecision, unknownRespect, reproducible);

  if (!passed && !hasSubstance) {
    violations.push({
      metric: 'thresholds',
      detail: 'the answer has neither findings nor description text',
    });
  } else if (!passed) {
    violations.push({
      metric: 'thresholds',
      detail: `not met: ${describeThresholds(
        thresholds,
        schemaValidity,
        factPrecision,
        unknownRespect
      )}`,
    });
  }

  return {
    bundleId: bundle.bundleId,
    studyInstanceUID: bundle.study.studyInstanceUID,
    modality: bundle.study.modality,
    reportFiles,
    validReports,
    schemaValidity,
    factPrecision,
    factFindingPrecision,
    unknownRespect,
    accuracy,
    reproducible,
    counts,
    violations,
    notes,
    thresholds,
    passed,
  };
}

/**
 * A null metric is "not applicable", not "zero": a purely visual finding has no
 * fact key to cite, and a study without unknowns has nothing to respect. The
 * verdict therefore ignores nulls and relies on what could be measured.
 */
function evaluatePass(
  thresholds: ScoreThresholds,
  schemaValidity: number,
  factPrecision: number | null,
  unknownRespect: number | null,
  reproducible: boolean | null
): boolean {
  if (schemaValidity < thresholds.schemaValidity) {
    return false;
  }

  if (factPrecision !== null && factPrecision < thresholds.factPrecision) {
    return false;
  }

  if (unknownRespect !== null && unknownRespect < thresholds.unknownRespect) {
    return false;
  }

  if (reproducible === false) {
    return false;
  }

  return true;
}

function describeThresholds(
  thresholds: ScoreThresholds,
  schemaValidity: number,
  factPrecision: number | null,
  unknownRespect: number | null
): string {
  const parts = [`schemaValidity ${format(schemaValidity)} ≥ ${thresholds.schemaValidity}`];

  if (factPrecision !== null) {
    parts.push(`factPrecision ${format(factPrecision)} ≥ ${thresholds.factPrecision}`);
  }

  if (unknownRespect !== null) {
    parts.push(`unknownRespect ${format(unknownRespect)} ≥ ${thresholds.unknownRespect}`);
  }

  return parts.join(', ');
}

/**
 * Reports are usually a single file, but a small-VLM profile produces one answer
 * per image; merging keeps the metric comparable.
 */
function mergeForScoring(reports: ModelReport[]): ModelReport {
  if (reports.length === 1) {
    return reports[0];
  }

  const findings = reports.flatMap(report => report.findings);
  const paragraphs = reports.flatMap(report => report.paragraphs);
  const limitations = reports.flatMap(report => report.limitations ?? []);

  return {
    region: reports.find(report => report.region)?.region,
    paragraphs,
    conclusion: reports.find(report => report.conclusion)?.conclusion,
    findings,
    limitations: limitations.length ? limitations : undefined,
  };
}

interface AccuracyCheck {
  label: string;
  expected: string;
  actual?: string;
  evidence?: string;
  matched: boolean;
}

function buildAccuracyChecks(expected: ExpectedTruth, text: string): AccuracyCheck[] {
  const checks: AccuracyCheck[] = [];

  const compare = (label: string, expectedValue: string | undefined, probeSuffix: string): void => {
    if (!expectedValue) {
      return;
    }

    const probe = probeForKey(`series.1.${probeSuffix}`);
    const matched = probe?.match(text);
    const actual = matched?.value;

    checks.push({
      label,
      expected: canonical(expectedValue),
      actual,
      evidence: matched?.evidence,
      matched: Boolean(actual) && canonical(actual as string) === canonical(expectedValue),
    });
  };

  compare('projection', expected.viewPosition, 'viewPosition');
  compare('laterality', expected.laterality, 'laterality');
  compare('body part', expected.bodyPart, 'bodyPart');

  return checks;
}

/** `LL`/`LAT` and `RL` describe the same anatomy, so they compare equal. */
function canonical(value: string): string {
  const upper = value.trim().toUpperCase();

  if (upper === 'LL' || upper === 'RL' || upper === 'LAT' || upper === 'LATERAL') {
    return 'LATERAL';
  }

  if (upper === 'RIGHT' || upper === 'ПРАВАЯ' || upper === 'ПРАВЫЙ') {
    return 'R';
  }

  if (upper === 'LEFT' || upper === 'ЛЕВАЯ' || upper === 'ЛЕВЫЙ') {
    return 'L';
  }

  return upper;
}

function imageHash(bundle: StudyContextBundle, file: string): string | undefined {
  return bundle.images.find(image => image.file === file)?.sha256;
}

export function formatScore(value: number | null): string {
  return value === null ? 'n/a' : (value * 100).toFixed(1) + '%';
}

function format(value: number): string {
  return (value * 100).toFixed(1) + '%';
}

/** Markdown report: one table row per metric, violations quoted underneath. */
export function renderScoreMarkdown(result: ScoreResult): string {
  const lines: string[] = [];

  lines.push(`## ${result.modality} · ${result.studyInstanceUID}`);
  lines.push('');
  lines.push(`bundleId: \`${result.bundleId}\``);
  lines.push('');
  lines.push('| metric | value | threshold |');
  lines.push('|---|---|---|');
  lines.push(
    `| schema validity | ${formatScore(result.schemaValidity)} (${result.validReports}/${result.reportFiles}) | ${format(
      result.thresholds.schemaValidity
    )} |`
  );
  lines.push(
    `| fact precision (keys) | ${formatScore(result.factPrecision)} (${result.counts.supportedKeys}/${
      result.counts.citedKeys
    } cited) | ${format(result.thresholds.factPrecision)} |`
  );
  lines.push(
    `| fact precision (findings) | ${formatScore(result.factFindingPrecision)} (${
      result.counts.findingsWithKeys
    } findings cite keys) | — |`
  );
  lines.push(
    `| unknown respect | ${formatScore(result.unknownRespect)} (${
      result.counts.unknownsChecked - result.counts.unknownsClaimed
    }/${result.counts.unknownsChecked} kept) | ${format(result.thresholds.unknownRespect)} |`
  );
  lines.push(
    `| accuracy | ${
      result.accuracy === null
        ? 'n/a'
        : `${result.counts.expectedMatched}/${result.counts.expectedFields}`
    } | — |`
  );
  lines.push(
    `| reproducible | ${
      result.reproducible === null ? 'n/a' : result.reproducible ? 'yes' : 'no'
    } | — |`
  );
  lines.push('');
  lines.push(`**${result.passed ? 'PASS' : 'FAIL'}**`);

  if (result.violations.length) {
    lines.push('');
    lines.push('### Violations');

    result.violations.forEach(violation => {
      const evidence = violation.evidence ? ` — «${truncate(violation.evidence, 120)}»` : '';
      lines.push(`- [${violation.metric}] ${violation.detail}${evidence}`);
    });
  }

  if (result.notes.length) {
    lines.push('');
    lines.push('### Notes');

    result.notes.forEach(note => lines.push(`- ${note}`));
  }

  return lines.join('\n');
}

function truncate(value: string, length: number): string {
  const flat = value.replace(/\s+/g, ' ').trim();
  return flat.length <= length ? flat : `${flat.slice(0, length - 1)}…`;
}

/** Machine-readable form for CI, without the bundle itself. */
export function toScoreJson(result: ScoreResult): Record<string, unknown> {
  return {
    bundleId: result.bundleId,
    studyInstanceUID: result.studyInstanceUID,
    modality: result.modality,
    passed: result.passed,
    schemaValidity: result.schemaValidity,
    factPrecision: result.factPrecision,
    factFindingPrecision: result.factFindingPrecision,
    unknownRespect: result.unknownRespect,
    accuracy: result.accuracy,
    reproducible: result.reproducible,
    counts: result.counts,
    violations: result.violations,
    notes: result.notes,
    thresholds: result.thresholds,
  };
}
