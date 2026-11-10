/**
 * Scores an answer against a bundle — offline, without calling a model.
 *
 *   node --experimental-loader ./tools/xray-harness/loader.mjs \
 *        tools/xray-harness/eval/score.ts --bundle <dir> [--report <file|dir>]
 *
 * The answer is a `report.json` (or `report.partN.json` for a per-image profile)
 * in the shape the prompt asks for. The command checks the shape, then measures
 * precision, unknown respect, accuracy (if `expected.json` is present) and
 * reproducibility (manifest hashes, optional `--baseline`).
 *
 * Nothing here reaches the network: no model keys, no HTTP, no telemetry.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

import {
  mergeReportParts,
  parseModelReport,
  renderScoreMarkdown,
  scoreReports,
  toScoreJson,
  validateBundle,
  validateModelReport,
} from '../../../extensions/ai/src/harness/index';

import type {
  BaselineSnapshot,
  ExpectedTruth,
  ManifestIntegrity,
  ModelReport,
  ScoreResult,
  StudyContextBundle,
} from '../../../extensions/ai/src/harness/index';

interface Options {
  bundle?: string;
  report?: string;
  expected?: string;
  baseline?: string;
  json: boolean;
  markdownOut?: string;
  minFactPrecision?: number;
  minUnknownRespect?: number;
  minSchemaValidity?: number;
  initReport: boolean;
  verbose: boolean;
  help: boolean;
}

const HELP = `X-ray harness — score a model answer against a bundle (offline)

Usage:
  node --experimental-loader ./tools/xray-harness/loader.mjs \\
    tools/xray-harness/eval/score.ts --bundle <bundleDir> [options]

Options:
  --bundle <dir>          Bundle directory produced by harness:export
  --report <file|dir>     report.json, report.partN.json, or a directory
                          (default: the bundle directory)
  --expected <file>       Ground truth for projection/laterality/body part
                          (default: <bundle>/expected.json if it exists)
  --baseline <dir>        A previously produced bundle dir for the same study;
                          compares bundleId and every image sha256
  --min-fact-precision    Default 0.95
  --min-unknown-respect   Default 0.90
  --min-schema-validity   Default 1.0
  --json                  Print machine-readable JSON instead of markdown
  --markdown <file>       Also write the markdown report to a file
  --init-report           Write a report.json template into the bundle dir and exit
  --verbose               List every file that was read
  --help                  This text

Exit codes: 0 pass, 1 metric/threshold failure or regression, 2 usage error.
`;

async function main(): Promise<number> {
  const options = parseArgs(process.argv.slice(2));

  if (options.help) {
    console.log(HELP);
    return 0;
  }

  if (!options.bundle) {
    console.error('--bundle is required. Use --help for usage.');
    return 2;
  }

  const bundleDir = path.resolve(options.bundle);
  const bundle = await readBundle(bundleDir);

  if (!bundle) {
    console.error(`No bundle.json in ${bundleDir}`);
    return 2;
  }

  const validation = validateBundle(bundle);

  if (!validation.valid) {
    console.error('The bundle itself is invalid; scoring it would measure noise:');
    validation.errors.forEach(error => console.error(`  - ${error}`));
    return 2;
  }

  if (options.initReport) {
    const target = path.join(bundleDir, 'report.json');
    await writeFile(target, `${JSON.stringify(templateReport(bundle), null, 2)}\n`);
    console.log(`wrote ${target}`);
    return 0;
  }

  const reportFiles = await findReportFiles(options.report ?? bundleDir);

  if (!reportFiles.length) {
    console.error(
      `No report.json / report.partN.json in ${options.report ?? bundleDir}.\n` +
        'Run with --init-report to create a template.'
    );
    return 2;
  }

  const reports: ModelReport[] = [];
  const invalid: Array<{ file: string; errors: string[] }> = [];

  for (const file of reportFiles) {
    const text = await readFile(file, 'utf8');
    const parsed = parseModelReport(text);

    if (!parsed.report) {
      invalid.push({ file: path.basename(file), errors: [parsed.error ?? 'unparsable'] });
      continue;
    }

    const shape = validateModelReport(parsed.report);

    if (!shape.valid) {
      invalid.push({ file: path.basename(file), errors: shape.errors });
      continue;
    }

    // A single report may itself be a part; merging handles both cases.
    reports.push(parsed.report);

    if (options.verbose) {
      console.log(
        `read ${path.basename(file)}: ${parsed.report.findings.length} finding(s)` +
          (shape.warnings.length ? ` (${shape.warnings.length} warning(s))` : '')
      );
    }
  }

  const expected = await readExpected(options.expected ?? path.join(bundleDir, 'expected.json'));
  const integrity = await checkManifest(bundleDir);
  const baseline = options.baseline ? await readBaseline(options.baseline) : undefined;

  const result = scoreReports({
    bundle,
    reports: reports.length > 1 ? [mergeReportParts(reports)] : reports,
    reportFiles: reportFiles.length,
    expected,
    integrity,
    baseline,
    thresholds: {
      ...(options.minFactPrecision !== undefined
        ? { factPrecision: options.minFactPrecision }
        : {}),
      ...(options.minUnknownRespect !== undefined
        ? { unknownRespect: options.minUnknownRespect }
        : {}),
      ...(options.minSchemaValidity !== undefined
        ? { schemaValidity: options.minSchemaValidity }
        : {}),
    },
  });

  if (invalid.length) {
    result.notes.push(
      ...invalid.map(item => `rejected ${item.file}: ${item.errors.slice(0, 3).join('; ')}`)
    );
  }

  if (options.verbose) {
    console.log(
      `bundle ${bundle.bundleId.slice(0, 12)}… · ${bundle.series.length} series · ` +
        `${bundle.facts.length} facts · ${bundle.unknowns.length} unknowns`
    );
  }

  const markdown = renderScoreMarkdown(result);

  if (options.markdownOut) {
    await mkdir(path.dirname(path.resolve(options.markdownOut)), { recursive: true });
    await writeFile(options.markdownOut, `${markdown}\n`);
    console.log(`report written to ${options.markdownOut}`);
  }

  console.log(options.json ? JSON.stringify(toScoreJson(result), null, 2) : markdown);

  if (!options.json) {
    console.log(
      `\n${result.passed ? 'PASS' : 'FAIL'} · schema ${formatPercent(result.schemaValidity)} · ` +
        `facts ${formatPercent(result.factPrecision)} · unknowns ${formatPercent(result.unknownRespect)} · ` +
        `repro ${result.reproducible === null ? 'n/a' : result.reproducible ? 'yes' : 'no'}`
    );
  }

  return result.passed ? 0 : 1;
}

async function readBundle(dir: string): Promise<StudyContextBundle | undefined> {
  try {
    return JSON.parse(await readFile(path.join(dir, 'bundle.json'), 'utf8')) as StudyContextBundle;
  } catch {
    return undefined;
  }
}

async function findReportFiles(target: string): Promise<string[]> {
  const info = await stat(target);

  if (info.isFile()) {
    return [target];
  }

  const entries = await readdir(target);
  const files = entries
    .filter(name => /^report(\.part\d+)?\.json$/.test(name))
    .sort((a, b) => {
      const partA = Number(/part(\d+)/.exec(a)?.[1] ?? 0);
      const partB = Number(/part(\d+)/.exec(b)?.[1] ?? 0);
      return partA - partB;
    })
    .map(name => path.join(target, name));

  return files;
}

async function readExpected(file: string): Promise<ExpectedTruth | undefined> {
  try {
    const parsed = JSON.parse(await readFile(file, 'utf8')) as ExpectedTruth;

    return parsed && typeof parsed === 'object' ? parsed : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Recomputes every hash in `manifest.sha256`. A mismatch means the bundle on disk
 * is not the bundle that was scored earlier — or that something modified it.
 */
