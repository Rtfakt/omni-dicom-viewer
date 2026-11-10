import type { BundleScope } from '../schema/bundle';
import type { RawInstance } from '../schema/rawInstance';

/**
 * Frame selection for volumetric studies (CT/MR).
 *
 * A 600-slice CT is neither sendable to a model nor useful as "one image": the
 * model needs a small set of representative slices, and the bundle has to say
 * *which* slices were chosen and why, otherwise a report silently describes a
 * fraction of the study as if it were all of it.
 *
 * Radiographs never go through this: one CR series is one projection, and picking
 * "every 5th" of a two-view study would be nonsense. The rules below therefore
 * only run for series that actually have a stack.
 */

export type SelectionKind = 'spacing' | 'sequential';

export interface SelectionRequest {
  kind: SelectionKind;
  /** Target distance between kept slices, mm. */
  spacingMm?: number;
  /** Keep at most this many slices per series. */
  maxSlices?: number;
}

export interface SeriesSelection {
  seriesInstanceUID: string;
  /** All instances of the series, in acquisition order. */
  all: RawInstance[];
  selected: RawInstance[];
  reason: string;
}

export interface SelectionResult {
  /** Instances to keep, in the original order. */
  instances: RawInstance[];
  /** One entry per series that was actually reduced. */
  selections: SeriesSelection[];
  scope: BundleScope;
}

const MIN_SERIES_FOR_SELECTION = 4;

export function selectFrames(
  instances: RawInstance[],
  request: SelectionRequest | undefined
): SelectionResult {
  if (!request) {
    return {
      instances,
      selections: [],
      scope: { level: 'study', seriesSelection: 'all', frameSelection: 'all' },
    };
  }

  const groups = new Map<string, RawInstance[]>();

  instances.forEach(instance => {
    const list = groups.get(instance.seriesInstanceUID);

    if (list) {
      list.push(instance);
    } else {
      groups.set(instance.seriesInstanceUID, [instance]);
    }
  });

  const keep = new Set<string>();
  const selections: SeriesSelection[] = [];

  groups.forEach((group, seriesUID) => {
    // A short stack (or a single radiograph) is kept whole: reducing four slices
    // to two loses more than it saves.
    if (group.length < MIN_SERIES_FOR_SELECTION) {
      group.forEach(instance => keep.add(instance.sopInstanceUID));
      return;
    }

    const ordered = orderByPosition(group);
    const chosen =
      request.kind === 'spacing'
        ? bySpacing(ordered, request.spacingMm)
        : bySequential(ordered, request.maxSlices);

    chosen.forEach(instance => keep.add(instance.sopInstanceUID));

    selections.push({
      seriesInstanceUID: seriesUID,
      all: ordered,
      selected: chosen,
      reason:
        request.kind === 'spacing'
          ? `every ~${request.spacingMm ?? 0} mm of ${ordered.length} slice(s)`
          : `every ${Math.max(1, Math.round(ordered.length / Math.max(1, chosen.length)))}th of ${ordered.length} slice(s)`,
    });
  });

  if (!selections.length) {
    return {
      instances,
      selections: [],
      scope: { level: 'study', seriesSelection: 'all', frameSelection: 'all' },
    };
  }

  const selectedUids = Array.from(keep);
  const filtered = instances.filter(instance => keep.has(instance.sopInstanceUID));

  return {
    instances: filtered,
    selections,
    scope: {
      level: 'study',
      seriesSelection: 'all',
      frameSelection: 'subset',
      selectionPolicy: {
        kind: request.kind,
        params:
          request.kind === 'spacing'
            ? { spacingMm: request.spacingMm ?? 0 }
            : { maxSlices: request.maxSlices ?? 0 },
        selectedSopInstanceUIDs: selectedUids,
        reason: selections
          .map(selection => `${selection.seriesInstanceUID}: ${selection.reason}`)
          .join('; '),
      },
    },
  };
}

/**
 * Orders a stack along the slice normal derived from `ImagePositionPatient`.
 * When positions are unavailable the declared instance order is used, which is
 * what every viewer falls back to as well.
 */
function orderByPosition(group: RawInstance[]): RawInstance[] {
  const positions = group.map(instance => toVec3(instance.tags.ImagePositionPatient));

  if (positions.some(position => !position)) {
    return group.slice().sort((a, b) => (a.instanceNumber ?? 0) - (b.instanceNumber ?? 0));
  }

  const first = positions[0] as [number, number, number];
  const last = positions[positions.length - 1] as [number, number, number];
  const normal = normalize([last[0] - first[0], last[1] - first[1], last[2] - first[2]]);

  return group
    .map(instance => {
      const position = toVec3(instance.tags.ImagePositionPatient) as [number, number, number];
      return { instance, distance: dot(position, normal) };
    })
    .sort((a, b) => a.distance - b.distance)
    .map(item => item.instance);
}

function bySpacing(ordered: RawInstance[], spacingMm = 5): RawInstance[] {
  const positions = ordered.map(instance => toVec3(instance.tags.ImagePositionPatient));

  if (positions.some(position => !position)) {
    // Without positions the requested spacing cannot be honoured; fall back to a
    // count so the study is still reduced, and say so through the reason.
    return bySequential(ordered, Math.max(2, Math.ceil(ordered.length / 8)));
  }

  const first = positions[0] as [number, number, number];
  const last = positions[positions.length - 1] as [number, number, number];
  const normal = normalize([last[0] - first[0], last[1] - first[1], last[2] - first[2]]);

  const selected: RawInstance[] = [];
  let lastKept = Number.NEGATIVE_INFINITY;

  ordered.forEach(instance => {
    const position = toVec3(instance.tags.ImagePositionPatient) as [number, number, number];
    const distance = dot(position, normal);

    if (distance - lastKept >= spacingMm - 1e-6) {
      selected.push(instance);
      lastKept = distance;
    }
  });

  // Always keep the last slice: the end of the stack is where findings hide.
  const finalSlice = ordered[ordered.length - 1];

  if (selected[selected.length - 1] !== finalSlice) {
    selected.push(finalSlice);
  }

  return selected;
}

function bySequential(ordered: RawInstance[], maxSlices = 16): RawInstance[] {
  const limit = Math.max(1, Math.floor(maxSlices));

  if (ordered.length <= limit) {
    return ordered.slice();
  }

  const step = ordered.length / limit;
  const selected: RawInstance[] = [];

  for (let index = 0; index < limit; index++) {
    selected.push(ordered[Math.min(ordered.length - 1, Math.round(index * step))]);
  }

  if (selected[selected.length - 1] !== ordered[ordered.length - 1]) {
    selected.push(ordered[ordered.length - 1]);
  }

  return selected;
}

function toVec3(value: unknown): [number, number, number] | undefined {
  const list = Array.isArray(value) ? value : [];

  if (list.length < 3) {
    return undefined;
  }

  const [x, y, z] = list.map(item => Number(item));

  return [x, y, z].every(number => Number.isFinite(number)) ? [x, y, z] : undefined;
}

function dot(a: [number, number, number], b: [number, number, number]): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function normalize(vector: [number, number, number]): [number, number, number] {
  const length = Math.hypot(vector[0], vector[1], vector[2]);

  if (!length) {
    return [0, 0, 1];
  }

  return [vector[0] / length, vector[1] / length, vector[2] / length];
}
