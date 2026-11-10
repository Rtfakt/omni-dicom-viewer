/**
 * Primary toolbar for plain radiographs.
 *
 * A radiograph is read as one or two projections side by side, so the row carries
 * window/level, rotation and measurement tools, and deliberately omits everything
 * volumetric: MPR, 3D, cine and slice scrolling have nothing to scroll through in
 * a CR/DX study and only get in the way.
 */
export const XRAY_PRIMARY_TOOLBAR = [
  'OpenLocal',
  'WindowLevel',
  'Pan',
  'Zoom',
  'RotateTools',
  'FlipTools',
  'Invert',
  'MeasurementTools',
  'Annotation',
  'Layout',
  'ImageOverlayViewer',
  'Reset',
  'FullScreen',
];
