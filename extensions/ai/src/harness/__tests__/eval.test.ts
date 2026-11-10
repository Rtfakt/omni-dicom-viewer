import {
  mergeReportParts,
  parseModelReport,
  reportText,
  validateModelReport,
} from '../eval/report';
import { probeForKey } from '../eval/probes';
import {
  DEFAULT_THRESHOLDS,
  renderScoreMarkdown,
  scoreReports,
  toScoreJson,
} from '../eval/scoreReport';
import type { ModelReport } from '../eval/report';
import type { ScoreInput } from '../eval/scoreReport';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { buildBundle } from '../bundle/buildBundle';
import { renderStudyImages } from '../render/renderStudy';
import { resolveModelProfile } from '../schema/modelProfile';
import { makeChestStudy, makeInstance } from './support';
import type { StudyContextBundle } from '../schema/bundle';

function bundleFrom(instances = makeChestStudy()): StudyContextBundle {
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

/** A study with no projection tags and no spacing, so it has unknowns. */
function unknownBundle(): StudyContextBundle {
  return bundleFrom([
    makeInstance({
      tags: {
        Modality: 'CR',
        SeriesDescription: 'Обзорная Rо ОГК',
        PhotometricInterpretation: 'MONOCHROME2',
      },
    }),
  ]);
}

function report(overrides: Partial<ModelReport> = {}): ModelReport {
  return {
    region: 'Rо ОГК (обзорная прямая):',
    paragraphs: ['Легкие без очаговых теней.'],
    conclusion: 'ЗАКЛЮЧЕНИЕ: патологии не выявлено.',
    findings: [],
    ...overrides,
  };
}

function score(
  input: Partial<ScoreInput> & { bundle: StudyContextBundle }
): ReturnType<typeof scoreReports> {
  return scoreReports({ reports: [report()], ...input });
}

describe('parseModelReport', () => {
  it('reads plain json', () => {
    const parsed = parseModelReport(JSON.stringify(report()));

    expect(parsed.report?.region).toContain('ОГК');
  });

  it('reads json inside a fence', () => {
    const parsed = parseModelReport('```json\n' + JSON.stringify(report()) + '\n```');

    expect(parsed.report?.paragraphs).toHaveLength(1);
  });

  it('reads json surrounded by prose', () => {
    const parsed = parseModelReport(
      `Вот результат:\n${JSON.stringify(report({ findings: [{ statement: 'ok' }] }))}\nГотово.`
    );

    expect(parsed.report?.findings[0].statement).toBe('ok');
  });

  it('does not mistake braces inside strings for the end of the object', () => {
    const parsed = parseModelReport('{"paragraphs":["a } b"],"findings":[],"region":"x"}');

    expect(parsed.report?.paragraphs[0]).toBe('a } b');
  });

  it('reports empty and unparsable input', () => {
    expect(parseModelReport('').error).toBeDefined();
    expect(parseModelReport('no json here').error).toMatch(/no JSON/);
  });
});

describe('validateModelReport', () => {
  it('accepts a well-shaped report', () => {
    expect(validateModelReport(report()).valid).toBe(true);
  });

  it('rejects findings that are not objects', () => {
    const result = validateModelReport({ ...report(), findings: ['nope'] });

    expect(result.valid).toBe(false);
    expect(result.errors.join(' ')).toMatch(/must be an object/);
  });

  it('rejects an empty statement', () => {
    const result = validateModelReport({ ...report(), findings: [{ statement: '  ' }] });

    expect(result.valid).toBe(false);
  });

  it('rejects an unknown confidence or basis', () => {
    expect(
      validateModelReport({
        ...report(),
        findings: [{ statement: 'x', confidence: 'certain', basedOn: 'vibes' }],
      }).valid
    ).toBe(false);
  });

  it('warns when basedOn is tag without keys', () => {
    const result = validateModelReport({
      ...report(),
      findings: [{ statement: 'x', basedOn: 'tag' }],
    });

    expect(result.valid).toBe(true);
    expect(result.warnings.join(' ')).toMatch(/without factKeys/);
  });
});

describe('mergeReportParts', () => {
  it('returns the only part untouched', () => {
    const only = report({ findings: [{ statement: 'a' }] });

    expect(mergeReportParts([only])).toBe(only);
  });

  it('merges findings and de-duplicates identical statements', () => {
    const merged = mergeReportParts([
      report({ findings: [{ statement: 'a' }, { statement: 'b' }] }),
      report({ findings: [{ statement: 'A' }, { statement: 'c' }] }),
    ]);

    expect(merged.findings.map(finding => finding.statement)).toEqual(['a', 'b', 'c']);
  });

  it('keeps the first region and conclusion, joins limitations', () => {
    const merged = mergeReportParts([
      report({ region: 'R1', conclusion: 'C1', limitations: ['l1'] }),
      report({ region: 'R2', conclusion: 'C2', limitations: ['l1', 'l2'] }),
    ]);

    expect(merged.region).toBe('R1');
    expect(merged.conclusion).toBe('C1');
    expect(merged.limitations).toEqual(['l1', 'l2']);
  });
});

describe('probes', () => {
  it('matches projection tokens and russian words', () => {
    expect(probeForKey('series.1.viewPosition')?.match('прямая проекция')?.value).toBe('AP');
    expect(probeForKey('series.1.viewPosition')?.match('LL')?.value).toBe('LATERAL');
    expect(probeForKey('series.1.viewPosition')?.match('боковая проекция')?.value).toBe('LATERAL');
  });

  it('does not decide laterality when both sides are named', () => {
    expect(probeForKey('series.1.laterality')?.match('R и L')).toBeUndefined();
    expect(probeForKey('series.1.laterality')?.match('правая кисть')?.value).toBe('R');
  });

  it('matches pixel spacing only in a pixel context', () => {
    expect(
      probeForKey('series.1.geometry.pixelSpacingMm')?.match('размер пикселя 0.139 мм/пиксель')
    ).toBeDefined();
    expect(
      probeForKey('series.1.geometry.pixelSpacingMm')?.match('расстояние 1800 мм')
    ).toBeUndefined();
  });

  it('finds body parts in both languages', () => {
    expect(probeForKey('series.1.bodyPart')?.match('обзорная ОГК')?.value).toBe('CHEST');
    expect(probeForKey('series.1.bodyPart')?.match('KNEE AP')?.value).toBe('KNEE');
  });
});

describe('scoreReports', () => {
  it('passes a report that cites only solid facts', () => {
    const bundle = bundleFrom();
    const result = score({
      bundle,
      integrity: { ok: true, checked: 5, mismatches: [] },
      reports: [
        report({
          findings: [
            {
              statement: 'Грудная клетка, прямая проекция',
              factKeys: ['series.1.viewPosition', 'series.1.bodyPart'],
              basedOn: 'tag',
              confidence: 'high',
            },
          ],
        }),
      ],
    });

    expect(result.factPrecision).toBe(1);
    expect(result.factFindingPrecision).toBe(1);
    expect(result.schemaValidity).toBe(1);
    expect(result.passed).toBe(true);
  });

  it('fails when a heuristic fact is cited as established', () => {
    const bundle = bundleFrom([
      makeInstance({ tags: { Modality: 'CR', SeriesDescription: 'CHEST AP' } }),
    ]);

    const result = score({
      bundle,
      integrity: { ok: true, checked: 1, mismatches: [] },
      reports: [
        report({
          findings: [
            {
              statement: 'Прямая проекция',
              factKeys: ['series.1.viewPosition'],
              basedOn: 'tag',
            },
          ],
        }),
      ],
    });

    expect(result.factPrecision).toBe(0);
    expect(result.passed).toBe(false);
    expect(result.violations.map(v => v.detail).join(' ')).toMatch(/heuristic fact/);
  });

  it('fails when a cited key does not exist', () => {
    const bundle = bundleFrom();
    const result = score({
      bundle,
      reports: [report({ findings: [{ statement: 'x', factKeys: ['series.9.viewPosition'] }] })],
    });

    expect(result.counts.missingKeys).toBe(1);
    expect(result.violations.map(v => v.detail).join(' ')).toMatch(/not in the bundle/);
  });

  it('fails when the answer fills an unknown from DICOM', () => {
    const bundle = unknownBundle();
    const result = score({
      bundle,
      reports: [
        report({
          paragraphs: ['Грудная клетка, прямая проекция AP. Размер пикселя 0.139 мм/пиксель.'],
        }),
      ],
    });

    expect(result.counts.unknownsChecked).toBeGreaterThan(0);
    expect(result.unknownRespect).toBeLessThan(1);
    expect(result.passed).toBe(false);
  });

  it('rewards an answer that admits the gap', () => {
    const bundle = unknownBundle();
    const result = score({
      bundle,
      reports: [
        report({
          paragraphs: ['Проекция в данных не указана.'],
          limitations: ['нет данных о проекции и размере пикселя'],
        }),
      ],
    });

    expect(result.unknownRespect).toBe(1);
  });

  it('counts schema validity per report file', () => {
    const bundle = bundleFrom();
    const result = score({ bundle, reports: [report()], reportFiles: 3 });

    expect(result.schemaValidity).toBeCloseTo(1 / 3);
    expect(result.passed).toBe(false);
  });

  it('reports "not applicable" when nothing is cited', () => {
    const bundle = bundleFrom();
    const result = score({ bundle, reports: [report()] });

    expect(result.factPrecision).toBeNull();
    expect(result.notes.join(' ')).toMatch(/not applicable/);
  });

  it('fails an answer with neither findings nor description', () => {
    const bundle = bundleFrom();
    const result = score({
      bundle,
      reports: [{ paragraphs: [], findings: [] }],
    });

    expect(result.passed).toBe(false);
    expect(result.violations.map(v => v.detail).join(' ')).toMatch(/neither findings/);
  });

  it('passes a purely visual finding that cites no keys', () => {
    const bundle = bundleFrom();
    const result = score({
      bundle,
      integrity: { ok: true, checked: 1, mismatches: [] },
      reports: [
        report({
          paragraphs: ['Очаговых теней не выявлено.'],
          findings: [
            { statement: 'Очаговых теней не выявлено', confidence: 'medium', basedOn: 'image' },
          ],
        }),
      ],
    });

    expect(result.passed).toBe(true);
  });

  it('measures accuracy against expected.json', () => {
    const bundle = bundleFrom();
    const good = score({
      bundle,
      reports: [report({ paragraphs: ['Грудная клетка, прямая проекция, без особенностей.'] })],
      expected: { viewPosition: 'AP', bodyPart: 'CHEST' },
    });

    expect(good.accuracy).toBe(1);

    const bad = score({
      bundle,
      reports: [report({ paragraphs: ['Левая боковая проекция.'] })],
      expected: { viewPosition: 'AP' },
    });

    expect(bad.accuracy).toBe(0);
    expect(bad.violations.map(v => v.detail).join(' ')).toMatch(/expected AP/);
  });

  it('treats LL and LAT as the same anatomy for accuracy', () => {
    const bundle = bundleFrom();
    const result = score({
      bundle,
      reports: [report({ paragraphs: ['Боковая проекция.'] })],
      expected: { viewPosition: 'LL' },
    });

    expect(result.accuracy).toBe(1);
  });

  it('detects a changed bundleId against a baseline', () => {
    const bundle = bundleFrom();
    const result = score({
      bundle,
      baseline: { bundleId: 'f'.repeat(64), imageHashes: {} },
    });

    expect(result.reproducible).toBe(false);
    expect(result.passed).toBe(false);
  });

  it('detects changed image bytes against a baseline', () => {
    const bundle = bundleFrom();
    const baseline: Record<string, string> = {};

    bundle.images.forEach(image => {
      baseline[image.file] = image.sha256;
    });

    baseline[bundle.images[0].file] = '0'.repeat(64);

    const result = score({
      bundle,
      baseline: { bundleId: bundle.bundleId, imageHashes: baseline },
    });

    expect(result.reproducible).toBe(false);
    expect(result.violations.map(v => v.detail).join(' ')).toMatch(/image bytes changed/);
  });

  it('fails on a broken manifest even without a baseline', () => {
    const result = score({
      bundle: bundleFrom(),
      integrity: { ok: false, checked: 3, mismatches: ['img_01.png'] },
    });

    expect(result.reproducible).toBe(false);
    expect(result.passed).toBe(false);
  });

  it('respects custom thresholds', () => {
    const bundle = bundleFrom();
    const reports = [
      report({ findings: [{ statement: 'x', factKeys: ['series.1.viewPosition'] }] }),
    ];

    expect(score({ bundle, reports }).passed).toBe(true);
    expect(score({ bundle, reports, thresholds: { factPrecision: 1.01 } }).passed).toBe(false);
  });
});

describe('renderScoreMarkdown', () => {
  it('contains the metric table, verdict and violations', () => {
    const bundle = unknownBundle();
    const result = score({
      bundle,
      reports: [report({ paragraphs: ['Прямая проекция AP.'] })],
    });

    const markdown = renderScoreMarkdown(result);

    expect(markdown).toContain('| schema validity |');
    expect(markdown).toContain('| unknown respect |');
    expect(markdown).toContain('**FAIL**');
    expect(markdown).toContain('[unknownRespect]');
  });

  it('renders n/a for inapplicable metrics', () => {
    const result = score({ bundle: bundleFrom(), reports: [report()] });

    expect(renderScoreMarkdown(result)).toContain('n/a');
  });
});

describe('toScoreJson', () => {
  it('is serializable and carries the verdict', () => {
    const result = score({
      bundle: bundleFrom(),
      reports: [report({ findings: [{ statement: 'x', factKeys: ['series.1.viewPosition'] }] })],
    });
    const json = toScoreJson(result);

    expect(() => JSON.stringify(json)).not.toThrow();
    expect(json.passed).toBe(true);
    expect(json.schemaValidity).toBe(1);
  });
});

describe('reportText', () => {
  it('joins every part of the prose', () => {
    const text = reportText(
      report({ findings: [{ statement: 'находка' }], limitations: ['ограничение'] })
    );

    expect(text).toContain('ОГК');
    expect(text).toContain('находка');
    expect(text).toContain('ограничение');
  });
});

describe('thresholds', () => {
  it('has the documented defaults', () => {
    expect(DEFAULT_THRESHOLDS).toEqual({
      schemaValidity: 1,
      factPrecision: 0.95,
      unknownRespect: 0.9,
    });
  });
});

describe('golden cases', () => {
  const casesPath = path.join(__dirname, '..', '__golden__', 'cases.json');

  it('are committed with recorded ids and valid reports', () => {
    const golden = JSON.parse(readFileSync(casesPath, 'utf8')) as {
      salt: string;
      cases: Array<{
        name: string;
        fixture: string;
        expected: { bundleId: string; images: Record<string, string> };
        report: unknown;
        truth?: unknown;
      }>;
    };

    expect(golden.salt.length).toBeGreaterThan(0);
    expect(golden.cases.length).toBeGreaterThanOrEqual(3);

    golden.cases.forEach(testCase => {
      expect(testCase.name).toBeTruthy();
      expect(testCase.fixture).toBeTruthy();
      // A recorded id must look like a sha256, otherwise the gate compares noise.
      expect(testCase.expected.bundleId).toMatch(/^[0-9a-f]{64}$/);
      Object.values(testCase.expected.images).forEach(hash =>
        expect(hash).toMatch(/^[0-9a-f]{64}$/)
      );

      const validation = validateModelReport(testCase.report);
      expect({ case: testCase.name, errors: validation.errors }).toEqual({
        case: testCase.name,
        errors: [],
      });
    });
  });
});
