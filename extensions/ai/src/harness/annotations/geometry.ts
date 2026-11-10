/**
 * Geometry for turning patient-space measurements into render-space pixels.
 *
 * A measurement is stored in millimetres in the patient coordinate system. The
 * PNG that a model sees is a downscaled 8-bit image. Three transforms sit in
 * between, and each one has to be applied in order:
 *
 *   patient mm → DICOM pixel (row/column) → rendered pixel (scale, offset)
 *
 * Skipping the DICOM-pixel step is the usual bug: `PixelSpacing` is not 1 mm and
 * is frequently not square, so a naive `world * scale` lands the box in the wrong
 * place. Skipping the render step is the other one: a 2670 px CR is exported at
 * 1568 px, a 1.7× shrink that no consumer of the bundle can guess.
 */

export type Vec3 = [number, number, number];

export interface ImagePlane {
  /** `ImagePositionPatient`: the centre of the first pixel, in mm. */
  origin: Vec3;
  /** `ImageOrientationPatient[0..2]`: direction of increasing column index. */
  rowDirection: Vec3;
  /** `ImageOrientationPatient[3..5]`: direction of increasing row index. */
  columnDirection: Vec3;
  /** `PixelSpacing`: [row spacing, column spacing] in mm. */
  spacing: [number, number];
  /** Source image size in DICOM pixels. */
  rows: number;
  columns: number;
}

export interface RenderTransform {
  /** Rendered width / source width. */
  scale: number;
  /** Rendered size, for clamping. */
  width: number;
  height: number;
  /** Pixel offset, non-zero only when a crop was applied. */
  offset: [number, number];
}

export interface PixelPoint {
  /** Sub-pixel coordinates in the rendered image. */
  x: number;
  y: number;
}

function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function subtract(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

export function isFiniteVec3(value: unknown): value is Vec3 {
  return (
    Array.isArray(value) &&
    value.length === 3 &&
    value.every(item => typeof item === 'number' && Number.isFinite(item))
  );
}

export function isUsablePlane(plane: ImagePlane | undefined | null): plane is ImagePlane {
  if (!plane) {
    return false;
  }

  if (
    !isFiniteVec3(plane.origin) ||
    !isFiniteVec3(plane.rowDirection) ||
    !isFiniteVec3(plane.columnDirection)
  ) {
    return false;
  }

  const [rowSpacing, columnSpacing] = plane.spacing ?? [];

  return (
    Number.isFinite(rowSpacing) &&
    Number.isFinite(columnSpacing) &&
    rowSpacing > 0 &&
    columnSpacing > 0 &&
    plane.rows > 0 &&
    plane.columns > 0
  );
}

/**
 * Patient mm → DICOM pixel. Returns fractional coordinates: the centre of the
 * first pixel is exactly (0, 0), which is what a rectangle drawn over the image
 * expects.
 */
export function worldToDicomPixel(point: Vec3, plane: ImagePlane): [number, number] {
  const offset = subtract(point, plane.origin);

  // PixelSpacing is [row spacing, column spacing]: moving along the row
  // direction advances the column index, and that is scaled by spacing[1].
  const column = dot(offset, plane.rowDirection) / plane.spacing[1];
  const row = dot(offset, plane.columnDirection) / plane.spacing[0];

  return [column, row];
}

/** DICOM pixel → rendered pixel, including the downscale and any offset. */
export function dicomPixelToRender(
  pixel: [number, number],
  transform: RenderTransform
): PixelPoint {
  return {
    x: pixel[0] * transform.scale + transform.offset[0],
    y: pixel[1] * transform.scale + transform.offset[1],
  };
}

export function worldToRender(
  point: Vec3,
  plane: ImagePlane,
  transform: RenderTransform
): PixelPoint {
  return dicomPixelToRender(worldToDicomPixel(point, plane), transform);
}

/**
 * `true` when the point lands inside the rendered image. A measurement on a
 * different instance of the same series is legitimately outside this frame, and
 * silently clamping it would draw a box on the wrong anatomy.
 */
export function isInsideRender(point: PixelPoint, transform: RenderTransform, margin = 0): boolean {
  return (
    point.x >= -margin &&
    point.y >= -margin &&
    point.x <= transform.width + margin &&
    point.y <= transform.height + margin
  );
}

/** Builds a plane from naturalized DICOM tags, or `undefined` when incomplete. */
export function planeFromTags(tags: Record<string, unknown>): ImagePlane | undefined {
  const origin = toVec3(tags.ImagePositionPatient);
  const orientation = toNumbers(tags.ImageOrientationPatient);
  const spacing = toNumbers(tags.PixelSpacing);
  const rows = Number(tags.Rows);
  const columns = Number(tags.Columns);

  if (!origin || orientation.length < 6 || spacing.length < 2) {
    return undefined;
  }

  const plane: ImagePlane = {
    origin,
    rowDirection: [orientation[0], orientation[1], orientation[2]],
    columnDirection: [orientation[3], orientation[4], orientation[5]],
    spacing: [spacing[0], spacing[1]],
    rows,
    columns,
  };

  return isUsablePlane(plane) ? plane : undefined;
}

function toVec3(value: unknown): Vec3 | undefined {
  const numbers = toNumbers(value);
  return numbers.length === 3 ? [numbers[0], numbers[1], numbers[2]] : undefined;
}

function toNumbers(value: unknown): number[] {
  const list = Array.isArray(value) ? value : [value];

  return list
    .flatMap(item => (Array.isArray(item) ? item : [item]))
    .map(item => Number(item))
    .filter(number => Number.isFinite(number));
}
