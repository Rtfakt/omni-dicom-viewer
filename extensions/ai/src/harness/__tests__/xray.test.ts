import { createFactCollector } from '../normalize/collector';
import {
  deriveSeriesFacts,
  guessBodyPart,
  guessViewPosition,
  normalizeBodyPart,
  normalizeViewPosition,
  toLaterality,
  viewPositionFromPatientOrientation,
} from '../normalize/xray';
import { makeInstance } from './support';

function derive(tags: Record<string, unknown>, prefix = 'series.1', text = '') {
  const collector = createFactCollector();

  deriveSeriesFacts(
    { instances: [makeInstance({ tags })], descriptorText: text, prefix },
    collector
  );

  return collector;
}

function factValue(collector: ReturnType<typeof createFactCollector>, key: string) {
  return collector.facts.find(fact => fact.key === key);
}

describe('view position', () => {
  it('is a tag fact when ViewPosition is present', () => {
    const collector = derive({ ViewPosition: 'AP' });
    const fact = factValue(collector, 'series.1.viewPosition');

    expect(fact).toMatchObject({
      value: 'AP',
      source: 'tag',
      from: 'ViewPosition',
      tagPath: '(0018,5101)',
    });
    expect(collector.unknowns.find(item => item.key === 'series.1.viewPosition')).toBeUndefined();
  });

  it('normalizes aliases and multi-word values', () => {
    expect(normalizeViewPosition('ap')).toBe('AP');
    expect(normalizeViewPosition('A-P')).toBe('AP');
    expect(normalizeViewPosition('AP OBLIQUE')).toBe('AP OBL');
    expect(normalizeViewPosition('lateral')).toBe('LAT');
  });

  it('is a derived fact from PatientOrientation', () => {
    const collector = derive({ PatientOrientation: ['A', 'F'] });
    const fact = factValue(collector, 'series.1.viewPosition');

    expect(fact).toMatchObject({ value: 'AP', source: 'derived' });
    expect(fact?.tagPath).toBeUndefined();
  });

  it('does not derive a projection from an ambiguous orientation', () => {
    expect(viewPositionFromPatientOrientation(['H', 'F'])).toBeUndefined();
    const collector = derive({ PatientOrientation: ['H', 'F'] });

    expect(factValue(collector, 'series.1.viewPosition')).toBeUndefined();
    expect(collector.unknowns.map(item => item.key)).toContain('series.1.viewPosition');
  });

  it('is a heuristic fact from the description text', () => {
    const collector = derive({}, 'series.1', 'CHEST AP standing');
    const fact = factValue(collector, 'series.1.viewPosition');

    expect(fact).toMatchObject({ value: 'AP', source: 'heuristic', confidence: 0.6 });
  });

  it('becomes an unknown when nothing has it', () => {
    const collector = derive({});

    expect(collector.unknowns).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: 'series.1.viewPosition',
          reason: 'absent',
          mustNotGuess: true,
        }),
      ])
    );
  });
});

describe('laterality', () => {
  it('comes from ImageLaterality', () => {
    const collector = derive({ ImageLaterality: 'R' });
    expect(factValue(collector, 'series.1.laterality')).toMatchObject({
      value: 'R',
      source: 'tag',
    });
  });

  it('falls back to Laterality', () => {
    const collector = derive({ Laterality: 'L' });
    expect(factValue(collector, 'series.1.laterality')).toMatchObject({
      value: 'L',
      from: 'Laterality',
    });
  });

  it('is derived from a lateral view position', () => {
    const collector = derive({ ViewPosition: 'RL' });
    expect(factValue(collector, 'series.1.laterality')).toMatchObject({
      value: 'R',
      source: 'derived',
    });
  });

  it('is not demanded for a midline region', () => {
    const collector = derive({ BodyPartExamined: 'CHEST', ViewPosition: 'AP' });
    expect(collector.unknowns.map(item => item.key)).not.toContain('series.1.laterality');
  });

  it('is demanded for a paired region', () => {
    const collector = derive({ BodyPartExamined: 'KNEE' });
    expect(collector.unknowns.map(item => item.key)).toContain('series.1.laterality');
  });

  it('reads Russian words', () => {
    expect(toLaterality('правая')).toBe('R');
    expect(toLaterality('ЛЕВАЯ')).toBe('L');
    expect(toLaterality('')).toBeNull();
  });
});

