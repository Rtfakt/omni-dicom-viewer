import { normalizeCodeSequence, normalizeCodeItem } from '../normalize/codes';
import { formatPersonName, parsePersonName } from '../normalize/pn';

describe('parsePersonName', () => {
  it('splits the caret-separated components', () => {
    const parsed = parsePersonName('ФАМИЛИЯ^ИМЯ^ОТЧЕСТВО');

    expect(parsed).toMatchObject({
      family: 'ФАМИЛИЯ',
      given: 'ИМЯ',
      middle: 'ОТЧЕСТВО',
      formatted: 'ФАМИЛИЯ ИМЯ ОТЧЕСТВО',
    });
  });

  it('repairs cp1251 stored as latin-1', () => {
    const parsed = parsePersonName('ÌÅËÈÕÎÂÀ^ÒÀÌÀÐÀ');

    expect(parsed?.family).toBe('МЕЛИХОВА');
    expect(parsed?.given).toBe('ТАМАРА');
  });

  it('accepts the Alphabetic component object', () => {
    const parsed = parsePersonName({ Alphabetic: 'IVANOV^IVAN' });

    expect(parsed?.family).toBe('IVANOV');
    expect(parsed?.given).toBe('IVAN');
  });

  it('uses the alphabetic group of a multi-group name', () => {
    const parsed = parsePersonName('IVANOV^IVAN=ИВАНОВ^ИВАН');

    expect(parsed?.family).toBe('IVANOV');
  });

  it('returns undefined for an empty value', () => {
    expect(parsePersonName('')).toBeUndefined();
    expect(parsePersonName(undefined)).toBeUndefined();
  });

  it('formats with a comma after the family name, like the viewer', () => {
    expect(formatPersonName('IVANOV^IVAN^IVANOVICH')).toBe('IVANOV, IVAN IVANOVICH');
  });
});

describe('normalizeCodeSequence', () => {
  it('keeps the triple, not only the meaning', () => {
    const codes = normalizeCodeSequence([
      {
        CodeValue: '399208008',
        CodingSchemeDesignator: 'SCT',
        CodeMeaning: 'Chest',
      },
    ]);

    expect(codes).toEqual([
      {
        codeValue: '399208008',
        codingSchemeDesignator: 'SCT',
        codeMeaning: 'Chest',
        label: 'Chest (SCT:399208008)',
      },
    ]);
  });

  it('accepts a CodeSequence wrapper and a single item', () => {
    const wrapped = normalizeCodeSequence({
      CodeSequence: [{ CodeValue: '1', CodingSchemeDesignator: 'DCM', CodeMeaning: 'AP' }],
    });

    expect(wrapped).toHaveLength(1);
    expect(normalizeCodeItem({ CodeValue: '2', CodeMeaning: 'PA' })?.label).toBe('PA');
  });

  it('drops items without a value or meaning', () => {
    expect(normalizeCodeSequence([{ CodingSchemeDesignator: 'SCT' }])).toHaveLength(0);
    expect(normalizeCodeSequence(undefined)).toHaveLength(0);
  });

  it('normalizes text inside the meaning', () => {
    expect(normalizeCodeItem({ CodeValue: '1', CodeMeaning: 'CHEST_AP' })?.codeMeaning).toBe(
      'CHEST AP'
    );
  });
});
