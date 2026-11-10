/**
 * Text normalization for everything that goes into the bundle.
 *
 * The rules are the ones from the plan (§6.1):
 * - Windows-1251 text that a PACS stored as Latin-1 is repaired, because a
 *   model reading `ÌÅËÈÕÎÂÀ` instead of `МЕЛИХОВА` is reading noise;
 * - `_` used as a word separator inside `LO` values becomes a space;
 * - padding and repeated whitespace are collapsed, so `CHEST_AP ` and
 *   `CHEST AP` are the same value for comparisons and for the prompt;
 * - a value that mixes Cyrillic and Latin letters inside one word is flagged,
 *   because `Rо ОГК` (Latin `R`, Cyrillic `о`) is invisible to a human but
 *   breaks matching.
 *
 * This is intentionally a self-contained copy of the decoding rule already
 * used by `platform/core/src/utils/repairWindows1251.js`: the harness must run
 * in Node without the app bundle, and importing the core module there would
 * pull the whole platform. Keep the two in sync when the rule changes.
 */

const PN_COMPONENTS = ['Alphabetic', 'Ideographic', 'Phonetic'];

// Windows-1251 bytes 0x80-0xBF. 0xC0-0xFF are Cyrillic А-я and are mapped below.
const CP1251_PUNCTUATION = [
  0x0402, 0x0403, 0x201a, 0x0453, 0x201e, 0x2026, 0x2020, 0x2021, 0x20ac, 0x2030, 0x0409, 0x2039,
  0x040a, 0x040c, 0x040b, 0x040f, 0x0452, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014,
  0x0098, 0x2122, 0x0459, 0x203a, 0x045a, 0x045c, 0x045b, 0x045f, 0x00a0, 0x040e, 0x045e, 0x0408,
  0x00a4, 0x0490, 0x00a6, 0x00a7, 0x0401, 0x00a9, 0x0404, 0x00ab, 0x00ac, 0x00ad, 0x00ae, 0x0407,
  0x00b0, 0x00b1, 0x0406, 0x0456, 0x0491, 0x00b5, 0x00b6, 0x00b7, 0x0451, 0x2116, 0x0454, 0x00bb,
  0x0458, 0x0405, 0x0455, 0x0457,
];

function decodeWindows1251(value: string): string {
  let decoded = '';

  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);

    if (code < 0x80) {
      decoded += value[i];
    } else if (code >= 0xc0) {
      decoded += String.fromCharCode(code - 0xc0 + 0x410);
    } else {
      decoded += String.fromCharCode(CP1251_PUNCTUATION[code - 0x80]);
    }
  }

  return decoded;
}

function isCp1251LetterByte(code: number): boolean {
  // А-я are 0xC0-0xFF. Ё and ё are 0xA8 and 0xB8.
  return (code >= 0xc0 && code <= 0xff) || code === 0xa8 || code === 0xb8;
}

function isAsciiLetter(code: number): boolean {
  return (code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a);
}

export function repairWindows1251String(value: string): string {
  if (!value || typeof value !== 'string') {
    return value;
  }

  // Already decoded Cyrillic.
  if (/[\u0400-\u04FF]/.test(value)) {
    return value;
  }

  let cp1251Letters = 0;
  let asciiLetters = 0;

  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);

    // A real Latin-1 misread of Windows-1251 is a byte-for-byte mapping.
    if (code > 0xff) {
      return value;
    }

    if (isCp1251LetterByte(code)) {
      cp1251Letters++;
    } else if (isAsciiLetter(code)) {
      asciiLetters++;
    }
  }

  const letters = cp1251Letters + asciiLetters;

  // Short Western European words ("Ångström", "Müller") stay Latin-1.
  if (cp1251Letters < 3 || cp1251Letters / letters < 0.5) {
    return value;
  }

  const decoded = decodeWindows1251(value);
  return /[\u0400-\u04FF]/.test(decoded) ? decoded : value;
}

/**
 * UTF-8 text that was decoded as Latin-1 or Windows-1252 arrives as
 * `Ð“Ñ€ÑƒÐ´Ð½Ð°Ñ` ("Грудная"). Both misreads occur in the wild, and the
 * Windows-1251 rule below would otherwise "decode" the mojibake into
 * plausible-looking Cyrillic garbage, so this runs first.
 */
export function repairMojibakeString(value: string): string {
  if (!value || typeof value !== 'string') {
    return value;
  }

  if (/[\u0400-\u04FF]/.test(value)) {
    return value;
  }

  const bytes = toSingleByteBytes(value);

  if (!bytes) {
    return value;
  }

  const nonAscii = bytes.filter(byte => byte >= 0x80).length;

  // One stray high byte is not mojibake; a run of them is.
  if (nonAscii < 2) {
    return value;
  }

  const decoded = decodeUtf8(bytes);

  if (decoded === null || decoded === value) {
    return value;
  }

  return decoded;
}

/**
 * Windows-1252 punctuation that a browser or a PACS writes for bytes
 * 0x80-0x9F (0x93 → “, 0x94 → ”, 0x85 → …). Without this map the reverse
 * conversion to bytes would fail on exactly the strings we see in practice.
 */
