import formatPN from './formatPN';
import {
  repairWindows1251Metadata,
  repairWindows1251String,
  repairWindows1251Value,
} from './repairWindows1251';

/** Latin-1 view of Windows-1251 bytes, which is what dcmjs produces for these files. */
function latin1FromCp1251(text) {
  let encoded = '';
  for (const ch of text) {
    const code = ch.codePointAt(0);
    if (code < 0x80) {
      encoded += ch;
    } else if (code >= 0x410 && code <= 0x44f) {
      encoded += String.fromCharCode(code - 0x410 + 0xc0);
    } else if (code === 0x401) {
      encoded += String.fromCharCode(0xa8);
    } else if (code === 0x451) {
      encoded += String.fromCharCode(0xb8);
    } else {
      throw new Error(`Unsupported character ${ch}`);
    }
  }
  return encoded;
}

describe('repairWindows1251String', () => {
  it('restores a Russian patient name decoded as Latin-1', () => {
    const name = 'МЕЛИХОВА ТАМАРА ИВАНОВНА';
    const mojibake = 'ÌÅËÈÕÎÂÀ ÒÀÌÀÐÀ ÈÂÀÍÎÂÍÀ';

    expect(latin1FromCp1251(name)).toBe(mojibake);
    expect(repairWindows1251String(mojibake)).toBe(name);
  });

  it('restores yo and a caret-separated person name', () => {
    const name = 'ЁЛКИНА^АННА^СЕРГЕЕВНА';
    expect(repairWindows1251String(latin1FromCp1251(name))).toBe(name);
  });

  it('leaves real Cyrillic, Latin names, and short accented text unchanged', () => {
    expect(repairWindows1251String('МЕЛИХОВА ТАМАРА ИВАНОВНА')).toBe('МЕЛИХОВА ТАМАРА ИВАНОВНА');
    expect(repairWindows1251String('Doe^John')).toBe('Doe^John');
    expect(repairWindows1251String('Müller^Hans')).toBe('Müller^Hans');
    expect(repairWindows1251String('Ångström')).toBe('Ångström');
    expect(repairWindows1251String('')).toBe('');
    expect(repairWindows1251String(undefined)).toBeUndefined();
  });
});

describe('repairWindows1251Metadata', () => {
  it('repairs names and descriptions and leaves identifiers and pixel data', () => {
    const dataset = {
      PatientName: { Alphabetic: latin1FromCp1251('МЕЛИХОВА^ТАМАРА^ИВАНОВНА') },
      StudyDescription: latin1FromCp1251('Маммография'),
      PatientID: '12345',
      StudyInstanceUID: '1.2.3',
      PixelData: [1, 2, 3, 4],
      ViewCodeSequence: [{ CodeMeaning: latin1FromCp1251('Кранио-каудальная') }],
    };

    repairWindows1251Metadata(dataset);

    expect(dataset.PatientName.Alphabetic).toBe('МЕЛИХОВА^ТАМАРА^ИВАНОВНА');
    expect(dataset.StudyDescription).toBe('Маммография');
    expect(dataset.ViewCodeSequence[0].CodeMeaning).toBe('Кранио-каудальная');
    expect(dataset.PatientID).toBe('12345');
    expect(dataset.StudyInstanceUID).toBe('1.2.3');
    expect(dataset.PixelData).toEqual([1, 2, 3, 4]);
  });

  it('repairs a person-name value group', () => {
    const name = { Alphabetic: latin1FromCp1251('ИВАНОВА^МАРИЯ') };
    expect(repairWindows1251Value(name).Alphabetic).toBe('ИВАНОВА^МАРИЯ');
  });
});

describe('formatPN', () => {
  it('displays the repaired Russian name', () => {
    expect(formatPN('ÌÅËÈÕÎÂÀ^ÒÀÌÀÐÀ^ÈÂÀÍÎÂÍÀ')).toBe('МЕЛИХОВА, ТАМАРА ИВАНОВНА');
    expect(formatPN({ Alphabetic: 'ÌÅËÈÕÎÂÀ ÒÀÌÀÐÀ ÈÂÀÍÎÂÍÀ' })).toBe('МЕЛИХОВА ТАМАРА ИВАНОВНА');
  });
});