async function checkManifest(dir: string): Promise<ManifestIntegrity | undefined> {
  let manifest: string;

  try {
    manifest = await readFile(path.join(dir, 'manifest.sha256'), 'utf8');
  } catch {
    return undefined;
  }

  const mismatches: string[] = [];
  let checked = 0;

  for (const line of manifest.split('\n')) {
    const trimmed = line.trim();

    if (!trimmed) {
      continue;
    }

    const separator = trimmed.indexOf('  ');
    const expectedHash = separator === -1 ? '' : trimmed.slice(0, separator);
    const name = separator === -1 ? trimmed : trimmed.slice(separator + 2);

    if (!name) {
      continue;
    }

    checked++;

    try {
      const data = await readFile(path.join(dir, name));
      const actual = createHash('sha256').update(data).digest('hex');

      if (actual !== expectedHash) {
        mismatches.push(name);
      }
    } catch {
      mismatches.push(`${name} (missing)`);
    }
  }

  return { ok: mismatches.length === 0, checked, mismatches };
}

async function readBaseline(dir: string): Promise<BaselineSnapshot | undefined> {
  const bundle = await readBundle(dir);

  if (!bundle) {
    console.error(`--baseline: no bundle.json in ${dir}`);
    return undefined;
  }

  const imageHashes: Record<string, string> = {};
  bundle.images.forEach(image => {
    imageHashes[image.file] = image.sha256;
  });

  return { bundleId: bundle.bundleId, imageHashes };
}

