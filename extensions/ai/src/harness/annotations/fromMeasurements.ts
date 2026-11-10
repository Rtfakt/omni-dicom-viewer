import type { AnnotationMeasurement, AnnotationSet, ImageManifest } from '../schema/bundle';
import { isInsideRender, worldToRender, type ImagePlane, type RenderTransform } from './geometry';

/**
 * Turns viewer measurements into bundle data.
 *
 * The input is the subset of a measurement the viewer already has: points in
 * patient space, the instance it belongs to, a value with a unit. The output is
 * the contract from §8.1 — the same measurement in two spaces, plus the transform
 * that maps one to the other, because the PNG is smaller than the source image.
 *
 * A measurement whose plane is unknown is kept in patient space and marked in
 * `transformedTo` only when it could be projected. Dropping it would hide data;
 * inventing pixel coordinates would show a box in the wrong place.
 */

export interface MeasurementInput {
  uid: string;
  label?: string;
  toolName: string;
  value: number;
  unit: string;
  frameOfReferenceUID?: string;
  /** Points in patient space, mm. */
  pointsWorld: Array<[number, number, number]>;
  /** Instance the measurement was drawn on. */
  sopInstanceUID: string;
  /** Optional free text the radiologist typed. */
  text?: string;
}

export interface InstancePlaneInput {
  sopInstanceUID: string;
  imageId: string;
  plane?: ImagePlane;
}

export interface AnnotationBuildResult {
  annotations: AnnotationSet;
  /** Measurements that could not be projected, with the reason. */
  skipped: Array<{ uid: string; reason: string }>;
}

export function buildAnnotationSet(
  measurements: MeasurementInput[],
  planes: InstancePlaneInput[],
  images: ImageManifest[]
): AnnotationBuildResult {
  const planeByInstance = new Map(planes.map(item => [item.sopInstanceUID, item]));
  const imageByInstance = new Map(images.map(image => [image.sopInstanceUID, image]));

  const annotated: AnnotationMeasurement[] = [];
  const transformedTo: AnnotationSet['transformedTo'] = [];
  const skipped: AnnotationBuildResult['skipped'] = [];
  const seenInstances = new Set<string>();

  measurements.forEach(measurement => {
    const image = imageByInstance.get(measurement.sopInstanceUID);
    const planeInput = planeByInstance.get(measurement.sopInstanceUID);

    const base: AnnotationMeasurement = {
      uid: measurement.uid,
      label: measurement.label ?? '',
      toolName: measurement.toolName,
      value: measurement.value,
      unit: measurement.unit,
      frameOfReferenceUID: measurement.frameOfReferenceUID ?? '',
      pointsPixels: [],
      pointsWorld: measurement.pointsWorld.map(point => [...point] as [number, number, number]),
      sopInstanceUID: measurement.sopInstanceUID,
    };

    if (measurement.text) {
      base.text = measurement.text;
    }

    if (!image) {
      skipped.push({
        uid: measurement.uid,
        reason: 'the instance was not rendered into this bundle',
      });
      annotated.push(base);
      return;
    }

    if (!planeInput?.plane) {
      skipped.push({
        uid: measurement.uid,
        reason: 'ImagePositionPatient / ImageOrientationPatient / PixelSpacing are missing',
      });
      annotated.push(base);
      return;
    }

    const transform: RenderTransform = {
      scale: image.rendering.scale,
      width: image.width,
      height: image.height,
      offset: [0, 0],
    };

    const points = measurement.pointsWorld.map(point =>
      worldToRender(point, planeInput.plane as ImagePlane, transform)
    );

    // A single out-of-frame point is enough to make the annotation misleading,
    // so the whole measurement stays in patient space and is reported.
    if (!points.every(point => isInsideRender(point, transform, 2))) {
      skipped.push({ uid: measurement.uid, reason: 'a point falls outside the rendered image' });
      annotated.push(base);
      return;
    }

    base.pointsPixels = points.map(point => [round(point.x), round(point.y)] as [number, number]);
    annotated.push(base);

    if (!seenInstances.has(image.imageId)) {
      seenInstances.add(image.imageId);
      transformedTo.push({ imageId: image.imageId, scale: transform.scale, offset: [0, 0] });
    }
  });

  return { annotations: { measurements: annotated, transformedTo }, skipped };
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Flattens an OHIF measurement into `MeasurementInput`.
 *
 * Kept separate from the service so the mapping is testable without a running
 * viewer: a measurement service object is just `{ uid, label, toolName, ... }`
 * and `data[0].points` in whichever space the tool recorded.
 */
export interface ViewerMeasurementLike {
  uid?: string;
  label?: string;
  displayText?: string;
  toolName?: string;
  value?: number | string;
  unit?: string | null;
  FrameOfReferenceUID?: string;
  frameOfReferenceUID?: string;
  SOPInstanceUID?: string;
  data?: Array<{
    points?: Array<[number, number, number] | { x: number; y: number; z?: number }>;
    text?: string;
  }>;
}

export function fromViewerMeasurement(
  measurement: ViewerMeasurementLike,
  fallbackSopInstanceUID?: string
): MeasurementInput | undefined {
  const data = Array.isArray(measurement.data) ? measurement.data[0] : undefined;
  const points = (data?.points ?? [])
    .map(normalizePoint)
    .filter((point): point is [number, number, number] => Boolean(point));

  if (!points.length) {
    return undefined;
  }

  const sopInstanceUID = measurement.SOPInstanceUID ?? fallbackSopInstanceUID;

  if (!sopInstanceUID) {
    return undefined;
  }

  const value =
    typeof measurement.value === 'number' ? measurement.value : Number(measurement.value);

  return {
    uid: measurement.uid ?? `${sopInstanceUID}:${measurement.toolName ?? 'measurement'}`,
    label: measurement.label ?? measurement.displayText ?? '',
    toolName: measurement.toolName ?? 'Unknown',
    value: Number.isFinite(value) ? value : 0,
    unit: measurement.unit ?? '',
    frameOfReferenceUID:
      measurement.FrameOfReferenceUID ?? measurement.frameOfReferenceUID ?? undefined,
    pointsWorld: points,
    sopInstanceUID,
    text: data?.text ?? undefined,
  };
}

function normalizePoint(
  point: [number, number, number] | { x: number; y: number; z?: number }
): [number, number, number] | undefined {
  if (Array.isArray(point)) {
    return point.length >= 3 && point.every(value => Number.isFinite(value))
      ? [point[0], point[1], point[2]]
      : undefined;
  }

  if (point && typeof point === 'object' && Number.isFinite(point.x) && Number.isFinite(point.y)) {
    return [point.x, point.y, Number.isFinite(point.z) ? (point.z as number) : 0];
  }

  return undefined;
}
