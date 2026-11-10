/**
 * The answer a model is asked for, and the checks its shape must pass.
 *
 * The schema mirrors the one the prompt requests (see `prompt/compilePrompt.ts`):
 * a report sheet region, description paragraphs, a conclusion, findings that
 * cite fact keys, and an explicit list of limitations. Keeping the parser and
 * the prompt schema in one place is what makes scoring possible at all.
 */

export type FindingConfidence = 'high' | 'medium' | 'low';
export type FindingBasis = 'tag' | 'derived' | 'heuristic' | 'image';

export interface ModelFinding {
  statement: string;
  /** Keys from `bundle.facts`; empty (or absent) for purely visual findings. */
  factKeys?: string[];
  confidence?: FindingConfidence;
  basedOn?: FindingBasis;
}

export interface ModelReport {
  region?: string;
  paragraphs: string[];
  conclusion?: string;
  findings: ModelFinding[];
  limitations?: string[];
}

export interface ReportValidation {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

const CONFIDENCES = new Set<FindingConfidence>(['high', 'medium', 'low']);
const BASES = new Set<FindingBasis>(['tag', 'derived', 'heuristic', 'image']);

/**
 * Validates the answer shape only. Whether the statements are *true* is decided
 * by the metrics, not here: shape errors are a model failure, factual errors are
 * a content failure, and mixing them would hide both.
 */
export function validateModelReport(input: unknown): ReportValidation {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { valid: false, errors: ['report is not a JSON object'], warnings };
  }

  const report = input as Record<string, unknown>;

  if (report.region !== undefined && typeof report.region !== 'string') {
    errors.push('region must be a string');
  }

  if (!Array.isArray(report.paragraphs)) {
    errors.push('paragraphs must be an array of strings');
  } else if (report.paragraphs.some(paragraph => typeof paragraph !== 'string')) {
    errors.push('paragraphs must contain only strings');
  }

  if (report.conclusion !== undefined && typeof report.conclusion !== 'string') {
    errors.push('conclusion must be a string');
  }

  if (!Array.isArray(report.findings)) {
    errors.push('findings must be an array');
  } else {
    report.findings.forEach((finding, index) => {
      const at = `findings[${index}]`;

      if (!finding || typeof finding !== 'object') {
        errors.push(`${at} must be an object`);
        return;
      }

      const item = finding as Record<string, unknown>;

      if (typeof item.statement !== 'string' || !item.statement.trim()) {
        errors.push(`${at}.statement must be a non-empty string`);
      }

      if (item.factKeys !== undefined) {
        if (!Array.isArray(item.factKeys) || item.factKeys.some(key => typeof key !== 'string')) {
          errors.push(`${at}.factKeys must be an array of strings`);
        }
      }

      if (item.confidence !== undefined && !CONFIDENCES.has(item.confidence as FindingConfidence)) {
        errors.push(`${at}.confidence must be high, medium or low`);
      }

      if (item.basedOn !== undefined && !BASES.has(item.basedOn as FindingBasis)) {
        errors.push(`${at}.basedOn must be tag, derived, heuristic or image`);
      }

      if (item.basedOn === 'tag' && !Array.isArray(item.factKeys)) {
        warnings.push(`${at} claims basedOn "tag" without factKeys`);
      }
    });
  }

  if (report.limitations !== undefined) {
    if (
      !Array.isArray(report.limitations) ||
      report.limitations.some(item => typeof item !== 'string')
    ) {
      errors.push('limitations must be an array of strings');
    }
  }

  const hasContent =
    (typeof report.region === 'string' && report.region.trim()) ||
    (Array.isArray(report.paragraphs) && report.paragraphs.some(p => String(p).trim())) ||
    (Array.isArray(report.findings) && report.findings.length > 0);

  if (!hasContent) {
    warnings.push('report has no region, no paragraphs and no findings');
  }

  return { valid: errors.length === 0, errors, warnings };
}

/**
 * Parses a report from a string, accepting the shapes a model actually produces:
 * raw JSON, JSON inside a ```json fence, or JSON with prose around it.
 */