/**
 * A template pre-filled with the study's real facts, so a hand-written golden
 * report starts from what the bundle actually contains.
 */
function templateReport(bundle: StudyContextBundle): Record<string, unknown> {
  const solidFacts = bundle.facts.filter(fact => fact.source !== 'heuristic');

  return {
    region: '',
    paragraphs: [''],
    conclusion: '',
    findings: [],
    limitations: bundle.unknowns.map(unknown => `нет данных: ${unknown.key} (${unknown.reason})`),
    _hint: {
      availableFactKeys: solidFacts.map(fact => fact.key),
      heuristicKeys: bundle.facts.filter(fact => fact.source === 'heuristic').map(fact => fact.key),
      unknownKeys: bundle.unknowns.map(unknown => unknown.key),
      images: bundle.images.map(image => ({
        file: image.file,
        size: `${image.width}x${image.height}`,
        window: `${image.rendering.voi.windowCenter}/${image.rendering.voi.windowWidth}`,
        origin: image.rendering.voi.origin,
      })),
    },
  };
}

function formatPercent(value: number | null): string {
  return value === null ? 'n/a' : `${(value * 100).toFixed(0)}%`;
}

function parseArgs(argv: string[]): Options {
  const options: Options = {
    json: false,
    initReport: false,
    verbose: false,
    help: false,
  };

  for (let index = 0; index < argv.length; index++) {
    const argument = argv[index];
    const next = (): string => {
      const value = argv[++index];

      if (value === undefined) {
        throw new Error(`Missing value for ${argument}`);
      }

      return value;
    };

    switch (argument) {
      case '--bundle':
        options.bundle = next();
        break;
      case '--report':
        options.report = next();
        break;
      case '--expected':
        options.expected = next();
        break;
      case '--baseline':
        options.baseline = next();
        break;
      case '--markdown':
        options.markdownOut = next();
        break;
      case '--min-fact-precision':
        options.minFactPrecision = Number(next());
        break;
      case '--min-unknown-respect':
        options.minUnknownRespect = Number(next());
        break;
      case '--min-schema-validity':
        options.minSchemaValidity = Number(next());
        break;
      case '--json':
        options.json = true;
        break;
      case '--init-report':
        options.initReport = true;
        break;
      case '--verbose':
        options.verbose = true;
        break;
      case '--help':
      case '-h':
        options.help = true;
        break;
      default:
        if (argument.startsWith('--')) {
          throw new Error(`Unknown option ${argument}`);
        }
    }
  }

  return options;
}

main()
  .then(code => {
    process.exitCode = code;
  })
  .catch(error => {
    console.error(error instanceof Error ? error.stack || error.message : error);
    process.exitCode = 1;
  });
