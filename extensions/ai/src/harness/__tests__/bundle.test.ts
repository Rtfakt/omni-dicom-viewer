import { validateBundle } from '../schema/validate';
import { buildBundle, buildRawDump } from '../bundle/buildBundle';
import { renderStudyImages } from '../render/renderStudy';
import { resolveModelProfile } from '../schema/modelProfile';
import { anonymizeInstances } from '../normalize/anonymize';
import { normalizeStudy } from '../normalize/study';
import { makeChestStudy, makeInstance } from './support';
import type { PrivacyReport, StudyContextBundle } from '../schema/bundle';

const SALT = 'unit-test-salt';

function privacy(overrides: Partial<PrivacyReport> = {}): PrivacyReport {
  return {
    profile: 'basic',
    removedTags: 0,
    emptiedTags: 0,
    privateTagsRemoved: 0,
    uidsRemapped: true,
    burnedInAnnotation: 'no',
    pixelRedactionApplied: false,
    overrides: [],
    ...overrides,
  };
}

function buildTestBundle(): StudyContextBundle {
  const instances = makeChestStudy();
  const rendered = renderStudyImages({
    instances,
    profile: resolveModelProfile('conservative-1568'),
  });

  return buildBundle({
    instances,
    images: rendered.images.map(image => image.manifest),
    privacy: privacy(),
    generatedAt: '2026-01-01T00:00:00.000Z',
  });
}

