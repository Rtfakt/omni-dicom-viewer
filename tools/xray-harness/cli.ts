/**
 * X-ray harness CLI: DICOM folder → model-ready bundle, offline.
 *
 *   node --experimental-loader ./tools/xray-harness/loader.mjs \
 *        tools/xray-harness/cli.ts --in <dir> --out <dir> [flags]
 *
 * What it does per study:
 *   1. reads every `.dcm` it can parse, drops private tags;
 *   2. de-identifies (basic profile) and remaps UIDs with a local salt;
 *   3. normalizes tags into facts/unknowns and the study/series cards;
 *   4. renders every frame to a deterministic PNG (`pixels-exact`);
 *   5. writes `bundle.json`, the PNGs and a prompt ready to paste elsewhere;
 *   6. validates the bundle and refuses to leave PHI behind.
 *
 * Nothing here calls a model or the network.
 */
import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  assertNoPhi,
  buildStructuredReport,
  compilePrompt,
  createZip,
  listModelProfiles,
  registerModelProfiles,
  renderPromptText,
  resolveModelProfile,
  validateBundle,
} from '../../extensions/ai/src/harness/index';

import type { StudyContextBundle } from '../../extensions/ai/src/harness/index';

import { buildStudyBundle, readDicomFolder } from './pipeline';

interface CliOptions {
  input?: string;
  output?: string;
  profile: string;
  uids: 'remap' | 'keep';
  salt?: string;
  series?: string;
  raw: boolean;
  zip: boolean;
  sr: boolean;
  frameSpacing?: number;
  frameMax?: number;
  now?: string;
  allowBurnedIn: boolean;
  keepMono1: boolean;
  task: 'describe' | 'structured-report';
  language: 'ru' | 'en';
  verbose: boolean;
  listProfiles: boolean;
  help: boolean;
}

const HELP = `X-ray harness — DICOM to a model-ready bundle (offline)

Usage:
  node --experimental-loader ./tools/xray-harness/loader.mjs tools/xray-harness/cli.ts \\
    --in <dicom-dir> --out <output-dir> [options]

Options:
  --in <dir>            Folder with .dcm files (searched recursively)
  --out <dir>           Output folder; one subfolder per study
  --profile <id>        Model profile (default: conservative-1568)
  --list-profiles       Print known profiles and exit
  --uids remap|keep     UID strategy (default: remap)
  --salt <value>        Salt for UID remapping (default: $OMNI_HARNESS_SALT or ~/.omni-xray/salt)
  --series <uid>        Debug: only one series of each study
  --raw                 Also write raw.json (L2 full tag dump)
  --zip                 Also write <bundleId>.zip next to the folder
  --sr                  Also write report.dcm (DICOM SR) from report.json if present
  --frame-spacing <mm>  CT/MR: keep slices ~every N mm (volumetric series only)
  --frame-max <n>       CT/MR: keep at most N slices per series (volumetric only)
  --now <iso>           Pin generatedAt (and the SR content date) for reproducible archives
  --allow-burned-in     Render studies with BurnedInAnnotation=YES (recorded as an override)
  --keep-mono1          Keep MONOCHROME1 polarity instead of normalizing to MONOCHROME2
  --task <t>            describe | structured-report (default: structured-report)
  --lang <ru|en>        Prompt language (default: ru)
  --verbose             Print per-file details
  --help                This text
`;

const PROFILES_DIR = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  'extensions',
  'ai',
  'src',
  'harness',
  'profiles'
);

/**
 * Profiles are data: a JSON file drops into `harness/profiles` and becomes
 * selectable by `--profile`, without touching code or rebuilding anything.
 */
async function loadProfiles(): Promise<void> {
  try {
    const entries = await readdir(PROFILES_DIR);

    for (const entry of entries.filter(name => name.endsWith('.json')).sort()) {
      try {
        const raw = await readFile(path.join(PROFILES_DIR, entry), 'utf8');
        registerModelProfiles([JSON.parse(raw)]);
      } catch (error) {
        console.warn(`profile ${entry} ignored: ${(error as Error).message}`);
      }
    }
  } catch {
    // No profiles directory: the built-in set is enough.
  }
}

