import { ZoomTool as CornerstoneZoomTool, Enums } from '@cornerstonejs/tools';

/**
 * Drag-up zooms in and drag-down zooms out. Wheel and pinch keep the
 * Cornerstone defaults so they are not inverted with the mouse drag.
 */
class ZoomTool extends CornerstoneZoomTool {
  static toolName = CornerstoneZoomTool.toolName;

  _dragCallback(evt: Parameters<CornerstoneZoomTool['_dragCallback']>[0]) {
    if (evt?.detail?.eventName === Enums.Events.MOUSE_WHEEL) {
      super._dragCallback(evt);
      return;
    }

    const invert = this.configuration.invert;
    this.configuration.invert = !invert;
    try {
      super._dragCallback(evt);
    } finally {
      this.configuration.invert = invert;
    }
  }
}

export default ZoomTool;