export function parseModelReport(text: string): { report?: ModelReport; error?: string } {
  if (!text || !text.trim()) {
    return { error: 'report is empty' };
  }

  const candidates = [text.trim(), stripFence(text), extractObject(text)];

  for (const candidate of candidates) {
    if (!candidate) {
      continue;
    }

    try {
      const parsed = JSON.parse(candidate);
      return { report: normalizeReport(parsed) };
    } catch (error) {
      // Try the next candidate.
    }
  }

  return { error: 'no JSON object found in the report' };
}

function stripFence(text: string): string | undefined {
  const match = /```(?:json)?\s*([\s\S]*?)```/.exec(text);
  return match?.[1]?.trim();
}

/** Finds the outermost balanced `{...}` block, ignoring braces inside strings. */
function extractObject(text: string): string | undefined {
  const start = text.indexOf('{');

  if (start === -1) {
    return undefined;
  }

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let index = start; index < text.length; index++) {
    const char = text[index];

    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (char === '\\') {
        escaped = true;
      } else if (char === '"') {
        inString = false;
      }
      continue;
    }

    if (char === '"') {
      inString = true;
    } else if (char === '{') {
      depth++;
    } else if (char === '}') {
      depth--;

      if (depth === 0) {
        return text.slice(start, index + 1);
      }
    }
  }

  return undefined;
}

function normalizeReport(value: unknown): ModelReport {
  const source = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;

  return {
    region: typeof source.region === 'string' ? source.region : undefined,
    paragraphs: Array.isArray(source.paragraphs)
      ? source.paragraphs.filter((item): item is string => typeof item === 'string')
      : [],
    conclusion: typeof source.conclusion === 'string' ? source.conclusion : undefined,
    findings: Array.isArray(source.findings)
      ? source.findings
          .filter(
            (item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object'
          )
          .map(finding => ({
            statement: typeof finding.statement === 'string' ? finding.statement : '',
            factKeys: Array.isArray(finding.factKeys)
              ? finding.factKeys.filter((key): key is string => typeof key === 'string')
              : undefined,
            confidence: CONFIDENCES.has(finding.confidence as FindingConfidence)
              ? (finding.confidence as FindingConfidence)
              : undefined,
            basedOn: BASES.has(finding.basedOn as FindingBasis)
              ? (finding.basedOn as FindingBasis)
              : undefined,
          }))
      : [],
    limitations: Array.isArray(source.limitations)
      ? source.limitations.filter((item): item is string => typeof item === 'string')
      : undefined,
  };
}

/**
 * Merges `report.partN.json` answers into one report.
 *
 * When a profile allows a single image per request, the harness emits one prompt
 * per image; each answer describes one projection. Merging them keeps the metric
 * comparable to a single-request run.
 */
export function mergeReportParts(parts: ModelReport[]): ModelReport {
  const valid = parts.filter(Boolean);

  if (!valid.length) {
    return { paragraphs: [], findings: [] };
  }

  if (valid.length === 1) {
    return valid[0];
  }

  const seen = new Set<string>();
  const findings: ModelFinding[] = [];
  const paragraphs: string[] = [];
  const limitations: string[] = [];
  let region: string | undefined;
  let conclusion: string | undefined;

  valid.forEach(part => {
    if (!region && part.region?.trim()) {
      region = part.region;
    }

    part.paragraphs.forEach(paragraph => {
      if (paragraph.trim()) {
        paragraphs.push(paragraph);
      }
    });

    part.findings.forEach(finding => {
      const key = finding.statement.trim().toLowerCase();

      if (key && seen.has(key)) {
        return;
      }

      if (key) {
        seen.add(key);
      }

      findings.push(finding);
    });

    (part.limitations ?? []).forEach(limitation => {
      if (!limitations.includes(limitation)) {
        limitations.push(limitation);
      }
    });

    if (!conclusion && part.conclusion?.trim()) {
      conclusion = part.conclusion;
    }
  });

  return {
    region,
    paragraphs,
    conclusion,
    findings,
    limitations: limitations.length ? limitations : undefined,
  };
}

/** All the prose of a report in one string, for text probes. */
export function reportText(report: ModelReport): string {
  return [
    report.region ?? '',
    ...report.paragraphs,
    report.conclusion ?? '',
    ...report.findings.map(finding => finding.statement),
    ...(report.limitations ?? []),
  ]
    .filter(Boolean)
    .join('\n');
}
