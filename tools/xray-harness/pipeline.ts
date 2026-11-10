/**
 * Shared pipeline: DICOM folder → bundle.
 *
 * The CLI and the golden runner both go through this, so a change in the order of
 * stages (read → anonymize → render → assemble) cannot silently appear in one of
 * them only.
 */
import { readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';

import {
  anonymizeInstances,
  buildBundle,
  buildRawDump,
  readDicomAsync,
  remapUid,
  renderStudyImages,
  selectFrames,
} from '../../extensions/ai/src/harness/index';

import type {
  ModelProfile,
  RawInstance,
  RenderStudyResult,
  StudyContextBundle,
} from '../../extensions/ai/src/harness/index';

export interface StudyGroup {
  instances: RawInstance[];
  privateTags: number;
  warnings: string[];
}

export interface ReadFolderResult {
  studies: Map<string, StudyGroup>;
  unreadable: number;
  skipped: Array<{ file: string; reason: string }>;
}

export async function readDicomFolder(root: string): Promise<ReadFolderResult> {
  const studies = new Map<string, StudyGroup>();
  const skipped: ReadFolderResult['skipped'] = [];
  let unreadable = 0;

  const files = await collectFiles(root);

  for (const file of files) {
    try {
      const buffer = await readFile(file);
      // Async on purpose: JPEG/JPEG 2000/JPEG-LS/RLE pixels need a WASM decoder,
      // and a compressed study that silently produces no images is the worst
      // failure mode — the bundle still validates.
      const result = await readDicomAsync(
        buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength)
      );
      const instance = result.instance;

      if (!instance.studyInstanceUID) {
        unreadable++;
        skipped.push({ file: path.relative(root, file), reason: 'no StudyInstanceUID' });
        continue;
      }

      // A stable, machine-independent identifier instead of an absolute path:
      // the bundle must not depend on where the files happen to live.
      instance.sourceUri = `dicomfile:${path.relative(root, file) || path.basename(file)}`;

      const group = studies.get(instance.studyInstanceUID) ?? {
        instances: [],
        privateTags: 0,
        warnings: [],
      };

      group.instances.push(instance);
      group.privateTags += result.privateTagCount;
      group.warnings.push(...result.warnings.map(warning => `${path.basename(file)}: ${warning}`));
      studies.set(instance.studyInstanceUID, group);
    } catch (error) {
      unreadable++;
      skipped.push({ file: path.relative(root, file), reason: (error as Error).message });
    }
  }

  return { studies, unreadable, skipped };
}

export interface BuildOptions {
  profile: ModelProfile;
  /** Empty string when `uids` is `keep`. */
  salt: string;
  uids: 'remap' | 'keep';
  allowBurnedIn?: boolean;
  keepMono1?: boolean;
  /** Debug: keep only this series (original or remapped UID). */
  series?: string;
  raw?: boolean;
  generatedAt?: string;
  /** Slice selection for volumetric studies; ignored for x-ray series. */
  frameSelection?: { kind: 'spacing' | 'sequential'; spacingMm?: number; maxSlices?: number };
}

export interface BuiltStudy {
  bundle: StudyContextBundle;
  rendered: RenderStudyResult;
  blocked?: string;
}

export function buildStudyBundle(group: StudyGroup, options: BuildOptions): BuiltStudy {
  const anonymized = anonymizeInstances(group.instances, {
    profile: 'basic',
    uids: options.uids,
    salt: options.salt,
  });

  anonymized.privacy.privateTagsRemoved += group.privateTags;

  if (anonymized.privacy.burnedInAnnotation === 'yes' && !options.allowBurnedIn) {
    return {
      bundle: undefined as unknown as StudyContextBundle,
      rendered: { images: [], warnings: [], skipped: [] },
      blocked:
        'BurnedInAnnotation=YES: text is burned into the pixels, so the study is not exported ' +
        'without --allow-burned-in',
    };
  }

  if (options.allowBurnedIn && anonymized.privacy.burnedInAnnotation === 'yes') {
    anonymized.privacy.overrides.push({
      key: 'BurnedInAnnotation',
      reason: 'operator allowed export with --allow-burned-in',
      by: 'operator',
    });
  }

  let instances = anonymized.instances;

  if (options.series) {
    // Accept either the UID from the files (usable before a run) or the remapped
    // one that ended up in an earlier bundle (usable after one).
    const wanted = options.series;
    const selected = instances.filter(
      instance =>
        instance.seriesInstanceUID === wanted ||
        group.instances.some(
          original =>
            original.seriesInstanceUID === wanted &&
            remappedSeriesUid(original, options.salt, options.uids) === instance.seriesInstanceUID
        )
    );

    if (!selected.length) {
      throw new Error(
        `no series "${wanted}" in study. Pass a series UID from the original files or from a previous bundle.`
      );
    }

    instances = selected;
  }

  // Selection happens *before* rendering: rendering 20 slices to keep 6 wastes
  // time and, worse, makes the CLI summary report images that are not in the
  // bundle.
  const selection = selectFrames(instances, options.frameSelection);

  const rendered = renderStudyImages({
    instances: selection.instances,
    profile: options.profile,
    allowBurnedIn: options.allowBurnedIn,
    keepMono1: options.keepMono1,
  });

  const bundle = buildBundle({
    instances: selection.instances,
    images: rendered.images.map(image => image.manifest),
    privacy: anonymized.privacy,
    raw: options.raw ? buildRawDump(selection.instances) : undefined,
    generatedAt: options.generatedAt,
    // The selection already happened; passing the scope (rather than the request)
    // keeps `buildBundle` from selecting a second time.
    scope: selection.scope,
  });

  return { bundle, rendered };
}

function remappedSeriesUid(
  instance: RawInstance,
  salt: string,
  strategy: 'remap' | 'keep'
): string {
  if (strategy === 'keep' || !salt) {
    return instance.seriesInstanceUID;
  }

  return remapUid(instance.seriesInstanceUID, salt);
}

async function collectFiles(root: string): Promise<string[]> {
  const out: string[] = [];

  const walk = async (directory: string): Promise<void> => {
    const entries = await readdir(directory, { withFileTypes: true });

    for (const entry of entries) {
      const full = path.join(directory, entry.name);

      if (entry.isDirectory()) {
        await walk(full);
        continue;
      }

      if (!entry.isFile() || entry.name.startsWith('.')) {
        continue;
      }

      const info = await stat(full);

      if (info.size === 0) {
        continue;
      }

      out.push(full);
    }
  };

  await walk(root);
  return out.sort();
}
