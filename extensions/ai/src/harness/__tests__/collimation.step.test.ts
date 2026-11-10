import { detectCollimation } from '../render/collimation';

/**
 * The difference between "a dark band at the edge" and "collimation" is a step:
 * the beam either reached the detector there or it did not. A smooth falloff is
 * anatomy or a heel effect and must not be reported as a mask, otherwise every
 * chest radiograph tells the model "the dark edge is collimation".
 */
describe('detectCollimation step requirement', () => {
  function gradient(width = 64, height = 64): Uint8Array {
    const data = new Uint8Array(width * height);

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        data[y * width + x] = Math.round((x / (width - 1)) * 200);
      }
    }

    return data;
  }

  function collimated(width = 64, height = 64, border = 8): Uint8Array {
    const data = new Uint8Array(width * height);

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const isBorder = x < border || y < border || x >= width - border || y >= height - border;
        data[y * width + x] = isBorder ? 0 : 180;
      }
    }

    return data;
  }

  it('does not report collimation for a smooth gradient', () => {
    const result = detectCollimation(gradient(), 64, 64);

    expect(result.applied).toBe(false);
    expect(result.rect).toEqual({ left: 0, top: 0, right: 0, bottom: 0 });
  });

  it('does not report a soft ramp at one edge', () => {
    const width = 64;
    const height = 64;
    const data = new Uint8Array(width * height);

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        // 10 px ramp from 0 to 60, then anatomy at 180.
        data[y * width + x] = x < 10 ? Math.round(x * 6) : 180;
      }
    }

    expect(detectCollimation(data, width, height).applied).toBe(false);
  });

  it('reports a hard black frame', () => {
    const result = detectCollimation(collimated(), 64, 64);

    expect(result.applied).toBe(true);
    expect(result.rect).toEqual({ left: 8, top: 8, right: 8, bottom: 8 });
  });

  it('reports a single collimated edge', () => {
    const width = 64;
    const height = 64;
    const data = new Uint8Array(width * height);

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        data[y * width + x] = x >= 6 ? 180 : 0;
      }
    }

    const result = detectCollimation(data, width, height);

    expect(result.applied).toBe(true);
    expect(result.rect.left).toBe(6);
    expect(result.rect.top).toBe(0);
    expect(result.rect.right).toBe(0);
    expect(result.rect.bottom).toBe(0);
  });
});