describe('body part', () => {
  it('is a tag fact when present', () => {
    const collector = derive({ BodyPartExamined: 'CHEST' });
    expect(factValue(collector, 'series.1.bodyPart')).toMatchObject({
      value: 'CHEST',
      source: 'tag',
      from: 'BodyPartExamined',
      tagPath: '(0018,0015)',
    });
  });

  it('canonicalizes free text in the tag', () => {
    expect(normalizeBodyPart('грудная клетка')).toBe('CHEST');
  });

  it('guesses from Russian and English descriptions', () => {
    expect(guessBodyPart('Обзорная ОГК')?.canonical).toBe('CHEST');
    expect(guessBodyPart('Rg грудной клетки')?.canonical).toBe('CHEST');
    expect(guessBodyPart('KNEE AP RIGHT')?.canonical).toBe('KNEE');
    expect(guessBodyPart('поясничный отдел')?.canonical).toBe('LUMBAR SPINE');
  });

  it('prefers the spine over the chest for a spine description', () => {
    expect(guessBodyPart('грудной отдел позвоночника')?.canonical).toBe('THORACIC SPINE');
  });

  it('is a heuristic fact, not a tag fact, when guessed', () => {
    const collector = derive({}, 'series.1', 'Обзорная ОГК');
    expect(factValue(collector, 'series.1.bodyPart')).toMatchObject({
      value: 'CHEST',
      source: 'heuristic',
    });
  });

  it('becomes an unknown when neither tag nor text helps', () => {
    const collector = derive({}, 'series.1', 'study without words');
    expect(collector.unknowns.map(item => item.key)).toContain('series.1.bodyPart');
  });
});

describe('geometry and VoI', () => {
  it('records spacing and its tag path', () => {
    const collector = derive({ PixelSpacing: [0.139, 0.139] });
    expect(factValue(collector, 'series.1.geometry.pixelSpacingMm')).toMatchObject({
      value: '0.139 x 0.139',
      source: 'tag',
      from: 'PixelSpacing',
      tagPath: '(0028,0030)',
    });
  });

  it('derives spacing from ImagerPixelSpacing', () => {
    const collector = derive({ ImagerPixelSpacing: [0.143, 0.143] });
    expect(factValue(collector, 'series.1.geometry.pixelSpacingMm')).toMatchObject({
      value: '0.143 x 0.143',
      source: 'derived',
    });
  });

  it('marks missing spacing as an unknown', () => {
    const collector = derive({});
    expect(collector.unknowns.map(item => item.key)).toContain('series.1.geometry.pixelSpacingMm');
  });

  it('records where the window came from', () => {
    expect(
      factValue(
        derive({ WindowCenter: 2048, WindowWidth: 4096 }),
        'series.1.presentation.voiOrigin'
      )?.value
    ).toBe('dicom-tag');

    expect(factValue(derive({}), 'series.1.presentation.voiOrigin')?.value).toBe('percentile');
  });
});

describe('fact provenance rules', () => {
  it('every tag fact has a tag path', () => {
    const collector = derive({
      ViewPosition: 'AP',
      BodyPartExamined: 'CHEST',
      KVP: 120,
      PixelSpacing: [0.1, 0.1],
    });

    collector.facts
      .filter(fact => fact.source === 'tag')
      .forEach(fact => expect(fact.tagPath).toBeTruthy());
  });

  it('every heuristic fact has a confidence', () => {
    const collector = derive({}, 'series.1', 'CHEST AP');

    collector.facts
      .filter(fact => fact.source === 'heuristic')
      .forEach(fact => expect(fact.confidence).toBeGreaterThan(0));
  });

  it('does not emit the same key twice', () => {
    const collector = derive({ ViewPosition: 'AP', BodyPartExamined: 'CHEST' });
    const keys = collector.facts.map(fact => fact.key);

    expect(new Set(keys).size).toBe(keys.length);
  });

  it('does not list a key both as fact and as unknown', () => {
    const collector = derive({ BodyPartExamined: 'KNEE' });
    const factKeys = new Set(collector.facts.map(fact => fact.key));

    collector.unknowns.forEach(unknown => expect(factKeys.has(unknown.key)).toBe(false));
  });
});
