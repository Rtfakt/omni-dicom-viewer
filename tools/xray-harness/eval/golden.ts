/**
 * Golden runner: the regression gate for the data layer.
 *
 * For every case in `extensions/ai/src/harness/__golden__/cases.json` it:
 *   1. runs the same pipeline the CLI runs, on the committed synthetic fixtures;
 *   2. compares `bundleId` and every image `sha256` with the recorded values;
 *   3. scores the hand-written `report.json` for that case.
 *
 *   node --experimental-loader ./tools/xray-harness/loader.mjs \
 *        tools/xray-harness/eval/golden.ts [--update] [--verbose]
 *
 * `--update` rewrites the recorded ids and hashes; use it only when the change is
 * intentional, and read the diff before committing.
 *
 * Fixtures are generated on the fly into a temporary directory, so no DICOM bytes
 * are committed — only the hashes that prove they render the same way.
 */
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  renderScoreMarkdown,
  resolveModelProfile,
  scoreReports,
  validateBundle,
  validateModelReport,
} from '../../../extensions/ai/src/harness/index';

import { buildStudyBundle, readDicomFolder } from '../pipeline';
import { writeFixtures } from '../fixtures';

import type { ExpectedTruth, ModelReport } from '../../../extensions/ai/src/harness/index';
import type { StudyGroup } from '../pipeline';

export interface GoldenCase {
  name: string;
  /** File under the generated fixtures directory. */
  fixture: string;
  /** Which profile to render with. */
  profile: string;
  allowBurnedIn?: boolean;
  keepMono1?: boolean;
  /** Recorded expectations; `--update` rewrites them. */
  expected: {
    bundleId: string;
    images: Record<string, string>;
  };
  /** Ground truth for projection/laterality/body part. */
  truth?: ExpectedTruth;
  /** The answer being scored, as produced by a human or a model. */
  report: ModelReport;
}

export interface GoldenFile {
  salt: string;
  cases: GoldenCase[];
}

const HERE = path.dirname(fileURLToPath(import.meta.url));
const GOLDEN_DIR = path.join(
  HERE,
  '..',
  '..',
  '..',
  'extensions',
  'ai',
  'src',
  'harness',
  '__golden__'
);
const CASES_PATH = path.join(GOLDEN_DIR, 'cases.json');

async function main(): Promise<number> {
  const update = process.argv.includes('--update');
  const verbose = process.argv.includes('--verbose');

  const golden = JSON.parse(await readFile(CASES_PATH, 'utf8')) as GoldenFile;
  const fixtureRoot = await mkdtemp(path.join(os.tmpdir(), 'xray-golden-'));

  let failures = 0;

  try {
    await writeFixtures(fixtureRoot);

    const { studies } = await readDicomFolder(fixtureRoot);
    const byFixture = indexByFixture(studies);

    for (const testCase of golden.cases) {
      const group = byFixture.get(testCase.fixture);

      if (!group) {
        console.error(`✗ ${testCase.name}: fixture "${testCase.fixture}" not found`);
        failures++;
        continue;
      }

      if (!(await runCase(testCase, group, golden.salt, update, verbose))) {
        failures++;
      }
    }
  } finally {
    await rm(fixtureRoot, { recursive: true, force: true });
  }

  if (update) {
    await writeFile(CASES_PATH, `${JSON.stringify(golden, null, 2)}\n`);
    console.log(`\nupdated ${CASES_PATH}`);
  }

  console.log(
    `\n${golden.cases.length - failures}/${golden.cases.length} golden case(s) passed` +
      (update ? ' (expectations were rewritten)' : '')
  );

  return failures ? 1 : 0;
}

async function runCase(
  testCase: GoldenCase,
  group: StudyGroup,
  salt: string,
  update: boolean,
  verbose: boolean
): Promise<boolean> {
  const built = buildStudyBundle(group, {
    profile: resolveModelProfile(testCase.profile),
    salt,
    uids: 'remap',
    allowBurnedIn: testCase.allowBurnedIn,
    keepMono1: testCase.keepMono1,
    // A fixed timestamp keeps `generatedAt` out of the comparison: it is
    // excluded from bundleId, and the images do not depend on it.
    generatedAt: '2026-01-01T00:00:00.000Z',
  });

  if (built.blocked) {
    console.error(`✗ ${testCase.name}: blocked (${built.blocked})`);
    return false;
  }

  const { bundle, rendered } = built;
  const validation = validateBundle(bundle);

  if (!validation.valid) {
    console.error(`✗ ${testCase.name}: bundle invalid`);
    validation.errors.forEach(error => console.error(`   - ${error}`));
    return false;
  }

  const problems: string[] = [];
  const hashes: Record<string, string> = {};
  rendered.images.forEach(image => {
    hashes[image.manifest.file] = image.manifest.sha256;
  });

  if (update) {
    testCase.expected = { bundleId: bundle.bundleId, images: hashes };
  } else {
    if (testCase.expected.bundleId !== bundle.bundleId) {
      problems.push(
        `bundleId ${bundle.bundleId.slice(0, 12)}… != recorded ${testCase.expected.bundleId.slice(0, 12)}…`
      );
    }

    const files = new Set([...Object.keys(hashes), ...Object.keys(testCase.expected.images)]);
    files.forEach(file => {
      if (hashes[file] !== testCase.expected.images[file]) {
        problems.push(`${file}: sha256 differs`);
      }
    });
  }

  const shape = validateModelReport(testCase.report);

  if (!shape.valid) {
    problems.push(`report.json is malformed: ${shape.errors.slice(0, 2).join('; ')}`);
  }

  const score = scoreReports({
    bundle,
    reports: [testCase.report],
    reportFiles: 1,
    expected: testCase.truth,
    integrity: { ok: true, checked: 0, mismatches: [] },
  });

  if (!score.passed) {
    problems.push('score did not pass');
  }

  const mark = problems.length ? '✗' : '✓';
  console.log(
    `${mark} ${testCase.name}: ${bundle.series.length} series, ${rendered.images.length} image(s), ` +
      `facts ${bundle.facts.length}, unknowns ${bundle.unknowns.length}, ` +
      `factPrecision ${score.factPrecision === null ? 'n/a' : score.factPrecision.toFixed(2)}, ` +
      `unknownRespect ${score.unknownRespect === null ? 'n/a' : score.unknownRespect.toFixed(2)}`
  );

  problems.forEach(problem => console.log(`   - ${problem}`));

  if (verbose || problems.length) {
    console.log(
      renderScoreMarkdown(score)
        .split('\n')
        .map(line => (line ? `   | ${line}` : '   |'))
        .join('\n')
    );
  }

  return problems.length === 0;
}

/**
 * Maps `chest/cr_chest_ap.dcm` and the folder `chest` to the study group it
 * belongs to, so a case can name either a file or a fixture folder.
 */
function indexByFixture(studies: Map<string, StudyGroup>): Map<string, StudyGroup> {
  const index = new Map<string, StudyGroup>();

  studies.forEach((group, studyUID) => {
    group.instances.forEach(instance => {
      const relative = (instance.sourceUri ?? '').replace(/^dicomfile:/, '');
      const top = relative.split('/')[0];

      if (relative) {
        index.set(relative, group);
      }

      if (top) {
        index.set(top, group);
      }
    });

    // Also reachable by the study UID itself, for cases that prefer it.
    index.set(studyUID, group);
  });

  return index;
}

main()
  .then(code => {
    process.exitCode = code;
  })
  .catch(error => {
    console.error(error instanceof Error ? error.stack || error.message : error);
    process.exitCode = 1;
  });
