import { normalizeText, repairWindows1251String } from './text';

/**
 * DICOM Person Name, parsed into its components.
 *
 * A model needs the parts, not the caret-joined string: `ФАМИЛИЯ^ИМЯ^ОТЧЕСТВО`
 * is a value separator for DICOM and unreadable prose for everything else. The
 * formatted form is provided for the report and the components for matching.
 */
export interface PersonName {
  /** Human-readable form: "Фамилия Имя Отчество". */
  formatted: string;
  family?: string;
  given?: string;
  middle?: string;
  prefix?: string;
  suffix?: string;
  /** Raw value as it came from DICOM, after repair. */
  raw: string;
}

export function parsePersonName(value: unknown): PersonName | undefined {
  const raw = readRawName(value);

  if (!raw) {
    return undefined;
  }

  const repaired = normalizeText(repairWindows1251String(raw));

  // Person names use `^` between components and `=` between component groups
  // (alphabetic/ideographic/phonetic). The alphabetic group is the one we show.
  const alphabetic = repaired.split('=')[0];
  const [family, given, middle, prefix, suffix] = alphabetic.split('^').map(part => part.trim());

  return {
    formatted: [family, given, middle].filter(Boolean).join(' ').trim() || repaired,
    family: family || undefined,
    given: given || undefined,
    middle: middle || undefined,
    prefix: prefix || undefined,
    suffix: suffix || undefined,
    raw: repaired,
  };
}

function readRawName(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }

  if (value && typeof value === 'object') {
    const components = value as Record<string, unknown>;

    if (typeof components.Alphabetic === 'string') {
      return components.Alphabetic;
    }
  }

  return '';
}

/**
 * Formats a person name for display, keeping the behaviour of
 * `platform/core/src/utils/formatPN.js` (comma after the family name).
 */
export function formatPersonName(value: unknown): string {
  const parsed = parsePersonName(value);

  if (!parsed) {
    return '';
  }

  const first = [parsed.family, parsed.given].filter(Boolean).join(', ');
  return [first, parsed.middle].filter(Boolean).join(' ');
}