async function main(): Promise<number> {
  await loadProfiles();

  const options = parseArgs(process.argv.slice(2));

  if (options.help) {
    console.log(HELP);
    return 0;
  }

  if (options.listProfiles) {
    listModelProfiles().forEach(profile => {
      const side = profile.supportsImages ? `${profile.maxImageSidePx}px` : '—';
      const images = profile.supportsImages ? `${profile.maxImagesPerRequest} img` : 'no images';

      console.log(
        `${profile.id}\t${side}\t${images}\t` +
          `${profile.supportsImages ? 'vision' : 'text-only'}\t${profile.label}`
      );
    });
    return 0;
  }

  if (!options.input || !options.output) {
    console.error('Both --in and --out are required. Use --help for usage.');
    return 2;
  }

  const profile = resolveModelProfile(options.profile);
  const { studies, unreadable, skipped } = await readDicomFolder(options.input);

  if (!studies.size) {
    console.error('No readable DICOM studies found.');
    if (skipped.length) {
      skipped.slice(0, 5).forEach(item => console.error(`  ${item.file}: ${item.reason}`));
    }
    return 2;
  }

  const salt = options.uids === 'remap' ? await resolveSalt(options.salt) : '';
  let failures = 0;
  let blocked = 0;

  for (const [, group] of studies) {
    let built;

    try {
      built = buildStudyBundle(group, {
        profile,
        salt,
        uids: options.uids,
        allowBurnedIn: options.allowBurnedIn,
        keepMono1: options.keepMono1,
        series: options.series,
        raw: options.raw,
        frameSelection: frameSelectionOf(options),
        generatedAt: options.now,
      });
    } catch (error) {
      failures++;
      console.error(`\n${(error as Error).message}`);
      continue;
    }

    if (built.blocked) {
      blocked++;
      const uid = group.instances[0].studyInstanceUID;
      console.log(
        `\nblocked: ${uid} has BurnedInAnnotation=YES (text is burned into the pixels). ` +
          'Re-run with --allow-burned-in to export it, and only for studies you are allowed to send out.'
      );
      continue;
    }

    const { bundle, rendered } = built;

    if (options.verbose) {
      group.warnings.forEach(warning => console.log(`  read: ${warning}`));
    }

    const validation = validateBundle(bundle);

    if (!validation.valid) {
      failures++;
      console.error(`\n${bundle.study.studyInstanceUID}: bundle is invalid`);
      validation.errors.forEach(error => console.error(`  - ${error}`));
      continue;
    }

    const phi = options.uids === 'remap' ? assertNoPhi(bundle) : [];

    if (phi.length) {
      failures++;
      console.error('\nRefusing to write a bundle that still looks identifiable:');
      phi.forEach(problem => console.error(`  - ${problem}`));
      continue;
    }

    const bundleDir = path.join(options.output, bundle.bundleId);
    await mkdir(bundleDir, { recursive: true });

    const files = new Map<string, Buffer>();

    files.set('bundle.json', Buffer.from(`${JSON.stringify(bundle, null, 2)}\n`));

    for (const image of rendered.images) {
      files.set(image.manifest.file, Buffer.from(image.png));
    }

    const prompts = writePrompts(bundle, profile, options);

    for (const prompt of prompts) {
      files.set(prompt.name, Buffer.from(`${JSON.stringify(prompt.payload, null, 2)}\n`));
    }

    const promptText = renderPromptText(prompts[0].payload);
    files.set('prompt.txt', Buffer.from(`${promptText}\n`));

    if (options.raw && bundle.raw) {
      files.set('raw.json', Buffer.from(`${JSON.stringify(bundle.raw, null, 2)}\n`));
    }

    if (options.sr) {
      const sr = await writeStructuredReport(bundle, options);
      files.set('report.dcm', Buffer.from(sr));
    }

    // The manifest lists the sha256 of every written file's *contents*, so a
    // later run can prove it produced the same bytes.
    const manifest = Array.from(files.entries())
      .map(([name, data]) => `${createHash('sha256').update(data).digest('hex')}  ${name}`)
      .join('\n');

    files.set('manifest.sha256', Buffer.from(`${manifest}\n`));

    for (const [name, data] of files) {
      await writeFile(path.join(bundleDir, name), data);
    }

    if (options.zip) {
      // The zip is assembled from the same map that was just written, so the
      // archive and the folder can never disagree.
      const entries = Array.from(files.entries()).map(([name, data]) => ({
        name,
        data: new Uint8Array(data),
      }));

      const zipName = `${bundle.bundleId}.zip`;
      await writeFile(path.join(options.output, zipName), Buffer.from(createZip(entries)));
      console.log(`  zip: ${zipName}`);
    }

    printSummary(bundle, prompts[0].payload, bundleDir, rendered);

    rendered.warnings.forEach(warning => console.log(`  warning: ${warning}`));
    rendered.skipped.forEach(item =>
      console.log(`  skipped ${item.sopInstanceUID}: ${item.reason}`)
    );

    if (validation.warnings.length && options.verbose) {
      validation.warnings.forEach(warning => console.log(`  check: ${warning}`));
    }
  }

  if (unreadable) {
    console.log(`\n${unreadable} file(s) could not be read as DICOM and were skipped.`);
  }

  if (blocked) {
    console.log(`${blocked} study(ies) blocked because of BurnedInAnnotation=YES.`);
  }

  return failures ? 1 : 0;
}

