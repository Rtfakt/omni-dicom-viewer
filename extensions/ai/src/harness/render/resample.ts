/**
 * Size normalization for the model.
 *
 * Images are downscaled with an area-average filter: nearest-neighbour makes a
 * thin fracture line disappear or alias into a false edge, while area averaging
 * preserves the mean density of each block, which is what a VLM's patch
 * embeddings are trained on.
 *
 * Upscaling is never done: a bigger image adds tokens, not information.
 */

export interface SizedImage {
  width: number;
  height: number;
  data: Uint8Array;
}

export function targetSize(
  width: number,
  height: number,
  maxSide: number
): { width: number; height: number; scale: number } {
  if (maxSide <= 0) {
    return { width, height, scale: 1 };
  }

  const longest = Math.max(width, height);

  if (longest <= maxSide) {
    return { width, height, scale: 1 };
  }

  const scale = maxSide / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
    scale,
  };
}

/**
 * Area-average downscale of an 8-bit grayscale image. Weights are exact block
 * areas, so the result does not depend on the order of iteration.
 */
export function downscaleAreaAverage(
  source: SizedImage,
  targetWidth: number,
  targetHeight: number
): SizedImage {
  if (source.width === targetWidth && source.height === targetHeight) {
    return { width: targetWidth, height: targetHeight, data: Uint8Array.from(source.data) };
  }

  const out = new Uint8Array(targetWidth * targetHeight);
  const scaleX = source.width / targetWidth;
  const scaleY = source.height / targetHeight;

  for (let ty = 0; ty < targetHeight; ty++) {
    const sourceYStart = ty * scaleY;
    const sourceYEnd = Math.min(source.height, (ty + 1) * scaleY);

    for (let tx = 0; tx < targetWidth; tx++) {
      const sourceXStart = tx * scaleX;
      const sourceXEnd = Math.min(source.width, (tx + 1) * scaleX);

      let sum = 0;
      let weightSum = 0;

      const yFrom = Math.floor(sourceYStart);
      const yTo = Math.max(yFrom + 1, Math.ceil(sourceYEnd));
      const xFrom = Math.floor(sourceXStart);
      const xTo = Math.max(xFrom + 1, Math.ceil(sourceXEnd));

      for (let sy = yFrom; sy < yTo && sy < source.height; sy++) {
        const yOverlap = Math.min(sourceYEnd, sy + 1) - Math.max(sourceYStart, sy);

        if (yOverlap <= 0) {
          continue;
        }

        for (let sx = xFrom; sx < xTo && sx < source.width; sx++) {
          const xOverlap = Math.min(sourceXEnd, sx + 1) - Math.max(sourceXStart, sx);

          if (xOverlap <= 0) {
            continue;
          }

          const weight = xOverlap * yOverlap;
          sum += source.data[sy * source.width + sx] * weight;
          weightSum += weight;
        }
      }

      out[ty * targetWidth + tx] = weightSum > 0 ? Math.round(sum / weightSum) : 0;
    }
  }

  return { width: targetWidth, height: targetHeight, data: out };
}
