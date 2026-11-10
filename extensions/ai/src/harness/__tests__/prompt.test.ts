import { compilePrompt, estimateTokens, renderPromptText } from '../prompt/compilePrompt';
import { buildBundle } from '../bundle/buildBundle';
import { renderStudyImages } from '../render/renderStudy';
import { normalizeProfile, resolveModelProfile } from '../schema/modelProfile';
import { makeChestStudy, makeInstance } from './support';

function bundleOf(instances = makeChestStudy(), profileId = 'conservative-1568') {
  const rendered = renderStudyImages({ instances, profile: resolveModelProfile(profileId) });

  return buildBundle({
    instances,
    images: rendered.images.map(image => image.manifest),
    privacy: {
      profile: 'basic',
      removedTags: 0,
      emptiedTags: 1,
      privateTagsRemoved: 0,
      uidsRemapped: true,
      burnedInAnnotation: 'no',
      pixelRedactionApplied: false,
      overrides: [],
    },
    generatedAt: '2026-01-01T00:00:00.000Z',
  });
}

describe('model profiles', () => {
  it('resolves a known profile by id', () => {
    expect(resolveModelProfile('small-vlm-768').maxImageSidePx).toBe(768);
  });

  it('fails loudly on an unknown profile', () => {
    expect(() => resolveModelProfile('nope')).toThrow(/Unknown model profile/);
  });

  it('clamps nonsense values instead of producing a zero-size image', () => {
    const profile = normalizeProfile({
      id: 'x',
      label: 'x',
      supportsImages: true,
      maxImagesPerRequest: 0,
      maxImageSidePx: 0,
      imageFormat: 'png',
      maxContextTokens: 0,
      supportsJsonMode: false,
    });

    expect(profile.maxImageSidePx).toBe(64);
    expect(profile.maxImagesPerRequest).toBe(1);
    expect(profile.maxContextTokens).toBe(512);
  });

  it('forces zero images for a text-only profile', () => {
    const profile = normalizeProfile({
      ...resolveModelProfile('conservative-1568'),
      supportsImages: false,
    });

    expect(profile.maxImagesPerRequest).toBe(0);
  });
});

describe('compilePrompt', () => {
  it('separates facts, assumptions and unknowns', () => {
    const bundle = bundleOf([
      makeInstance({
        tags: {
          Modality: 'CR',
          SeriesDescription: 'CHEST AP',
          PixelSpacing: [0.139, 0.139],
        },
      }),
    ]);

    const prompt = compilePrompt({
      bundle,
      model: resolveModelProfile('conservative-1568'),
      language: 'ru',
    });

    expect(prompt.user).toContain('# Факты');
    expect(prompt.user).toContain('# Неизвестно');
    expect(prompt.user).toContain('series.1.viewPosition');
    expect(prompt.user).toContain('заполнять запрещено');
  });

  it('marks heuristic facts apart from solid ones', () => {
    const bundle = bundleOf([
      makeInstance({ tags: { Modality: 'CR', SeriesDescription: 'CHEST AP' } }),
    ]);

    const prompt = compilePrompt({
      bundle,
      model: resolveModelProfile('conservative-1568'),
    });

    expect(prompt.user).toContain('# Предположения');
    expect(prompt.user).toContain('нельзя утверждать как факт');
  });

  it('lists the images with their rendering', () => {
    const prompt = compilePrompt({
      bundle: bundleOf(),
      model: resolveModelProfile('conservative-1568'),
    });

    expect(prompt.imageRefs).toHaveLength(2);
    expect(prompt.user).toContain('img_01');
    expect(prompt.user).toContain('dicom-tag');
  });

  it('drops images for a text-only profile and says why', () => {
    const prompt = compilePrompt({
      bundle: bundleOf(),
      model: resolveModelProfile('text-only'),
    });

    expect(prompt.imageRefs).toEqual([]);
    expect(prompt.truncated.join(' ')).toMatch(/text-only/);
    expect(prompt.user).toContain('Изображения не приложены');
  });

  it('truncates a study that exceeds the per-request image limit', () => {
    const prompt = compilePrompt({
      bundle: bundleOf(),
      model: resolveModelProfile('small-vlm-768'),
    });

    expect(prompt.imageRefs).toHaveLength(1);
    expect(prompt.truncated.join(' ')).toMatch(/1 of 2/);
  });

  it('carries the bundle id and profile id for comparison', () => {
    const prompt = compilePrompt({
      bundle: bundleOf(),
      model: resolveModelProfile('small-vlm-768'),
    });

    expect(prompt.bundleId).toHaveLength(64);
    expect(prompt.modelProfileId).toBe('small-vlm-768');
    expect(prompt.schemaVersion).toBe('1.0.0');
  });

  it('writes an english prompt on request', () => {
    const prompt = compilePrompt({
      bundle: bundleOf(),
      model: resolveModelProfile('conservative-1568'),
      language: 'en',
    });

    expect(prompt.system).toContain('radiology assistant');
    expect(prompt.user).toContain('# Facts');
  });

  it('is deterministic', () => {
    const bundle = bundleOf();
    const first = compilePrompt({ bundle, model: resolveModelProfile('conservative-1568') });
    const second = compilePrompt({ bundle, model: resolveModelProfile('conservative-1568') });

    expect(first.user).toBe(second.user);
    expect(first.estimatedTokens).toBe(second.estimatedTokens);
  });
});

describe('estimateTokens', () => {
  it('counts cyrillic heavier than latin', () => {
    const cyrillic = estimateTokens('Грудная клетка без особенностей');
    const latin = estimateTokens('Chest without findings at all');

    expect(cyrillic).toBeGreaterThan(latin);
  });

  it('never returns zero', () => {
    expect(estimateTokens('')).toBe(1);
  });
});

describe('renderPromptText', () => {
  it('is a single pasteable document with meta', () => {
    const prompt = compilePrompt({
      bundle: bundleOf(),
      model: resolveModelProfile('conservative-1568'),
    });
    const text = renderPromptText(prompt);

    expect(text).toContain('[system]');
    expect(text).toContain('[user]');
    expect(text).toContain('[images]');
    expect(text).toContain('[meta]');
    expect(text).toContain(`bundle=${prompt.bundleId}`);
  });
});