/**
 * SR is written only when there is something to put in it: a `report.json` in the
 * folder being scored, or the prompt's own text. An empty SR is worse than none —
 * it looks like a signed report.
 */
async function writeStructuredReport(
  bundle: StudyContextBundle,
  options: CliOptions
): Promise<Uint8Array> {
  let report: Record<string, unknown> | undefined;

  try {
    const candidate = path.join(options.output ?? '.', 'report.json');
    report = JSON.parse(await readFile(candidate, 'utf8')) as Record<string, unknown>;
  } catch (error) {
    report = undefined;
  }

  const built = buildStructuredReport(bundle, {
    report: report as never,
    salt: options.salt,
    // The SR carries its own creation date; without a pinned clock the archive is
    // not byte-reproducible even though the bundle is.
    contentDate: options.now,
  });

  built.warnings.forEach(warning => console.warn(`  sr: ${warning}`));

  return built.bytes;
}

function printSummary(
  bundle: StudyContextBundle,
  prompt: { estimatedTokens: number; imageRefs: unknown[] },
  bundleDir: string,
  rendered: { images: unknown[] }
): void {
  console.log(`\nstudy ${bundle.study.studyInstanceUID}`);
  console.log(
    `  modality ${bundle.study.modality} · series ${bundle.series.length} · ` +
      `instances ${bundle.study.instanceCount} · images ${rendered.images.length}`
  );
  console.log(
    `  facts ${bundle.facts.length} · unknowns ${bundle.unknowns.length} · ` +
      `tokens ≈ ${prompt.estimatedTokens} · images in prompt ${prompt.imageRefs.length}`
  );
  console.log(`  bundleId ${bundle.bundleId}`);
  console.log(`  → ${bundleDir}`);
}

function writePrompts(
  bundle: StudyContextBundle,
  profile: ReturnType<typeof resolveModelProfile>,
  options: CliOptions
): Array<{ name: string; payload: ReturnType<typeof compilePrompt> }> {
  const limit = Math.max(1, profile.maxImagesPerRequest);
  const useParts = profile.supportsImages && bundle.images.length > limit;

  if (!useParts) {
    return [
      {
        name: 'prompt.json',
        payload: compilePrompt({
          bundle,
          model: profile,
          task: options.task,
          language: options.language,
        }),
      },
    ];
  }

  // One image per request is the common case for small VLMs; each part keeps
  // the same study context, so the answers can be merged afterwards.
  const parts: Array<{ name: string; payload: ReturnType<typeof compilePrompt> }> = [];

  for (let index = 0; index < bundle.images.length; index += limit) {
    const slice = bundle.images.slice(index, index + limit);
    parts.push({
      name: `prompt.part${Math.floor(index / limit) + 1}.json`,
      payload: compilePrompt({
        bundle: { ...bundle, images: slice },
        model: profile,
        task: options.task,
        language: options.language,
      }),
    });
  }

  return parts;
}

