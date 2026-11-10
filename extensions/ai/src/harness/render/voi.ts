/**
 * VOI / rescale / polarity — the deterministic pixel pipeline.
 *
 * This is the `pixels-exact` renderer from the plan: it never looks at the
 * viewport, the GPU or `devicePixelRatio`. The same input values always produce
 * the same bytes, in the browser and in the CLI, which is what makes golden
 * images and the image `sha256` meaningful.
 *
 * The output is always `MONOCHROME2` semantics (bright = high density): a
 * `MONOCHROME1` source is inverted and the decision is recorded in
 * `invertedForDisplay`, because a model must know which way round the image is.
 */

export interface GrayscaleFrame {
  rows: number;
  columns: number;
  data: ArrayLike<number>;
}

export interface VoiOptions {
  photometricInterpretation?: string;
  /** First value of `WindowCenter` / `WindowWidth`, when the dataset has them. */
  windowCenter?: number;
  windowWidth?: number;
  rescaleSlope?: number;
  rescaleIntercept?: number;
  /** Percentile window used when the dataset carries no window. */
  percentile?: [number, number];
  /** Set to false to keep the DICOM polarity (used for a raw MG copy). */
  invertMono1?: boolean;
  /** Where an already-decided window came from (percentile computed upstream). */
  voiOrigin?: 'dicom-tag' | 'percentile';
}

export interface VoiResult {
  gray8: Uint8Array;
  windowCenter: number;
  windowWidth: number;
  voiFunction: 'LINEAR' | 'PERCENTILE';
  origin: 'dicom-tag' | 'percentile';
  invertedForDisplay: boolean;
  /** Modality-LUT-applied min/max, useful for the manifest and for debugging. */
  sourceRange: { min: number; max: number };
}

const DEFAULT_PERCENTILE: [number, number] = [0.5, 99.5];

export function renderGrayscale(frame: GrayscaleFrame, options: VoiOptions = {}): VoiResult {
  const { rows, columns, data } = frame;
  const count = Math.min(data.length, rows * columns);

  const slope = Number.isFinite(options.rescaleSlope) ? (options.rescaleSlope as number) : 1;
  const intercept = Number.isFinite(options.rescaleIntercept)
    ? (options.rescaleIntercept as number)
    : 0;

  const out = new Uint8Array(rows * columns);
  const hasWindow =
    Number.isFinite(options.windowWidth) &&
    Number.isFinite(options.windowCenter) &&
    (options.windowWidth as number) > 1;

  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;

  // Modality LUT values, computed once into a reusable buffer to keep the
  // percentile pass and the mapping pass consistent.
  const values = new Float64Array(count);

  for (let i = 0; i < count; i++) {
    const value = data[i] * slope + intercept;
    values[i] = value;

    if (value < min) {
      min = value;
    }
    if (value > max) {
      max = value;
    }
  }

  if (count === 0) {
    min = 0;
    max = 0;
  }

  let center: number;
  let width: number;
  let voiFunction: VoiResult['voiFunction'];
  let origin: VoiResult['origin'];

  if (hasWindow) {
    center = options.windowCenter as number;
    width = options.windowWidth as number;
    voiFunction = 'LINEAR';
    origin = options.voiOrigin ?? 'dicom-tag';
  } else {
    const [lowPercentile, highPercentile] = options.percentile ?? DEFAULT_PERCENTILE;
    const low = percentileValue(values, count, lowPercentile);
    const high = percentileValue(values, count, highPercentile);

    center = (low + high) / 2;
    width = Math.max(1, high - low);
    voiFunction = 'PERCENTILE';
    origin = 'percentile';
  }

  // DICOM linear VOI: the window covers [c - 0.5 - (w-1)/2, c - 0.5 + (w-1)/2].
  const lower = center - 0.5 - (width - 1) / 2;
  const upper = center - 0.5 + (width - 1) / 2;
  const span = upper - lower || 1;

  const isMono1 = String(options.photometricInterpretation || '').toUpperCase() === 'MONOCHROME1';
  const invertedForDisplay = isMono1 && options.invertMono1 !== false;

  for (let i = 0; i < count; i++) {
    const scaled = ((values[i] - lower) / span) * 255;
    const clamped = scaled <= 0 ? 0 : scaled >= 255 ? 255 : Math.round(scaled);
    out[i] = invertedForDisplay ? 255 - clamped : clamped;
  }

  return {
    gray8: out,
    windowCenter: center,
    windowWidth: width,
    voiFunction,
    origin,
    invertedForDisplay,
    sourceRange: { min, max },
  };
}

/**
 * Percentile over the frame, computed on a bounded sample so a 4000x4000 CR
 * frame does not turn into an O(n log n) sort of 16 million values.
 */
function percentileValue(values: Float64Array, count: number, percentile: number): number {
  if (count === 0) {
    return 0;
  }

  const maxSamples = 65536;
  const stride = Math.max(1, Math.ceil(count / maxSamples));
  const sampled: number[] = [];

  for (let i = 0; i < count; i += stride) {
    sampled.push(values[i]);
  }

  sampled.sort((a, b) => a - b);

  const rank = Math.min(sampled.length - 1, Math.max(0, (percentile / 100) * (sampled.length - 1)));
  const lowIndex = Math.floor(rank);
  const highIndex = Math.ceil(rank);

  if (lowIndex === highIndex) {
    return sampled[lowIndex];
  }

  const weight = rank - lowIndex;
  return sampled[lowIndex] * (1 - weight) + sampled[highIndex] * weight;
}

export const DEFAULT_VOI_PERCENTILE = DEFAULT_PERCENTILE;
