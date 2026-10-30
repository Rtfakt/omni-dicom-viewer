/**
 * Russian DICOM (including mammography from local PACS and modalities) often
 * stores Cyrillic in Windows-1251 and leaves Specific Character Set empty or
 * set to Latin-1. dcmjs then decodes those bytes as ISO-8859-1, so
 * "МЕЛИХОВА ТАМАРА ИВАНОВНА" arrives as "ÌÅËÈÕÎÂÀ ÒÀÌÀÐÀ ÈÂÀÍÎÂÍÀ".
 *
 * The same string appears when a server has already turned those bytes into
 * Unicode Latin-1 characters. Repair is applied to the resulting text.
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

function decodeWindows1251(value) {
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

/** Naturalized attributes that carry person names or free text. */
const TEXT_ATTRIBUTES = new Set([
  'PatientName',
  'OtherPatientNames',
  'PatientBirthName',
  'PatientMotherBirthName',
  'ResponsiblePerson',
  'ReferringPhysicianName',
  'PerformingPhysicianName',
  'OperatorsName',
  'NameOfPhysiciansReadingStudy',
  'RequestingPhysician',
  'ConsultingPhysicianName',
  'PersonName',
  'VerifyingObserverName',
  'ContentCreatorName',
  'ReviewerName',
  'InstitutionName',
  'InstitutionAddress',
  'InstitutionalDepartmentName',
  'StationName',
  'Manufacturer',
  'ManufacturerModelName',
  'StudyDescription',
  'SeriesDescription',
  'RequestedProcedureDescription',
  'AdmittingDiagnosesDescription',
  'StudyComments',
  'PatientComments',
  'ImageComments',
  'ProtocolName',
  'PatientAddress',
  'EthnicGroup',
  'Occupation',
  'AdditionalPatientHistory',
  'DocumentTitle',
  'ContentDescription',
  'CodeMeaning',
]);

function isCp1251LetterByte(code) {
  // А-я are 0xC0-0xFF. Ё and ё are 0xA8 and 0xB8.
  return (code >= 0xc0 && code <= 0xff) || code === 0xa8 || code === 0xb8;
}

function isAsciiLetter(code) {
  return (code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a);
}

/**
 * @param {string} value
 * @returns {string}
 */
export function repairWindows1251String(value) {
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
  // A Russian name is almost entirely in the Windows-1251 letter range.
  if (cp1251Letters < 3 || cp1251Letters / letters < 0.5) {
    return value;
  }

  const decoded = decodeWindows1251(value);
  if (!/[\u0400-\u04FF]/.test(decoded)) {
    return value;
  }

  return decoded;
}

/**
 * Repairs a string, a list of strings, or a DICOM Person Name component group.
 * @param {*} value
 * @returns {*}
 */
export function repairWindows1251Value(value) {
  if (typeof value === 'string') {
    return repairWindows1251String(value);
  }

  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      value[i] = repairWindows1251Value(value[i]);
    }
    return value;
  }

  if (value && typeof value === 'object' && !ArrayBuffer.isView(value)) {
    PN_COMPONENTS.forEach(component => {
      if (typeof value[component] === 'string') {
        value[component] = repairWindows1251String(value[component]);
      }
    });
  }

  return value;
}

function shouldDescend(value) {
  if (!value || typeof value !== 'object') {
    return false;
  }
  if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) {
    return false;
  }
  if (Array.isArray(value)) {
    return value.length === 0 || typeof value[0] !== 'number';
  }
  return true;
}

/**
 * Rewrites Windows-1251 text that was decoded as Latin-1 on a naturalized
 * DICOM dataset, including nested sequences.
 * @param {*} dataset
 * @param {WeakSet<object>} [seen]
 * @returns {*}
 */
export function repairWindows1251Metadata(dataset, seen = new WeakSet()) {
  if (!shouldDescend(dataset) || seen.has(dataset)) {
    return dataset;
  }

  seen.add(dataset);

  if (Array.isArray(dataset)) {
    dataset.forEach(item => repairWindows1251Metadata(item, seen));
    return dataset;
  }

  Object.keys(dataset).forEach(key => {
    const value = dataset[key];
    if (TEXT_ATTRIBUTES.has(key)) {
      dataset[key] = repairWindows1251Value(value);
      return;
    }
    if (shouldDescend(value)) {
      repairWindows1251Metadata(value, seen);
    }
  });

  return dataset;
}
