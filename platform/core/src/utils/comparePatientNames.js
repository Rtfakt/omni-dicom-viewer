const COLLATOR_OPTIONS = { sensitivity: 'base', numeric: true };

/**
 * Russian alphabetical order. Ё is treated as Е. Names with no text sort last.
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
export function comparePatientNames(a, b) {
  const left = String(a ?? '').trim();
  const right = String(b ?? '').trim();

  if (!left && !right) {
    return 0;
  }
  if (!left) {
    return 1;
  }
  if (!right) {
    return -1;
  }

  return left.localeCompare(right, 'ru', COLLATOR_OPTIONS);
}

/**
 * Orders studies by patient name, then newest study date first.
 * @param {{ patientName?: string, date?: string }} studyA
 * @param {{ patientName?: string, date?: string }} studyB
 * @returns {number}
 */
export function compareStudiesByPatientName(studyA, studyB) {
  const byName = comparePatientNames(studyA?.patientName, studyB?.patientName);
  if (byName !== 0) {
    return byName;
  }

  const dateA = Date.parse(studyA?.date);
  const dateB = Date.parse(studyB?.date);
  const safeA = Number.isNaN(dateA) ? 0 : dateA;
  const safeB = Number.isNaN(dateB) ? 0 : dateB;
  return safeB - safeA;
}
