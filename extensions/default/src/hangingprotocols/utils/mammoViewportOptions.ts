import { getMammoLaterality } from './mammoViewKey';

export const rightDisplayArea = {
  storeAsInitialCamera: true,
  imageArea: [1, 1],
  imageCanvasPoint: {
    imagePoint: [0, 0.5],
    canvasPoint: [0, 0.5],
  },
};

export const leftDisplayArea = {
  storeAsInitialCamera: true,
  imageArea: [1, 1],
  imageCanvasPoint: {
    imagePoint: [1, 0.5],
    canvasPoint: [1, 0.5],
  },
};

function getInstance(displaySet) {
  return displaySet?.images?.[0] ?? displaySet?.instance ?? displaySet;
}

function normalizeOrientationDir(value) {
  const token = String(value ?? '')
    .toUpperCase()
    .trim();
  if (!token) {
    return undefined;
  }
  return token[0];
}

function asOrientationPair(value) {
  if (Array.isArray(value) && value.length >= 2) {
    return value;
  }
  if (typeof value === 'string' && value.includes('\\')) {
    const parts = value.split('\\');
    return parts.length >= 2 ? parts : null;
  }
  return null;
}

/**
 * DICOM patient axes: +X patient left, +Y posterior, +Z head.
 * Row cosines are the direction of increasing columns (image left → right).
 */
function orientationFromImageOrientationPatient(imageOrientationPatient) {
  if (!Array.isArray(imageOrientationPatient) || imageOrientationPatient.length < 3) {
    return null;
  }
  const [rowX, rowY, rowZ] = imageOrientationPatient.map(Number);
  if (![rowX, rowY, rowZ].every(Number.isFinite)) {
    return null;
  }
  const ax = Math.abs(rowX);
  const ay = Math.abs(rowY);
  const az = Math.abs(rowZ);
  if (ay >= ax && ay >= az && ay > 0) {
    return [rowY > 0 ? 'P' : 'A', 'F'];
  }
  if (ax >= ay && ax >= az && ax > 0) {
    return [rowX > 0 ? 'L' : 'R', 'F'];
  }
  if (az > 0) {
    return [rowZ > 0 ? 'H' : 'F', 'A'];
  }
  return null;
}

function getPatientOrientation(displaySet) {
  const instance = getInstance(displaySet);
  return (
    asOrientationPair(instance?.PatientOrientation) ??
    asOrientationPair(displaySet?.PatientOrientation) ??
    orientationFromImageOrientationPatient(
      instance?.ImageOrientationPatient ?? displaySet?.ImageOrientationPatient
    )
  );
}

/**
 * Returns which image edge the chest wall sits on, or null when unknown.
 *
 * PatientOrientation (0020,0020): the first value is the row direction,
 * image left → right. The chest wall is posterior, so P/A on that axis
 * names the side directly. L/R on that axis names the medial side instead
 * (right breast medial is patient left, left breast medial is patient right).
 */
export function getChestWallImageSide(displaySet, laterality = getMammoLaterality(displaySet)) {
  const orientation = getPatientOrientation(displaySet);
  if (!orientation) {
    return null;
  }

  const towardImageRight = normalizeOrientationDir(orientation[0]);
  if (!towardImageRight) {
    return null;
  }

  if (towardImageRight === 'P') {
    return 'right';
  }
  if (towardImageRight === 'A') {
    return 'left';
  }

  if (towardImageRight === 'L' || towardImageRight === 'R') {
    if (!laterality) {
      return null;
    }
    const medial = laterality === 'R' ? 'L' : 'R';
    return towardImageRight === medial ? 'right' : 'left';
  }

  return null;
}

function defaultChestWallSide(laterality, viewportSide) {
  if (laterality === 'R') {
    return 'right';
  }
  if (laterality === 'L') {
    return 'left';
  }
  return viewportSide === 'left' ? 'right' : 'left';
}

export function getMammoPresentation(displaySet, viewportSide: 'left' | 'right') {
  const laterality = getMammoLaterality(displaySet);
  const chestWall =
    getChestWallImageSide(displaySet, laterality) ?? defaultChestWallSide(laterality, viewportSide);
  const wantChestWallOn = viewportSide === 'left' ? 'right' : 'left';
  const chestWallOnOuterEdge = chestWall !== wantChestWallOn;

  if (chestWallOnOuterEdge) {
    return {
      flipHorizontal: true,
      displayArea: viewportSide === 'left' ? rightDisplayArea : leftDisplayArea,
    };
  }

  return {
    flipHorizontal: false,
    displayArea: viewportSide === 'left' ? leftDisplayArea : rightDisplayArea,
  };
}

type MammoViewportCustomOptions = {
  viewportSide: 'left' | 'right';
  defaultValue?: typeof leftDisplayArea | boolean;
};

export function mammoDisplayArea(this: MammoViewportCustomOptions, displaySets) {
  const presentation = getMammoPresentation(displaySets?.[0], this.viewportSide);
  return presentation.displayArea ?? this.defaultValue;
}

export function mammoFlipHorizontal(this: MammoViewportCustomOptions, displaySets) {
  return getMammoPresentation(displaySets?.[0], this.viewportSide).flipHorizontal;
}
