import { compileChatPrompt, CHAT_STARTER_QUESTIONS } from '../prompt';
import { normalizeProvider, providerFromPreset } from '../providers';
import { buildBundle } from '../../harness/bundle/buildBundle';
import { renderStudyImages } from '../../harness/render/renderStudy';
import { resolveModelProfile } from '../../harness/schema/modelProfile';
import { makeChestStudy } from '../../harness/__tests__/support';

function bundleOf(instances = makeChestStudy()) {
  const rendered = renderStudyImages({ instances, profile: resolveModelProfile('conservative-1568') });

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

const provider = normalizeProvider({ ...providerFromPreset('openai', 'p'), apiKey: 'k' });

describe('compileChatPrompt', () => {
  it('asks for an answer, not for the report JSON schema', () => {
    const compiled = compileChatPrompt({ bundle: bundleOf(), provider, imageCount: 2 });

    expect(compiled.system).toMatch(/ассистент рентгенолога/);
    expect(compiled.system).not.toMatch(/"paragraphs"/);
  });

  it('carries the study facts and unknowns into the system prompt', () => {
    const bundle = bundleOf();
    const compiled = compileChatPrompt({ bundle, provider, imageCount: 1 });

    expect(compiled.system).toContain('# Серии');
    expect(compiled.system).toContain('# Факты');
    expect(compiled.bundleId).toBe(bundle.bundleId);
  });

  it('describes only the images that are actually attached', () => {
    const bundle = bundleOf();
    const compiled = compileChatPrompt({ bundle, provider, imageCount: 0 });

    expect(compiled.system).toContain('Изображения не приложены.');
    expect(compiled.warnings.join(' ')).toMatch(/только текстовый контекст/);
  });

  it('says so when the profile sends fewer images than the study has', () => {
    const bundle = bundleOf();
    const compiled = compileChatPrompt({ bundle, provider, imageCount: 1 });

    if (bundle.images.length > 1) {
      expect(compiled.warnings.join(' ')).toMatch(/Отправлено 1 из/);
    }
  });

  it('warns that a text-only provider receives no pixels', () => {
    const textOnly = normalizeProvider({
      ...providerFromPreset('deepseek'),
      apiKey: 'k',
      supportsImages: false,
    });
    const compiled = compileChatPrompt({ bundle: bundleOf(), provider: textOnly, imageCount: 0 });

    expect(compiled.warnings.join(' ')).toMatch(/только с текстом/);
  });

  it('handles a missing study without throwing', () => {
    const compiled = compileChatPrompt({ provider, imageCount: 0 });

    expect(compiled.system).toMatch(/Контекст не собран/);
    expect(compiled.bundleId).toBeUndefined();
  });

  it('switches language with the argument', () => {
    const compiled = compileChatPrompt({
      bundle: bundleOf(),
      provider,
      imageCount: 1,
      language: 'en',
    });

    expect(compiled.system).toMatch(/radiology assistant/);
    expect(compiled.system).toContain('# Study');
  });

  it('is deterministic for the same input', () => {
    const bundle = bundleOf();
    const first = compileChatPrompt({ bundle, provider, imageCount: 2 });
    const second = compileChatPrompt({ bundle, provider, imageCount: 2 });

    expect(first.system).toBe(second.system);
    expect(first.estimatedTokens).toBe(second.estimatedTokens);
  });

  it('keeps the system prompt within a sane token budget for a small study', () => {
    const compiled = compileChatPrompt({ bundle: bundleOf(), provider, imageCount: 2 });

    expect(compiled.estimatedTokens).toBeGreaterThan(100);
    expect(compiled.estimatedTokens).toBeLessThan(8000);
  });
});

describe('starter questions', () => {
  it('has both languages for every starter', () => {
    CHAT_STARTER_QUESTIONS.forEach(question => {
      expect(question.ru.trim()).toBeTruthy();
      expect(question.en.trim()).toBeTruthy();
    });
  });

  it('uses unique ids', () => {
    const ids = CHAT_STARTER_QUESTIONS.map(question => question.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
