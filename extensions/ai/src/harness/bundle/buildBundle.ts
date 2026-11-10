import type {
  AnnotationSet,
  BundleScope,
  ImageManifest,
  PrivacyReport,
  RawTagDump,
  StudyContextBundle,
} from '../schema/bundle';
import {
  BUNDLE_SCHEMA_VERSION,
  GENERATOR_NAME,
  GENERATOR_VERSION,
  emptyAnnotationSet,
} from '../schema/bundle';
import type { RawInstance } from '../schema/rawInstance';
import { computeBundleId } from '../canonical';
import { selectFrames, type SelectionRequest } from './frameSelection';
import { normalizeStudy } from '../normalize/study';

/**
 * Assembles the final `StudyContextBundle`.
 *
 * The order matters: the study is normalized first (facts and unknowns are
 * derived from tags), then the image manifest and privacy report are attached,
 * and only then the hash is computed over the whole thing. `generatedAt` is
 * written last and excluded from the hash, so re-running the harness on the same
 * input yields the same `bundleId`.
 */

export interface BuildBundleInput {
  instances: RawInstance[];
  images: ImageManifest[];
  privacy: PrivacyReport;
  annotations?: AnnotationSet;
  scope?: BundleScope;
  raw?: RawTagDump;
  generatedAt?: string;
  /** Optional slice selection for volumetric studies (CT/MR). */
  frameSelection?: SelectionRequest;
}

export function defaultScope(): BundleScope {
  return { level: 'study', seriesSelection: 'all', frameSelection: 'all' };
}

export function buildBundle(input: BuildBundleInput): StudyContextBundle {
  // Selection happens before normalization: the facts and the series digests must
  // describe the frames that are actually in the bundle, not the discarded ones.
  const selection = selectFrames(input.instances, input.frameSelection);
  const instances = selection.instances;
  const normalized = normalizeStudy(instances);

  // Rendering may have happened before the selection (or over the whole study);
  // keeping a manifest entry for an instance that is not in the bundle would make
  // the images section lie about what was sent.
  const selectedUids = new Set(instances.map(instance => instance.sopInstanceUID));
  const images = input.images.filter(image => selectedUids.has(image.sopInstanceUID));

  const bundle: StudyContextBundle = {
    schemaVersion: BUNDLE_SCHEMA_VERSION,
    bundleId: '',
    generatedAt: input.generatedAt ?? new Date().toISOString(),
    generator: { name: GENERATOR_NAME, version: GENERATOR_VERSION },
    scope: input.scope ?? selection.scope,
    privacy: input.privacy,
    study: normalized.study,
    series: normalized.series,
    images,
    annotations: input.annotations ?? emptyAnnotationSet(),
    facts: normalized.facts,
    unknowns: normalized.unknowns,
  };

  if (input.raw) {
    bundle.raw = buildRawDump(instances);
  }

  bundle.bundleId = computeBundleId(bundle);
  return bundle;
}

/** Full tag dump for L2; never sent to a model whole. */
export function buildRawDump(instances: RawInstance[]): RawTagDump {
  return {
    instances: instances.map(instance => ({
      sopInstanceUID: instance.sopInstanceUID,
      seriesInstanceUID: instance.seriesInstanceUID,
      tags: Object.keys(instance.tags).reduce<RawTagDump['instances'][number]['tags']>(
        (accumulator, keyword) => {
          const value = instance.tags[keyword];
          const vr = typeof value === 'number' ? 'NUM' : undefined;

          accumulator[keyword] = {
            keyword,
            vr,
            value: serializeValue(value),
            tagPath: instance.tagPaths?.[keyword],
          };

          return accumulator;
        },
        {}
      ),
    })),
  };
}

function serializeValue(value: unknown): unknown {
  if (value === null || value === undefined) {
    return null;
  }

  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }

  if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) {
    return `[binary ${value.byteLength} bytes]`;
  }

  if (Array.isArray(value)) {
    return value.map(serializeValue);
  }

  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    Object.keys(value as Record<string, unknown>).forEach(key => {
      out[key] = serializeValue((value as Record<string, unknown>)[key]);
    });
    return out;
  }

  return String(value);
}
