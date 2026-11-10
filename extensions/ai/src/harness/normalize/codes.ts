import { normalizeText } from './text';

/**
 * A DICOM coded concept. `CodeMeaning` alone is not enough: it is localized and
 * differs between PACS, while the triple is what the standard guarantees.
 */
export interface CodedConcept {
  codeValue: string;
  codingSchemeDesignator: string;
  codeMeaning: string;
  /** "Перелом (SCT:12345)" — for the prompt, never for matching. */
  label: string;
}

type RawCodeItem = {
  CodeValue?: unknown;
  CodingSchemeDesignator?: unknown;
  CodeMeaning?: unknown;
};

/**
 * Normalizes whatever a dataset holds as a code sequence into a list of
 * triples. Accepts a single item, an array, or a `{ CodeSequence: [...] }`
 * wrapper, because all three occur in the wild.
 */
export function normalizeCodeSequence(value: unknown): CodedConcept[] {
  const items = unwrapItems(value);

  return items
    .map(item => normalizeCodeItem(item))
    .filter((item): item is CodedConcept => item !== undefined);
}

export function normalizeCodeItem(value: unknown): CodedConcept | undefined {
  if (!value || typeof value !== 'object') {
    return undefined;
  }

  const item = value as RawCodeItem;
  const codeValue = asText(item.CodeValue);
  const scheme = asText(item.CodingSchemeDesignator);
  const meaning = asText(item.CodeMeaning);

  if (!codeValue && !meaning) {
    return undefined;
  }

  const label =
    meaning && scheme && codeValue
      ? `${meaning} (${scheme}:${codeValue})`
      : meaning || `${scheme || ''}:${codeValue}`;

  return {
    codeValue: codeValue || '',
    codingSchemeDesignator: scheme || '',
    codeMeaning: meaning || '',
    label,
  };
}

function unwrapItems(value: unknown): unknown[] {
  if (Array.isArray(value)) {
    return value;
  }

  if (value && typeof value === 'object') {
    const wrapper = value as Record<string, unknown>;

    if (Array.isArray(wrapper.CodeSequence)) {
      return wrapper.CodeSequence;
    }

    if (Array.isArray(wrapper.ConceptNameCodeSequence)) {
      return wrapper.ConceptNameCodeSequence;
    }

    // A single item object.
    if ('CodeValue' in wrapper || 'CodeMeaning' in wrapper) {
      return [value];
    }
  }

  return [];
}

function asText(value: unknown): string {
  if (typeof value === 'string') {
    return normalizeText(value);
  }

  if (typeof value === 'number') {
    return String(value);
  }

  return '';
}