describe('buildBundle', () => {
  it('produces a bundle that passes validation', () => {
    const bundle = buildTestBundle();
    const result = validateBundle(bundle);

    expect(result.errors).toEqual([]);
    expect(result.valid).toBe(true);
  });

  it('is deterministic: same input, same bundleId', () => {
    const first = buildTestBundle();
    const second = buildTestBundle();

    expect(first.bundleId).toBe(second.bundleId);
    expect(first.bundleId).toHaveLength(64);
  });

  it('scopes every series of the study', () => {
    const bundle = buildTestBundle();

    expect(bundle.scope).toEqual({
      level: 'study',
      seriesSelection: 'all',
      frameSelection: 'all',
    });
    expect(bundle.series).toHaveLength(2);
  });

  it('keeps per-series projections apart', () => {
    const bundle = buildTestBundle();

    expect(bundle.series.map(series => series.viewPosition)).toEqual(['AP', 'LL']);
    expect(bundle.facts.map(fact => fact.key)).toEqual(
      expect.arrayContaining(['series.1.viewPosition', 'series.2.viewPosition'])
    );
  });

  it('writes the annotations section even when there are none', () => {
    const bundle = buildTestBundle();

    expect(bundle.annotations).toEqual({ measurements: [], transformedTo: [] });
  });

  it('omits raw unless asked', () => {
    expect(buildTestBundle().raw).toBeUndefined();
  });

  it('includes raw when asked', () => {
    const instances = makeChestStudy();
    const bundle = buildBundle({
      instances,
      images: [],
      privacy: privacy(),
      raw: buildRawDump(instances),
    });

    expect(bundle.raw?.instances).toHaveLength(2);
    expect(bundle.raw?.instances[0].tags.ViewPosition.value).toBe('AP');
    expect(bundle.raw?.instances[0].tags.PixelData.value).toMatch(/^\[binary/);
  });
});

describe('validateBundle', () => {
  it('rejects a wrong schema version', () => {
    const bundle = { ...buildTestBundle(), schemaVersion: '2.0.0' };
    const result = validateBundle(bundle);

    expect(result.valid).toBe(false);
    expect(result.errors.join('\n')).toMatch(/schemaVersion/);
  });

  it('rejects a subset scope until selection exists', () => {
    const bundle = buildTestBundle();
    const result = validateBundle({
      ...bundle,
      scope: { ...bundle.scope, frameSelection: 'subset' },
    });

    expect(result.valid).toBe(false);
    expect(result.errors.join('\n')).toMatch(/subset/);
  });

  it('rejects a bundle whose series do not match the study card', () => {
    const bundle = buildTestBundle();
    const result = validateBundle({
      ...bundle,
      study: { ...bundle.study, seriesCount: 5 },
    });

    expect(result.valid).toBe(false);
    expect(result.errors.join('\n')).toMatch(/seriesCount/);
  });

  it('rejects an unknown that is also a fact', () => {
    const bundle = buildTestBundle();
    const result = validateBundle({
      ...bundle,
      unknowns: [
        ...bundle.unknowns,
        { key: bundle.facts[0].key, reason: 'absent', mustNotGuess: true },
      ],
    });

    expect(result.valid).toBe(false);
    expect(result.errors.join('\n')).toMatch(/facts also define it/);
  });

  it('rejects a heuristic fact without confidence', () => {
    const bundle = buildTestBundle();
    const result = validateBundle({
      ...bundle,
      facts: [{ key: 'x', value: 1, source: 'heuristic', from: 'heuristic:text' }],
      unknowns: [],
    });

    expect(result.valid).toBe(false);
    expect(result.errors.join('\n')).toMatch(/confidence/);
  });

  it('rejects burned-in without an override', () => {
    const bundle = buildTestBundle();
    const result = validateBundle({
      ...bundle,
      privacy: privacy({ burnedInAnnotation: 'yes' }),
    });

    expect(result.valid).toBe(false);
    expect(result.errors.join('\n')).toMatch(/burned-in/);
  });

  it('accepts burned-in with a recorded override', () => {
    const bundle = buildTestBundle();
    const result = validateBundle({
      ...bundle,
      privacy: privacy({
        burnedInAnnotation: 'yes',
        overrides: [{ key: 'BurnedInAnnotation', reason: 'operator', by: 'operator' }],
      }),
    });

    expect(result.errors).toEqual([]);
  });

  it('rejects duplicate series uids and duplicate render ids', () => {
    const bundle = buildTestBundle();
    const duplicatedSeries = validateBundle({
      ...bundle,
      series: [bundle.series[0], bundle.series[0]],
      study: { ...bundle.study, seriesCount: 2, instanceCount: bundle.study.instanceCount },
    });

    expect(duplicatedSeries.valid).toBe(false);

    const duplicatedImages = validateBundle({
      ...bundle,
      images: [bundle.images[0], { ...bundle.images[1], renderId: bundle.images[0].renderId }],
    });

    expect(duplicatedImages.valid).toBe(false);
    expect(duplicatedImages.errors.join('\n')).toMatch(/renderId/);
  });
});

describe('normalizeStudy', () => {
  it('keeps study-level counts consistent with the series', () => {
    const normalized = normalizeStudy(makeChestStudy());

    expect(normalized.study.seriesCount).toBe(2);
    expect(normalized.study.instanceCount).toBe(2);
    expect(normalized.study.modalities).toEqual(['CR']);
  });

  it('formats dates and times', () => {
    const normalized = normalizeStudy([
      makeInstance({ tags: { StudyDate: '20260114', StudyTime: '101500' } }),
    ]);

    expect(normalized.study.studyDate).toBe('2026-01-14');
    expect(normalized.study.studyTime).toBe('10:15:00');
  });

  it('keeps a multi-frame series as one series with several frames', () => {
    const normalized = normalizeStudy([makeInstance({ numberOfFrames: 3, pixelFrames: [] })]);

    expect(normalized.series[0].frameCount).toBe(3);
    expect(normalized.series[0].instanceCount).toBe(1);
  });
});

describe('anonymizeInstances', () => {
  it('removes identifying text and remaps uids', () => {
    const instances = makeChestStudy();
    const result = anonymizeInstances(instances, {
      profile: 'basic',
      uids: 'remap',
      salt: SALT,
    });

    const first = result.instances[0];

    expect(first.tags.PatientName).toBe('');
    expect(first.tags.AccessionNumber).toBe('');
    expect(first.tags.InstitutionName).toBe('');
    expect(first.studyInstanceUID.startsWith('2.25.')).toBe(true);
    expect(first.sopInstanceUID.startsWith('2.25.')).toBe(true);
    expect(result.privacy.uidsRemapped).toBe(true);
    expect(result.privacy.emptiedTags).toBeGreaterThan(0);
  });

  it('pseudonymizes the patient id so studies still group', () => {
    const [first, second] = anonymizeInstances(makeChestStudy(), {
      profile: 'basic',
      uids: 'remap',
      salt: SALT,
    }).instances;

    expect(first.tags.PatientID).toMatch(/^ANON-/);
    expect(first.tags.PatientID).toBe(second.tags.PatientID);
    expect(first.tags.PatientID).not.toBe('P-1');
  });

  it('drops private tags', () => {
    const instances = [
      makeInstance({
        tags: { Modality: 'CR' },
      }),
    ];

    instances[0].tags['00090010'] = 'ACME PRIVATE PAYLOAD';

    const result = anonymizeInstances(instances, {
      profile: 'basic',
      uids: 'remap',
      salt: SALT,
    });

    expect(result.instances[0].tags['00090010']).toBeUndefined();
  });

  it('keeps uids when asked, and says so', () => {
    const result = anonymizeInstances(makeChestStudy(), {
      profile: 'basic',
      uids: 'keep',
      salt: SALT,
    });

    expect(result.instances[0].studyInstanceUID).toBe('1.2.3.4');
    expect(result.privacy.uidsRemapped).toBe(false);
    expect(result.privacy.saltFingerprint).toBeUndefined();
  });

  it('is deterministic for the same salt', () => {
    const first = anonymizeInstances(makeChestStudy(), {
      profile: 'basic',
      uids: 'remap',
      salt: SALT,
    });
    const second = anonymizeInstances(makeChestStudy(), {
      profile: 'basic',
      uids: 'remap',
      salt: SALT,
    });

    expect(first.instances[0].studyInstanceUID).toBe(second.instances[0].studyInstanceUID);
  });

  it('reports burned-in annotation', () => {
    const result = anonymizeInstances([makeInstance({ tags: { BurnedInAnnotation: 'YES' } })], {
      profile: 'basic',
      uids: 'remap',
      salt: SALT,
    });

    expect(result.privacy.burnedInAnnotation).toBe('yes');
  });
});
