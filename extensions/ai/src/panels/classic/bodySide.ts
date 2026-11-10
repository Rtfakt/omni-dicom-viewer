/**
 * Sides of a paired body region, named and placed the way a radiograph names
 * and places them.
 *
 * A frontal radiograph is viewed as if facing the patient, so the patient's
 * right side falls on the left of the image and carries the "R" marker there.
 * The picker silhouette is a frontal view as well, which is why the zones on the
 * left of the screen are the patient's right side.
 */
export type BodySide = 'right' | 'left';

/** Radiograph markers, in the order they appear on a frontal image. */
export const BODY_SIDE_MARKERS: Record<BodySide, string> = {
  right: 'R',
  left: 'L',
};

/** Spelled-out side names, used for the tooltip and the screen reader. */
export const BODY_SIDE_LABEL_KEYS: Record<BodySide, string> = {
  right: 'SideRight',
  left: 'SideLeft',
};

/** Radiograph order: the patient's right side comes first. */
export const BODY_SIDES: readonly BodySide[] = ['right', 'left'];

/**
 * Turns the raw toggle-group value into sides, dropping anything that is not a
 * side and ignoring the order the group happens to report, so the stored
 * selection is always in a predictable radiograph order.
 */
export function toBodySides(values: readonly string[]): BodySide[] {
  return BODY_SIDES.filter(side => values.includes(side));
}

export function oppositeSide(side: BodySide): BodySide {
  return side === 'right' ? 'left' : 'right';
}

/**
 * Sides written the way a radiograph marks them: one marker per side, right
 * before left. Reports stay free of grammatical gender this way, which matters
 * for regions whose name is feminine ("кисть", "стопа") and masculine (the
 * joints) alike.
 */
export function describeSideMarkers(sides: readonly BodySide[]): string {
  return sides.map(side => BODY_SIDE_MARKERS[side]).join(', ');
}

/**
 * Order of the side buttons once a paired region is open: the side picked on
 * the silhouette is shown first and is already active, with the opposite side
 * next to it. The order is fixed for as long as the constructor stays open, so
 * turning the second side on does not swap the buttons under the pointer.
 */
export function sideButtonOrder(pickedSide: BodySide | null): readonly BodySide[] {
  return pickedSide ? [pickedSide, oppositeSide(pickedSide)] : BODY_SIDES;
}

/**
 * The side buttons are toggles: turning both on reads both sides. A paired
 * region is always read on at least one side, so deselecting the only active
 * side keeps the selection as it is instead of producing a side-less report.
 */
export function resolveBodySides(
  current: readonly BodySide[],
  requested: readonly string[]
): BodySide[] {
  const next = toBodySides(requested);

  return next.length ? next : toBodySides(current);
}
