import { buildAnnotationSet, fromViewerMeasurement } from '../annotations/fromMeasurements';
import {
  dicomPixelToRender,
  isInsideRender,
  planeFromTags,
  worldToDicomPixel,
  worldToRender,
} from '../annotations/geometry';
import type { ImageManifest } from '../schema/bundle';
import { cropToCollimation, detectCollimation } from '../render/collimation';

const plane = {
  origin: [0, 0, 0] as [number, number, number],
  rowDirection: [1, 0, 0] as [number, number, number],
  columnDirection: [0, 1, 0] as [number, number, number],
  spacing: [0.5, 0.2] as [number, number],
  rows: 100,
  columns: 100,
};

function image(overrides: Partial<ImageManifest> = {}): ImageManifest {
  return {
    renderId: 'img_01',
    imageId: 'wadouri:test',
    sopInstanceUID: '1.2.3.1',
    seriesInstanceUID: '1.2.3',
    frameNumber: 1,
    file: 'img_01.png',
    width: 50,
    height: 50,
    sha256: 'a'.repeat(64),
    rendering: {
      polarity: 'MONOCHROME2',
      invertedForDisplay: false,
      voi: { windowCenter: 100, windowWidth: 200, function: 'LINEAR', origin: 'dicom-tag' },
      rescale: { slope: 1, intercept: 0 },
      bitDepth: 8,
      orientation: null,
      burnedInLabels: [],
      collimationMaskApplied: false,
      sourceRows: 100,
      sourceColumns: 100,
      scale: 0.5,
    },
    ...overrides,
  };
}

describe('geometry', () => {
  it('maps the first pixel centre to (0, 0)', () => {
    expect(worldToDicomPixel([0, 0, 0], plane)).toEqual([0, 0]);
  });

  it('uses column spacing for the row direction and vice versa', () => {
    // 2 mm along x = 10 columns (spacing[1] = 0.2).
    expect(worldToDicomPixel([2, 0, 0], plane)).toEqual([10, 0]);
    // 2 mm along y = 4 rows (spacing[0] = 0.5).
    expect(worldToDicomPixel([0, 2, 0], plane)).toEqual([0, 4]);
  });

  it('ignores the through-plane component', () => {
    expect(worldToDicomPixel([1, 1, 999], plane)).toEqual([5, 2]);
  });

  it('applies the render scale and offset', () => {
    expect(
      dicomPixelToRender([10, 4], { scale: 0.5, width: 50, height: 50, offset: [0, 0] })
    ).toEqual({
      x: 5,
      y: 2,
    });
    expect(
      dicomPixelToRender([0, 0], { scale: 0.5, width: 50, height: 50, offset: [3, 7] })
    ).toEqual({
      x: 3,
      y: 7,
    });
  });

  it('composes patient → dicom → render', () => {
    expect(
      worldToRender([1, 1, 0], plane, { scale: 0.5, width: 50, height: 50, offset: [0, 0] })
    ).toEqual({
      x: 2.5,
      y: 1,
    });
  });

  it('detects points outside the render', () => {
    const transform = { scale: 0.5, width: 50, height: 50, offset: [0, 0] as [number, number] };

    expect(isInsideRender({ x: 10, y: 10 }, transform)).toBe(true);
    expect(isInsideRender({ x: 60, y: 10 }, transform)).toBe(false);
    expect(isInsideRender({ x: 51, y: 10 }, transform, 2)).toBe(true);
  });

  it('builds a plane from tags and rejects an incomplete one', () => {
    const fromTags = planeFromTags({
      ImagePositionPatient: [-10, -20, 5],
      ImageOrientationPatient: [1, 0, 0, 0, 1, 0],
      PixelSpacing: [0.5, 0.5],
      Rows: 10,
      Columns: 10,
    });

    expect(fromTags?.origin).toEqual([-10, -20, 5]);
    expect(planeFromTags({ Rows: 10, Columns: 10 })).toBeUndefined();
    expect(
      planeFromTags({
        ImagePositionPatient: [0, 0, 0],
        ImageOrientationPatient: [1, 0, 0, 0, 1, 0],
        PixelSpacing: [0, 0],
        Rows: 10,
        Columns: 10,
      })
    ).toBeUndefined();
  });
});

describe('buildAnnotationSet', () => {
  const measurement = {
    uid: 'm1',
    label: 'line',
    toolName: 'Length',
    value: 12.5,
    unit: 'mm',
    pointsWorld: [
      [1, 1, 0],
      [2, 2, 0],
    ] as Array<[number, number, number]>,
    sopInstanceUID: '1.2.3.1',
    text: 'очаг',
  };

  it('converts points into rendered pixels', () => {
    const result = buildAnnotationSet(
      [measurement],
      [{ sopInstanceUID: '1.2.3.1', imageId: 'wadouri:test', plane }],
      [image()]
    );

    expect(result.annotations.measurements[0].pointsPixels).toEqual([
      [2.5, 1],
      [5, 2],
    ]);
    expect(result.annotations.measurements[0].text).toBe('очаг');
    expect(result.annotations.transformedTo).toEqual([
      { imageId: 'wadouri:test', scale: 0.5, offset: [0, 0] },
    ]);
    expect(result.skipped).toEqual([]);
  });

  it('keeps the measurement in patient space when the plane is unknown', () => {
    const result = buildAnnotationSet(
      [measurement],
      [{ sopInstanceUID: '1.2.3.1', imageId: 'wadouri:test' }],
      [image()]
    );

    expect(result.annotations.measurements[0].pointsPixels).toEqual([]);
    expect(result.annotations.measurements[0].pointsWorld).toHaveLength(2);
    expect(result.skipped[0].reason).toMatch(/ImagePositionPatient/);
  });

  it('does not clamp a point that falls outside the frame', () => {
    const far = {
      ...measurement,
      pointsWorld: [[1000, 1000, 0]] as Array<[number, number, number]>,
    };
    const result = buildAnnotationSet(
      [far],
      [{ sopInstanceUID: '1.2.3.1', imageId: 'wadouri:test', plane }],
      [image()]
    );

    expect(result.annotations.measurements[0].pointsPixels).toEqual([]);
    expect(result.skipped[0].reason).toMatch(/outside/);
  });

  it('keeps a measurement on an instance that was not rendered', () => {
    const result = buildAnnotationSet([{ ...measurement, sopInstanceUID: '9.9.9' }], [], [image()]);

    expect(result.annotations.measurements).toHaveLength(1);
    expect(result.skipped[0].reason).toMatch(/not rendered/);
  });

  it('records each image transform once', () => {
    const second = { ...measurement, uid: 'm2' };
    const result = buildAnnotationSet(
      [measurement, second],
      [{ sopInstanceUID: '1.2.3.1', imageId: 'wadouri:test', plane }],
      [image()]
    );

    expect(result.annotations.transformedTo).toHaveLength(1);
  });
});

