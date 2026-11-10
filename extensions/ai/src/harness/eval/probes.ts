import { matchBodyPart } from '../normalize/xray';

/**
 * Text probes: how to tell whether an answer states something DICOM did not.
 *
 * Two metrics rely on them:
 * - `unknownRespect` — did the model fill in a value that `unknowns` forbids?
 * - `lateralityProjectionAccuracy` — does the stated projection/side match the
 *   expected one?
 *
 * A probe is deliberately conservative. A miss keeps the metric honest; a false
 * positive would blame the model for a statement it did not make.
 */

export interface ProbeMatch {
  /** What the text appears to claim, in canonical form. */
  value: string;
  /** The fragment that matched, for the report. */
  evidence: string;
}

export interface Probe {
  /** Fact key suffix this probe understands: `viewPosition`, `laterality`, ... */
  suffix: string;
  match(text: string): ProbeMatch | undefined;
}

/**
 * Projection is reported in a canonical short form, so `LL` (a left lateral) and
 * `LAT` compare equal — the DICOM tag vocabulary and the prose vocabulary
 * differ, and the metric cares about the anatomy, not the spelling.
 */
// Cyrillic patterns use explicit `[а-яё]` classes and no trailing `\b`:
// JavaScript's `\w` and `\b` are ASCII-only, so `/боков\w*/` never matches
// "боковая" and `/прав(?:ая)\b/` never matches at the end of a Cyrillic word.
const PROJECTION_PATTERNS: Array<{ canonical: string; patterns: RegExp[] }> = [
  { canonical: 'AP', patterns: [/\bAP\b/, /передне[\s-]*задн/i, /прямая\s+проекц/i] },
  { canonical: 'PA', patterns: [/\bPA\b/, /задне[\s-]*передн/i] },
  {
    canonical: 'LATERAL',
    patterns: [/\bLL\b/, /\bRL\b/, /\bLAT(?:ERAL)?\b/, /боков[а-яё]*\s+проекц/iu, /латеральн/i],
  },
  { canonical: 'OBLIQUE', patterns: [/\bOBL(?:IQUE)?\b/, /кос[а-яё]*\s+проекц/iu] },
  { canonical: 'AXIAL', patterns: [/\bAXIAL\b/, /аксиальн/i] },
  { canonical: 'TANGENTIAL', patterns: [/\bTANGENTIAL\b/, /тангенциальн/i] },
];

const LATERALITY_PATTERNS: Array<{ canonical: string; patterns: RegExp[] }> = [
  {
    canonical: 'R',
    patterns: [
      /\bR\b(?!\s*[-–—]?\s*L\b)/,
      /\bRIGHT\b/i,
      /прав(?:ая|ой|ый|ого|ую)(?![а-яё])/iu,
      /\bсправа\b/i,
    ],
  },
  {
    canonical: 'L',
    patterns: [
      /\bL\b(?!\s*[-–—]?\s*R\b)/,
      /\bLEFT\b/i,
      /лев(?:ая|ой|ый|ого|ую)(?![а-яё])/iu,
      /\bслева\b/i,
    ],
  },
];

export const projectionProbe: Probe = {
  suffix: 'viewPosition',
  match(text) {
    for (const { canonical, patterns } of PROJECTION_PATTERNS) {
      for (const pattern of patterns) {
        const found = pattern.exec(text);

        if (found) {
          return { value: canonical, evidence: found[0] };
        }
      }
    }

    return undefined;
  },
};

export const lateralityProbe: Probe = {
  suffix: 'laterality',
  match(text) {
    const matches: ProbeMatch[] = [];

    for (const { canonical, patterns } of LATERALITY_PATTERNS) {
      for (const pattern of patterns) {
        const found = pattern.exec(text);

        if (found) {
          matches.push({ value: canonical, evidence: found[0] });
          break;
        }
      }
    }

    const distinct = new Set(matches.map(item => item.value));

    // "R и L" is not a claim about one side; treating it as either would be
    // wrong in both directions.
    if (distinct.size !== 1) {
      return undefined;
    }

    return matches[0];
  },
};

export const bodyPartProbe: Probe = {
  suffix: 'bodyPart',
  match(text) {
    const found = matchBodyPart(text);
    return found ? { value: found.canonical, evidence: found.evidence } : undefined;
  },
};

export const pixelSpacingProbe: Probe = {
  suffix: 'pixelSpacing',
  match(text) {
    const pattern =
      /(\d+(?:[.,]\d+)?)\s*(?:мм|mm)\s*(?:\/|на|per)\s*(?:пиксел|пиксель|pixel)|(?:пиксел\w*|pixel\w*)[^.\n]{0,24}?(\d+(?:[.,]\d+)?\s*(?:мм|mm))/i;
    const found = pattern.exec(text);

    if (!found) {
      return undefined;
    }

    return { value: 'stated', evidence: found[0] };
  },
};

export const studyDateProbe: Probe = {
  suffix: 'date',
  match(text) {
    const found =
      /\b(19|20)\d{2}[-./]\d{1,2}[-./]\d{1,2}\b|\b\d{1,2}[-./]\d{1,2}[-./](19|20)\d{2}\b/.exec(
        text
      );

    return found ? { value: 'stated', evidence: found[0] } : undefined;
  },
};

export const ALL_PROBES: Probe[] = [
  projectionProbe,
  lateralityProbe,
  bodyPartProbe,
  pixelSpacingProbe,
  studyDateProbe,
];

/**
 * Finds the probe for a fact key. Keys are scoped and compound
 * (`series.1.geometry.pixelSpacingMm`, `study.date`), so the match is by
 * meaning rather than by exact suffix; a key without a probe falls back to the
 * citation check only.
 */
export function probeForKey(key: string): Probe | undefined {
  if (key.endsWith('viewPosition')) {
    return projectionProbe;
  }

  if (key.endsWith('laterality')) {
    return lateralityProbe;
  }

  if (key.endsWith('bodyPart')) {
    return bodyPartProbe;
  }

  if (key.includes('pixelSpacing')) {
    return pixelSpacingProbe;
  }

  if (key === 'study.date' || key.endsWith('.date')) {
    return studyDateProbe;
  }

  return undefined;
}

/** Canonical form of a stated projection, for comparison with `expected.json`. */
export function canonicalProjection(value: string): string {
  return value.trim().toUpperCase();
}
