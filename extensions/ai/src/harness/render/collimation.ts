/**
 * Collimation detection: are there black borders around the anatomy?
 *
 * A CR/DX detector is wider than the beam, so the unexposed margin is rendered as
 * a black band. A model shown such an image without warning describes "marked
 * peripheral darkening" as a finding — a false positive produced by the detector,
 * not by the patient.
 *
 * The detector is deliberately simple and explainable: a band is a run of rows or
 * columns whose mean is close to black, starting from an edge. It runs on a
 * downsampled copy, so cost does not depend on the size of a CR.
 */

export interface CollimationRect {
  /** Pixels from the left edge, in source pixels. */
  left: number;
  top: number;
  /** Pixels from the right edge. */
  right: number;
  bottom: number;
}

export interface CollimationResult {
  applied: boolean;
  rect: CollimationRect;
  /** Mean of the removed border, 0..1 of full scale; useful for sanity checks. */
  borderLevel: number;
}

export interface CollimationOptions {
  /** A row/column counts as black when its mean is below this fraction of full scale. */
  blackThreshold?: number;
  /** Do not trim more than this share of a dimension (a dark anatomy is not collimation). */
  maxTrimShare?: number;
  /** Minimum band size in source pixels, so a 1-2 px edge artefact is ignored. */
  minBandPx?: number;
}

const DEFAULTS = {
  blackThreshold: 0.02,
  maxTrimShare: 0.25,
  minBandPx: 3,
};

export function detectCollimation(
  gray8: Uint8Array,
  width: number,
  height: number,
  options: CollimationOptions = {}
): CollimationResult {
  const settings = { ...DEFAULTS, ...options };
  const empty: CollimationRect = { left: 0, top: 0, right: 0, bottom: 0 };

  if (!width || !height || gray8.length < width * height) {
    return { applied: false, rect: empty, borderLevel: 0 };
  }

  const threshold = settings.blackThreshold * 255;
  const columns = columnMeans(gray8, width, height);
  const rows = rowMeans(gray8, width, height);

  const maxColumns = Math.floor(width * settings.maxTrimShare);
  const maxRows = Math.floor(height * settings.maxTrimShare);

  const left = countBand(columns, threshold, maxColumns, settings.minBandPx);
  const right = countBand(columns.slice().reverse(), threshold, maxColumns, settings.minBandPx);
  const top = countBand(rows, threshold, maxRows, settings.minBandPx);
  const bottom = countBand(rows.slice().reverse(), threshold, maxRows, settings.minBandPx);

  // A band that runs into the allowed maximum is not a margin: either the image
  // is unexposed or the dark area is anatomy. Trimming it would hide the very
  // thing that has to be described.
  const applied =
    left + right + top + bottom > 0 &&
    insideIsBrighter(columns, rows, threshold, { left, top, right, bottom }) &&
    // A smooth dark gradient (a chest wall fading to the edge) has no step: the
    // column just inside the band is only slightly brighter. Collimation is a
    // sharp transition from unexposed to exposed, so require one on every band
    // that will be reported.
    hasStep(columns, left, threshold) &&
    hasStep(columns.slice().reverse(), right, threshold) &&
    hasStep(rows, top, threshold) &&
    hasStep(rows.slice().reverse(), bottom, threshold);

  const borderSamples = [
    ...columns.slice(0, left),
    ...columns.slice(columns.length - right).filter(() => right > 0),
    ...rows.slice(0, top),
    ...rows.slice(rows.length - bottom).filter(() => bottom > 0),
  ];

  const borderLevel = borderSamples.length
    ? borderSamples.reduce((sum, value) => sum + value, 0) / borderSamples.length / 255
    : 0;

  return {
    applied,
    rect: applied ? { left, top, right, bottom } : empty,
    borderLevel: Math.round(borderLevel * 1000) / 1000,
  };
}

/**
 * Counts a contiguous dark band from the edge. Reaching the cap means the dark
 * region is larger than any plausible margin, so no band is reported.
 */
function countBand(values: number[], threshold: number, max: number, minBand: number): number {
  let count = 0;

  while (count < values.length && count < max && values[count] <= threshold) {
    count++;
  }

  if (max > 0 && count >= max) {
    return 0;
  }

  return count >= minBand ? count : 0;
}

/**
 * A reported band must end in a step, not in a slope.
 *
 * `count` is the band width; the value right after the band is the first exposed
 * column/row. A gradient changes by a few levels across that boundary, while a
 * collimated edge jumps from near black to the anatomy's brightness.
 */
function hasStep(values: number[], count: number, threshold: number): boolean {
  if (count <= 0) {
    return true;
  }

  const bandMean = average(values.slice(0, count));
  const inside = values[count];

  if (inside === undefined) {
    return false;
  }

  const required = Math.max(threshold * 4, bandMean * 3, 12);

  return inside >= required;
}

/**
 * The content inside the detected frame must be clearly brighter than the bands.
 * Without this, an entirely unexposed image reports its whole edge as collimation.
 */
function insideIsBrighter(
  columns: number[],
  rows: number[],
  threshold: number,
  rect: CollimationRect
): boolean {
  const left = rect.left;
  const right = columns.length - rect.right;
  const top = rect.top;
  const bottom = rows.length - rect.bottom;

  if (right - left < 1 || bottom - top < 1) {
    return false;
  }

  // Sample the middle of the interior: rows and columns are marginal means, and
  // the interior mean is their average over the remaining range.
  const interiorColumns = columns.slice(left, right);
  const interiorRows = rows.slice(top, bottom);

  const mean = (average(interiorColumns) + average(interiorRows)) / 2;

  return mean > Math.max(threshold * 2, 8);
}

function average(values: number[]): number {
  if (!values.length) {
    return 0;
  }

  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function columnMeans(gray8: Uint8Array, width: number, height: number): number[] {
  const means = new Array<number>(width).fill(0);

  for (let x = 0; x < width; x++) {
    let sum = 0;

    for (let y = 0; y < height; y++) {
      sum += gray8[y * width + x];
    }

    means[x] = sum / height;
  }

  return means;
}

function rowMeans(gray8: Uint8Array, width: number, height: number): number[] {
  const means = new Array<number>(height).fill(0);

  for (let y = 0; y < height; y++) {
    let sum = 0;
    const start = y * width;

    for (let x = 0; x < width; x++) {
      sum += gray8[start + x];
    }

    means[y] = sum / width;
  }

  return means;
}

/**
 * Crops away the detected bands. Used only for the optional `display` copy; the
 * `pixels-exact` image keeps the full field and reports the rectangle instead, so
 * a model can be told "the dark margin is collimation" rather than shown a crop
 * it cannot verify.
 */
export function cropToCollimation(
  gray8: Uint8Array,
  width: number,
  height: number,
  rect: CollimationRect
): { data: Uint8Array; width: number; height: number } {
  const left = Math.max(0, Math.min(rect.left, width));
  const right = Math.max(0, Math.min(rect.right, width - left));
  const top = Math.max(0, Math.min(rect.top, height));
  const bottom = Math.max(0, Math.min(rect.bottom, height - top));

  const outWidth = width - left - right;
  const outHeight = height - top - bottom;

  if (outWidth <= 0 || outHeight <= 0) {
    return { data: gray8, width, height };
  }

  const out = new Uint8Array(outWidth * outHeight);

  for (let y = 0; y < outHeight; y++) {
    const sourceStart = (y + top) * width + left;
    out.set(gray8.subarray(sourceStart, sourceStart + outWidth), y * outWidth);
  }

  return { data: out, width: outWidth, height: outHeight };
}