const CP1252_TO_BYTE: Record<number, number> = {
  0x20ac: 0x80,
  0x201a: 0x82,
  0x0192: 0x83,
  0x201e: 0x84,
  0x2026: 0x85,
  0x2020: 0x86,
  0x2021: 0x87,
  0x02c6: 0x88,
  0x2030: 0x89,
  0x0160: 0x8a,
  0x2039: 0x8b,
  0x0152: 0x8c,
  0x017d: 0x8e,
  0x2018: 0x91,
  0x2019: 0x92,
  0x201c: 0x93,
  0x201d: 0x94,
  0x2022: 0x95,
  0x2013: 0x96,
  0x2014: 0x97,
  0x02dc: 0x98,
  0x2122: 0x99,
  0x0161: 0x9a,
  0x203a: 0x9b,
  0x0153: 0x9c,
  0x017e: 0x9e,
  0x0178: 0x9f,
};

function toSingleByteBytes(value: string): number[] | null {
  const bytes: number[] = [];

  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index);

    if (code <= 0xff) {
      bytes.push(code);
      continue;
    }

    const mapped = CP1252_TO_BYTE[code];

    if (mapped === undefined) {
      return null;
    }

    bytes.push(mapped);
  }

  return bytes;
}

function decodeUtf8(bytes: number[]): string | null {
  let out = '';
  let index = 0;

  while (index < bytes.length) {
    const first = bytes[index];

    if (first < 0x80) {
      out += String.fromCharCode(first);
      index++;
      continue;
    }

    let length = 0;
    let code = 0;

    if ((first & 0xe0) === 0xc0) {
      length = 2;
      code = first & 0x1f;
    } else if ((first & 0xf0) === 0xe0) {
      length = 3;
      code = first & 0x0f;
    } else if ((first & 0xf8) === 0xf0) {
      length = 4;
      code = first & 0x07;
    } else {
      return null;
    }

    if (index + length > bytes.length) {
      return null;
    }

    for (let offset = 1; offset < length; offset++) {
      const next = bytes[index + offset];

      if ((next & 0xc0) !== 0x80) {
        return null;
      }

      code = (code << 6) | (next & 0x3f);
    }

    if (code > 0x10ffff) {
      return null;
    }

    out += String.fromCodePoint(code);
    index += length;
  }

  return out;
}

/** Both known misreads, in the order that avoids double-repair. */
export function repairTextEncoding(value: string): string {
  if (!value || typeof value !== 'string') {
    return value;
  }

  // Mojibake first: the Windows-1251 rule would otherwise turn UTF-8 bytes
  // into plausible-looking Cyrillic garbage before we get a chance to try.
  return repairWindows1251String(repairMojibakeString(value));
}

/**
 * One value, all text rules applied. Non-strings pass through untouched so the
 * function can be mapped over a dataset without type checks at every call site.
 */
export function normalizeText(value: string): string {
  if (typeof value !== 'string') {
    return value;
  }

  const repaired = repairTextEncoding(value);

  return repaired
    .replace(/_/g, ' ')
    .replace(/[\u00a0\u2007\u202f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeTextValue(value: unknown): unknown {
  if (typeof value === 'string') {
    return normalizeText(value);
  }

  if (Array.isArray(value)) {
    return value.map(item => normalizeTextValue(item));
  }

  if (value && typeof value === 'object' && !ArrayBuffer.isView(value)) {
    const out: Record<string, unknown> = { ...(value as Record<string, unknown>) };

    PN_COMPONENTS.forEach(component => {
      if (typeof out[component] === 'string') {
        out[component] = normalizeText(out[component] as string);
      }
    });

    return out;
  }

  return value;
}

export interface ScriptMixFinding {
  word: string;
  /** Cyrillic letters that look like Latin ones (`о`, `е`, `а`, `р`, `с`...). */
  cyrillicLike: string[];
  /** Latin letters that look like Cyrillic ones (`R`, `A`, `O`, `e`...). */
  latinLike: string[];
}

const CYRILLIC = /[\u0400-\u04FF]/;
const LATIN = /[A-Za-z]/;

/**
 * Finds words that mix Cyrillic and Latin letters. Such a word is a real data
 * bug: it compares unequal to its correct spelling and cannot be matched
 * against a template, while looking identical on screen.
 */
export function findScriptMix(value: string, maxFindings = 5): ScriptMixFinding[] {
  if (!value || typeof value !== 'string') {
    return [];
  }

  const findings: ScriptMixFinding[] = [];
  const words = value.split(/[^\p{L}\p{N}]+/u).filter(Boolean);

  for (const word of words) {
    if (!CYRILLIC.test(word) || !LATIN.test(word)) {
      continue;
    }

    const cyrillicLike: string[] = [];
    const latinLike: string[] = [];

    for (const char of word) {
      if (CYRILLIC.test(char)) {
        cyrillicLike.push(char);
      } else if (LATIN.test(char)) {
        latinLike.push(char);
      }
    }

    findings.push({ word, cyrillicLike, latinLike });

    if (findings.length >= maxFindings) {
      break;
    }
  }

  return findings;
}

export function hasScriptMix(value: string): boolean {
  return findScriptMix(value, 1).length > 0;
}