/**
 * `--frame-spacing` wins over `--frame-max`: a radiologist asking for "one slice
 * every 10 mm" gets that, not an arbitrary count.
 */
function frameSelectionOf(
  options: CliOptions
): { kind: 'spacing' | 'sequential'; spacingMm?: number; maxSlices?: number } | undefined {
  if (Number.isFinite(options.frameSpacing) && (options.frameSpacing as number) > 0) {
    return { kind: 'spacing', spacingMm: options.frameSpacing as number };
  }

  if (Number.isFinite(options.frameMax) && (options.frameMax as number) > 0) {
    return { kind: 'sequential', maxSlices: options.frameMax as number };
  }

  return undefined;
}

async function resolveSalt(explicit?: string): Promise<string> {
  if (explicit) {
    return explicit;
  }

  const fromEnv = process.env.OMNI_HARNESS_SALT;

  if (fromEnv) {
    return fromEnv;
  }

  const saltPath = path.join(os.homedir(), '.omni-xray', 'salt');

  try {
    const value = (await readFile(saltPath, 'utf8')).trim();
    if (value) {
      return value;
    }
  } catch {
    // First run: create it below.
  }

  const generated = randomBytes(32).toString('hex');

  try {
    await mkdir(path.dirname(saltPath), { recursive: true });
    await writeFile(saltPath, `${generated}\n`, { mode: 0o600 });
    console.log(`Created a local salt at ${saltPath}. Keep it: bundleId depends on it.`);
    return generated;
  } catch (error) {
    // A read-only home (container, CI, sandbox) must not silently produce a
    // per-run salt: that would break bundleId stability without saying so.
    throw new Error(
      `Cannot create a salt at ${saltPath} (${(error as Error).message}).\n` +
        'Pass --salt <value> or set OMNI_HARNESS_SALT. The salt must stay the same ' +
        'between runs, otherwise bundleId changes and golden images cannot be compared.'
    );
  }
}

function parseArgs(argv: string[]): CliOptions {
  const options: CliOptions = {
    profile: 'conservative-1568',
    uids: 'remap',
    raw: false,
    zip: false,
    sr: false,
    allowBurnedIn: false,
    keepMono1: false,
    task: 'structured-report',
    language: 'ru',
    verbose: false,
    listProfiles: false,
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
      case '--in':
        options.input = next();
        break;
      case '--out':
        options.output = next();
        break;
      case '--profile':
        options.profile = next();
        break;
      case '--uids': {
        const value = next();
        options.uids = value === 'keep' ? 'keep' : 'remap';
        break;
      }
      case '--salt':
        options.salt = next();
        break;
      case '--series':
        options.series = next();
        break;
      case '--task': {
        const value = next();
        options.task = value === 'describe' ? 'describe' : 'structured-report';
        break;
      }
      case '--lang': {
        const value = next();
        options.language = value === 'en' ? 'en' : 'ru';
        break;
      }
      case '--raw':
        options.raw = true;
        break;
      case '--zip':
        options.zip = true;
        break;
      case '--sr':
        options.sr = true;
        break;
      case '--now':
        options.now = next();
        break;
      case '--frame-spacing':
        options.frameSpacing = Number(next());
        break;
      case '--frame-max':
        options.frameMax = Number(next());
        break;
      case '--allow-burned-in':
        options.allowBurnedIn = true;
        break;
      case '--keep-mono1':
        options.keepMono1 = true;
        break;
      case '--verbose':
        options.verbose = true;
        break;
      case '--list-profiles':
        options.listProfiles = true;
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
