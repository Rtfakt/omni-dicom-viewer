/**
 * @jest-environment node
 *
 * `dcmjs` encodes text with `TextEncoder`, which the jsdom environment used by
 * the rest of the suite does not expose; the SR writer is Node/browser-agnostic,
 * so running it under the Node environment tests the real code path.
 */
import { buildStructuredReport } from '../report/toSr';
import { buildBundle } from '../bundle/buildBundle';
import { renderStudyImages } from '../render/renderStudy';
import { resolveModelProfile } from '../schema/modelProfile';
import { makeChestStudy } from './support';
import type { StudyContextBundle } from '../schema/bundle';
import type { ModelReport } from '../eval/report';

function bundle(): StudyContextBundle {
  const instances = makeChestStudy();
  const rendered = renderStudyImages({
    instances,
    profile: resolveModelProfile('conservative-1568'),
  });

  return buildBundle({
    instances,
    images: rendered.images.map(image => image.manifest),
    privacy: {
      profile: 'basic',
      removedTags: 0,
      emptiedTags: 0,
      privateTagsRemoved: 0,
      uidsRemapped: true,
      burnedInAnnotation: 'no',
      pixelRedactionApplied: false,
      overrides: [],
    },
    generatedAt: '2026-01-01T00:00:00.000Z',
  });
}

const report: ModelReport = {
  region: 'Rо ОГК (обзорная прямая):',
  paragraphs: ['Легкие без очаговых теней.', 'Сердце не увеличено.'],
  conclusion: 'ЗАКЛЮЧЕНИЕ: без патологии.',
  findings: [],
  limitations: ['нет латеральной проекции'],
};

describe('buildStructuredReport', () => {
  it('writes a Comprehensive SR with the referenced series', () => {
    const source = bundle();
    const sr = buildStructuredReport(source, { report });
    const text = Buffer.from(sr.bytes).toString('latin1');

    expect(text).toContain('1.2.840.10008.5.1.4.1.1.88.33');
    expect(text).toContain('SR');
    expect(text).toContain('CONTAINER');
    expect(text).toContain(source.study.studyInstanceUID);
    // Both source series are referenced: the document belongs to the study.
    source.series.forEach(series => expect(text).toContain(series.seriesInstanceUID));
  });

  it('declares UTF-8 and writes cyrillic as UTF-8 bytes', () => {
    const sr = buildStructuredReport(bundle(), { report });
    const bytes = Buffer.from(sr.bytes);

    expect(bytes.includes(Buffer.from('ISO_IR 192'))).toBe(true);
    expect(bytes.includes(Buffer.from('ЗАКЛЮЧЕНИЕ', 'utf8'))).toBe(true);
  });

  it('is deterministic for the same bundle', () => {
    const source = bundle();
    const first = buildStructuredReport(source, { report });
    const second = buildStructuredReport(source, { report });

    expect(first.sopInstanceUID).toBe(second.sopInstanceUID);
    expect(first.seriesInstanceUID).toBe(second.seriesInstanceUID);
    expect(Buffer.from(first.bytes).equals(Buffer.from(second.bytes))).toBe(true);
  });

  it('accepts plain text instead of a report object', () => {
    const sr = buildStructuredReport(bundle(), {
      region: 'Правое колено',
      paragraphs: ['Костной патологии нет.'],
      conclusion: 'Без особенностей.',
    });
    const text = Buffer.from(sr.bytes).toString('latin1');

    expect(sr.warnings).toEqual([]);
    expect(text).toContain('TEXT');
  });

  it('warns instead of writing an empty document silently', () => {
    const sr = buildStructuredReport(bundle(), {});

    expect(sr.warnings.join(' ')).toMatch(/no text/);
  });

  it('stays under the 64-character UID limit', () => {
    const sr = buildStructuredReport(bundle(), { report });

    expect(sr.sopInstanceUID.length).toBeLessThanOrEqual(64);
    expect(sr.sopInstanceUID.startsWith('2.25.')).toBe(true);
  });
});