describe('fromViewerMeasurement', () => {
  it('maps an OHIF measurement with array points', () => {
    const mapped = fromViewerMeasurement({
      uid: 'm1',
      label: 'ROI',
      toolName: 'EllipticalROI',
      value: 42,
      unit: 'mm2',
      SOPInstanceUID: '1.2.3.1',
      data: [{ points: [[1, 2, 3]], text: 'комментарий' }],
    });

    expect(mapped).toMatchObject({
      uid: 'm1',
      toolName: 'EllipticalROI',
      value: 42,
      unit: 'mm2',
      sopInstanceUID: '1.2.3.1',
      text: 'комментарий',
    });
    expect(mapped?.pointsWorld).toEqual([[1, 2, 3]]);
  });

  it('maps object points and falls back to the given instance', () => {
    const mapped = fromViewerMeasurement(
      { toolName: 'Length', value: '7', data: [{ points: [{ x: 1, y: 2 }] }] },
      '1.2.3.9'
    );

    expect(mapped?.pointsWorld).toEqual([[1, 2, 0]]);
    expect(mapped?.sopInstanceUID).toBe('1.2.3.9');
    expect(mapped?.value).toBe(7);
  });

  it('returns undefined without points or an instance', () => {
    expect(fromViewerMeasurement({ toolName: 'Length', data: [] })).toBeUndefined();
    expect(
      fromViewerMeasurement({ toolName: 'Length', data: [{ points: [[1, 2, 3]] }] })
    ).toBeUndefined();
  });
});

describe('detectCollimation', () => {
  function uniform(width: number, height: number, value: number): Uint8Array {
    return new Uint8Array(width * height).fill(value);
  }

  function withBorders(width: number, height: number, border: number, inside: number): Uint8Array {
    const data = new Uint8Array(width * height);

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const isBorder = x < border || y < border || x >= width - border || y >= height - border;
        data[y * width + x] = isBorder ? 0 : inside;
      }
    }

    return data;
  }

  it('finds black bands on all four edges', () => {
    const width = 40;
    const height = 40;
    const result = detectCollimation(withBorders(width, height, 5, 200), width, height);

    expect(result.applied).toBe(true);
    expect(result.rect).toEqual({ left: 5, top: 5, right: 5, bottom: 5 });
  });

  it('reports nothing for a uniform bright image', () => {
    const result = detectCollimation(uniform(20, 20, 180), 20, 20);

    expect(result).toEqual({
      applied: false,
      rect: { left: 0, top: 0, right: 0, bottom: 0 },
      borderLevel: 0,
    });
  });

  it('reports nothing for a uniformly dark image (it is not a border)', () => {
    const result = detectCollimation(uniform(20, 20, 1), 20, 20);

    expect(result.applied).toBe(false);
  });

  it('refuses to trim more than a quarter of a dimension', () => {
    const width = 40;
    const height = 40;
    // 30 dark columns out of 40: more than 25%, so it is anatomy, not collimation.
    const data = new Uint8Array(width * height).fill(200);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < 30; x++) {
        data[y * width + x] = 0;
      }
    }

    expect(detectCollimation(data, width, height).applied).toBe(false);
  });

  it('can be disabled per call', () => {
    const result = detectCollimation(new Uint8Array(4), 2, 2, { minBandPx: 1 });

    expect(result.applied).toBe(false);
  });
});

describe('cropToCollimation', () => {
  it('removes the bands and keeps the inside', () => {
    const width = 4;
    const height = 4;
    const data = new Uint8Array([0, 0, 0, 0, 0, 9, 9, 0, 0, 9, 9, 0, 0, 0, 0, 0]);

    const cropped = cropToCollimation(data, width, height, {
      left: 1,
      top: 1,
      right: 1,
      bottom: 1,
    });

    expect(cropped.width).toBe(2);
    expect(cropped.height).toBe(2);
    expect(Array.from(cropped.data)).toEqual([9, 9, 9, 9]);
  });

  it('returns the input when the rectangle would empty the image', () => {
    const data = new Uint8Array([1, 2, 3, 4]);
    // One column from each side of a 2-wide image leaves nothing.
    const cropped = cropToCollimation(data, 2, 2, { left: 1, top: 0, right: 1, bottom: 0 });

    expect(cropped.width).toBe(2);
    expect(cropped.height).toBe(2);
    expect(Array.from(cropped.data)).toEqual([1, 2, 3, 4]);
  });
});
