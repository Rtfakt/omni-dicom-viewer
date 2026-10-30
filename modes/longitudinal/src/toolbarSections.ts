/**
 * Primary toolbar button ids per modality mode.
 * Button definitions stay in `cornerstone.toolbarButtons`; modes only list ids.
 */
export const CLASSIC_PRIMARY_TOOLBAR = [
  'OpenLocal',
  'Capture',
  'StackScroll',
  'WindowLevel',
  'Pan',
  'Zoom',
  'MeasurementTools',
  'Layout',
  'ImageSliceSync',
  'ImageOverlayViewer',
  'RotateTools',
  'MPRTools',
  'Volume3D',
  'Cine',
  'Reset',
  'FullScreen',
];

export function toolbarSectionsWithPrimary(primary: string[]) {
  return [{ $reference: 'cornerstone.toolbarSections' }, { primary }];
}
