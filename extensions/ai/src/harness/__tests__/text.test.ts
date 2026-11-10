import {
  findScriptMix,
  hasScriptMix,
  normalizeText,
  repairMojibakeString,
  repairWindows1251String,
} from '../normalize/text';

describe('repairWindows1251String', () => {
  it('decodes cyrillic stored as latin-1', () => {
    expect(repairWindows1251String('ÌÅËÈÕÎÂÀ')).toBe('МЕЛИХОВА');
  });

  it('leaves real cyrillic alone', () => {
    expect(repairWindows1251String('МЕЛИХОВА')).toBe('МЕЛИХОВА');
  });

  it('leaves short western european words alone', () => {
    expect(repairWindows1251String('Müller')).toBe('Müller');
    expect(repairWindows1251String('Ångström')).toBe('Ångström');
  });

  it('leaves ascii alone', () => {
    expect(repairWindows1251String('CHEST AP')).toBe('CHEST AP');
  });
});

describe('repairMojibakeString', () => {
  it('decodes utf-8 read as latin-1', () => {
    // "Грудная клетка" written as UTF-8 and read back as Latin-1.
    expect(repairMojibakeString('Ð“Ñ€ÑƒÐ´Ð½Ð°Ñ\x8f ÐºÐ»ÐµÑ‚ÐºÐ°')).toBe('Грудная клетка');
  });

  it('leaves ordinary latin text alone', () => {
    expect(repairMojibakeString('Chest AP')).toBe('Chest AP');
    expect(repairMojibakeString('Lateral')).toBe('Lateral');
  });
});

describe('normalizeText', () => {
  it('turns underscores into spaces', () => {
    expect(normalizeText('CHEST_AP')).toBe('CHEST AP');
  });

  it('collapses padding and repeated whitespace', () => {
    expect(normalizeText('  CHEST   AP  ')).toBe('CHEST AP');
    expect(normalizeText('CHEST\u00a0AP')).toBe('CHEST AP');
  });

  it('repairs encoding before trimming', () => {
    expect(normalizeText('ÌÅËÈÕÎÂÀ_ÒÀÌÀÐÀ')).toBe('МЕЛИХОВА ТАМАРА');
  });

  it('repairs mojibake that came from utf-8', () => {
    expect(normalizeText('Ð“Ñ€ÑƒÐ´Ð½Ð°Ñ\x8f')).toBe('Грудная');
  });
});

describe('findScriptMix', () => {
  it('finds a word that mixes latin and cyrillic', () => {
    // "Rо" — Latin R and Cyrillic о, the real bug from LungsConstructor.
    const findings = findScriptMix('Rо ОГК (обзорная прямая):');

    expect(findings).toHaveLength(1);
    expect(findings[0].word).toBe('Rо');
    expect(findings[0].latinLike).toEqual(['R']);
    expect(findings[0].cyrillicLike).toEqual(['о']);
  });

  it('accepts pure cyrillic and pure latin', () => {
    expect(hasScriptMix('ОГК обзорная')).toBe(false);
    expect(hasScriptMix('CHEST AP')).toBe(false);
  });

  it('accepts a mixed-language string where words are single-script', () => {
    expect(hasScriptMix('CHEST прямая проекция')).toBe(false);
  });

  it('does not flag digits or punctuation', () => {
    expect(hasScriptMix('R/2, L/1')).toBe(false);
  });
});
