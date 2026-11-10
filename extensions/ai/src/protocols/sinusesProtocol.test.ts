import {
  buildSinusesProtocol,
  isNormalSinuses,
  NORMAL_SINUSES,
  SINUSES_NORMAL_PROTOCOL,
  type SinusesFindings,
} from './sinusesProtocol';

const findings = (overrides: Partial<SinusesFindings> = {}): SinusesFindings => ({
  ...NORMAL_SINUSES,
  ...overrides,
});

describe('sinusesProtocol', () => {
  it('opens on the normal report, word for word', () => {
    expect(buildSinusesProtocol(NORMAL_SINUSES)).toEqual(SINUSES_NORMAL_PROTOCOL);
    expect(SINUSES_NORMAL_PROTOCOL.region).toBe('Ro придаточных пазух носа:');
    expect(SINUSES_NORMAL_PROTOCOL.paragraphs).toEqual([
      'На Ro-грамме ППН костной патологии не выявлено. Лобные и верхнечелюстные пазухи воздушные. Носовая перегородка не искривлена.',
    ]);
    expect(SINUSES_NORMAL_PROTOCOL.conclusion).toBe('ЗАКЛЮЧЕНИЕ:  Патологии не выявлено.');
  });

  it('treats the darkening pattern alone as normal: it needs a side to mean anything', () => {
    expect(isNormalSinuses(findings({ maxillaryDarkening: 'total' }))).toBe(true);
    expect(buildSinusesProtocol(findings({ maxillaryDarkening: 'total' }))).toEqual(
      SINUSES_NORMAL_PROTOCOL
    );
  });

  it('words one maxillary side with the pattern it was given', () => {
    const protocol = buildSinusesProtocol(
      findings({ maxillarySides: ['left'], maxillaryDarkening: 'subtotal' })
    );

    expect(protocol.paragraphs[0]).toContain(
      'В левой верхнечелюстной пазухе определяется понижение прозрачности в виде субтотального затемнения.'
    );
    // The frontal sinuses stay normal and are still reported.
    expect(protocol.paragraphs[0]).toContain('Лобные пазухи воздушные.');
    expect(protocol.conclusion).toBe('ЗАКЛЮЧЕНИЕ:  Рентген признаки левостороннего синусита.');
  });

  it('reads both maxillary sides as bilateral sinusitis', () => {
    const protocol = buildSinusesProtocol(
      findings({ maxillarySides: ['right', 'left'], maxillaryDarkening: 'total' })
    );

    expect(protocol.paragraphs[0]).toContain(
      'В обеих верхнечелюстных пазухах определяется понижение прозрачности в виде тотального затемнения.'
    );
    expect(protocol.conclusion).toBe('ЗАКЛЮЧЕНИЕ:  Рентген признаки двустороннего синусита.');
  });

  it('covers every darkening pattern the constructor offers', () => {
    const patterns = [
      ['mural', 'пристеночного затемнения'],
      ['subtotal', 'субтотального затемнения'],
      ['total', 'тотального затемнения'],
      ['cystic', 'кистовидного затемнения'],
      ['horizontal', 'горизонтального уровня жидкости'],
    ] as const;

    patterns.forEach(([type, description]) => {
      const protocol = buildSinusesProtocol(
        findings({ maxillarySides: ['right'], maxillaryDarkening: type })
      );

      expect(protocol.paragraphs[0]).toContain(`понижение прозрачности в виде ${description}`);
      // "по типу" is gone from the description for good.
      expect(protocol.paragraphs[0]).not.toContain('по типу');
    });
  });

  it('words the frontal darkening without a side', () => {
    const protocol = buildSinusesProtocol(findings({ frontalDarkening: true }));

    expect(protocol.paragraphs[0]).toBe(
      'На Ro-грамме ППН костной патологии не выявлено. В лобных пазухах определяется затемнение. Верхнечелюстные пазухи воздушные. Носовая перегородка не искривлена.'
    );
    expect(protocol.conclusion).toBe('ЗАКЛЮЧЕНИЕ:  Рентген признаки фронтита.');
  });

  it('joins sinusitis and frontitis in one conclusion', () => {
    const protocol = buildSinusesProtocol(
      findings({ maxillarySides: ['right'], frontalDarkening: true, septalDeviation: true })
    );

    expect(protocol.conclusion).toBe(
      'ЗАКЛЮЧЕНИЕ:  Рентген признаки правостороннего синусита и фронтита. Искривление носовой перегородки.'
    );
  });

  it('words a horizontal fluid level as an exudative picture', () => {
    const oneSide = buildSinusesProtocol(
      findings({ maxillarySides: ['right'], maxillaryDarkening: 'horizontal' })
    );
    const bothSides = buildSinusesProtocol(
      findings({ maxillarySides: ['right', 'left'], maxillaryDarkening: 'horizontal' })
    );

    expect(oneSide.paragraphs[0]).toContain(
      'В правой верхнечелюстной пазухе определяется понижение прозрачности в виде горизонтального уровня жидкости.'
    );
    expect(oneSide.conclusion).toBe('ЗАКЛЮЧЕНИЕ:  Рентген-картина экссудативного синусита справа.');
    expect(bothSides.conclusion).toBe(
      'ЗАКЛЮЧЕНИЕ:  Рентген-картина экссудативного синусита с обеих сторон.'
    );
  });

  it('uses the left adverb for the exudative picture on the left side', () => {
    const protocol = buildSinusesProtocol(
      findings({ maxillarySides: ['left'], maxillaryDarkening: 'horizontal' })
    );

    expect(protocol.conclusion).toBe('ЗАКЛЮЧЕНИЕ:  Рентген-картина экссудативного синусита слева.');
  });

  it('never calls maxillary inflammation a гайморит', () => {
    const protocol = buildSinusesProtocol(
      findings({ maxillarySides: ['right', 'left'], frontalDarkening: true })
    );
    const text = [protocol.region, ...protocol.paragraphs, protocol.conclusion].join('\n');

    expect(text.toLowerCase()).not.toContain('гайморит');
  });

  it('reports a deviated septum on its own', () => {
    const protocol = buildSinusesProtocol(findings({ septalDeviation: true }));

    expect(protocol.paragraphs[0]).toContain('Носовая перегородка искривлена.');
    expect(protocol.paragraphs[0]).toContain('Лобные и верхнечелюстные пазухи воздушные.');
    expect(protocol.conclusion).toBe('ЗАКЛЮЧЕНИЕ:  Искривление носовой перегородки.');
  });

  it('keeps the radiograph order of the maxillary sides', () => {
    const leftFirst = buildSinusesProtocol(findings({ maxillarySides: ['left', 'right'] }));
    const rightFirst = buildSinusesProtocol(findings({ maxillarySides: ['right', 'left'] }));

    expect(leftFirst).toEqual(rightFirst);
  });

  it('never names a side in the frontal sinus or septum phrases', () => {
    const protocol = buildSinusesProtocol(
      findings({ frontalDarkening: true, septalDeviation: true })
    );
    const text = [protocol.region, ...protocol.paragraphs, protocol.conclusion].join('\n');

    expect(text).not.toMatch(/прав(ая|ой) лобн/);
    expect(text).not.toMatch(/лев(ая|ой) лобн/);
  });
});
