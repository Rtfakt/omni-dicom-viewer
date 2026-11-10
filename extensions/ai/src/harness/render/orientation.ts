import type { ImageRendering } from '../schema/bundle';

/**
 * Anatomical orientation of the exported PNG.
 *
 * A model that is told "the top of the image is the patient's head" stops
 * flipping AP/PA and stops reading the left side of the screen as the patient's
 * left. The values are derived from `ImageOrientationPatient` only; when the tag
 * is absent the field stays `null` and the prompt says nothing rather than
 * guessing.
 */

type Vector = [number, number, number];

const AXIS_LABELS: Array<{ axis: 0 | 1 | 2; positive: string; negative: string }> = [
  { axis: 0, positive: 'L', negative: 'R' },
  { axis: 1, positive: 'P', negative: 'A' },
  { axis: 2, positive: 'H', negative: 'F' },
];

export function orientationFromImageOrientationPatient(
  value: unknown
): ImageRendering['orientation'] {
  const numbers = toNumbers(value);

  if (numbers.length < 6) {
    return null;
  }

  const rowDirection: Vector = [numbers[0], numbers[1], numbers[2]];
  const columnDirection: Vector = [numbers[3], numbers[4], numbers[5]];

  // The rows run top→bottom, so the top edge points against the column vector.
  const top = labelOfVector(negate(columnDirection));
  const left = labelOfVector(negate(rowDirection));

  if (!top || !left) {
    return null;
  }

  return { top, left };
}

function toNumbers(value: unknown): number[] {
  const list = Array.isArray(value) ? value : [value];

  return list.map(item => Number(item)).filter(number => Number.isFinite(number));
}

function negate(vector: Vector): Vector {
  return [-vector[0], -vector[1], -vector[2]];
}

function labelOfVector(vector: Vector): string | null {
  const [x, y, z] = vector;
  const magnitude = Math.max(Math.abs(x), Math.abs(y), Math.abs(z));

  if (magnitude < 0.5) {
    return null;
  }

  const components: Vector = [x, y, z];

  for (const { axis, positive, negative } of AXIS_LABELS) {
    if (Math.abs(components[axis]) < 0.5) {
      continue;
    }

    return components[axis] > 0 ? positive : negative;
  }

  return null;
}

/** Labels burned into the pixels that we know how to look for. */
export function detectBurnedInLabels(...texts: Array<string | undefined>): string[] {
  const labels = new Set<string>();

  texts.filter(Boolean).forEach(text => {
    const upper = String(text).toUpperCase();

    // `R`/`L` markers are single letters at the edge of a frontal radiograph.
    // Only an explicit marker token counts: a bare letter inside a word does
    // not.
    ['R', 'L'].forEach(letter => {
      if (new RegExp(`(^|[^A-Z])${letter}([^A-Z]|$)`).test(upper)) {
        labels.add(letter);
      }
    });
  });

  return Array.from(labels).sort();
}
