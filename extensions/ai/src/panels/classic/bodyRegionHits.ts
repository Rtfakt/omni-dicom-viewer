import type { BodyRegionId } from './regionRegistry';

/**
 * Clickable zones over the body silhouette. All values are percentages of the
 * silhouette container (which matches the SVG viewBox 200x440).
 *
 * Narrow zones (spine segments, joints) get a higher zIndex so they win the
 * click over the broad zones (lungs, abdomen, pelvis) they sit on. Paired
 * joints appear twice with the same id: left and right open one constructor,
 * side selection is a later step.
 */
export type BodyRegionHit = {
  id: BodyRegionId;
  top: number;
  left: number;
  width: number;
  height: number;
  zIndex?: number;
};

export const BODY_REGION_HITS: BodyRegionHit[] = [
  // Head and neck
  { id: 'head', top: 0.5, left: 39, width: 22, height: 11 },
  { id: 'cervicalSpine', top: 10.5, left: 44, width: 12, height: 5, zIndex: 2 },

  // Chest: lungs is the big zone, thoracic spine is a narrow strip over its middle
  { id: 'lungs', top: 15.5, left: 31, width: 38, height: 14.5 },
  { id: 'thoracicSpine', top: 15.5, left: 45, width: 10, height: 14.5, zIndex: 2 },

  // Abdomen with lumbar spine over its middle
  { id: 'abdomen', top: 30.5, left: 32.5, width: 35, height: 11 },
  { id: 'lumbarSpine', top: 30.5, left: 45, width: 10, height: 11, zIndex: 2 },

  // Pelvis with the hip joints over its sides
  { id: 'pelvis', top: 42, left: 32.5, width: 35, height: 11 },
  { id: 'hip', top: 52, left: 30.5, width: 12, height: 6.5, zIndex: 2 },
  { id: 'hip', top: 52, left: 57.5, width: 12, height: 6.5, zIndex: 2 },

  // Arms (left/right pairs)
  { id: 'shoulder', top: 16, left: 22, width: 13, height: 6, zIndex: 2 },
  { id: 'shoulder', top: 16, left: 65, width: 13, height: 6, zIndex: 2 },
  { id: 'elbow', top: 34, left: 13, width: 13, height: 6 },
  { id: 'elbow', top: 34, left: 74, width: 13, height: 6 },
  { id: 'wrist', top: 48.5, left: 9.5, width: 13, height: 5, zIndex: 2 },
  { id: 'wrist', top: 48.5, left: 77.5, width: 13, height: 5, zIndex: 2 },
  { id: 'hand', top: 54, left: 7.5, width: 13, height: 6 },
  { id: 'hand', top: 54, left: 79.5, width: 13, height: 6 },

  // Legs (left/right pairs)
  { id: 'knee', top: 71, left: 33, width: 13.5, height: 6 },
  { id: 'knee', top: 71, left: 53.5, width: 13.5, height: 6 },
  { id: 'ankle', top: 87.5, left: 33, width: 13.5, height: 5.5, zIndex: 2 },
  { id: 'ankle', top: 87.5, left: 53.5, width: 13.5, height: 5.5, zIndex: 2 },
  { id: 'foot', top: 93.5, left: 30.5, width: 15, height: 6 },
  { id: 'foot', top: 93.5, left: 54.5, width: 15, height: 6 },
];
