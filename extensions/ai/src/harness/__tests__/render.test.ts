import { encodePngGray8 } from '../render/png';
import { downscaleAreaAverage, targetSize } from '../render/resample';
import { renderGrayscale } from '../render/voi';

/** `Int32Array` so tests can use negative Hounsfield-like values. */
function frameOf(values: number[], columns = values.length) {
  return { rows: values.length / columns, columns, data: Int32Array.from(values) };
}

describe('renderGrayscale', () => {
  it('uses the DICOM window when present and says so', () => {
    const result = renderGrayscale(frameOf([0, 1000, 2000, 3000]), {
      windowCenter: 2000,
      windowWidth: 4000,
    });

    expect(result.origin).toBe('dicom-tag');
    expect(result.voiFunction).toBe('LINEAR');
    expect(result.windowCenter).toBe(2000);
    expect(result.windowWidth).toBe(4000);
  });

  it('applies rescale before the window', () => {
    // Without rescale, 1000 sits in the middle of the 0..2000 window.
    const plain = renderGrayscale(frameOf([1000]), {
      windowCenter: 1000,
      windowWidth: 2000,
    });

    // With slope 2 / intercept 0 the same sample is 2000, i.e. the top of the
    // window, so it must come out brighter, not the same.
    const rescaled = renderGrayscale(frameOf([1000]), {
      windowCenter: 1000,
      windowWidth: 2000,
      rescaleSlope: 2,
      rescaleIntercept: 0,
    });

    expect(plain.gray8[0]).toBe(128);
    expect(rescaled.gray8[0]).toBe(255);
  });

  it('falls back to a percentile window and records that origin', () => {
    const result = renderGrayscale(frameOf([0, 10, 20, 30, 40, 50, 60, 70]), {});

    expect(result.origin).toBe('percentile');
    expect(result.voiFunction).toBe('PERCENTILE');
    expect(result.windowWidth).toBeGreaterThan(0);
  });

  it('inverts MONOCHROME1 into MONOCHROME2 semantics', () => {
    const mono2 = renderGrayscale(frameOf([0, 5000]), { windowCenter: 2500, windowWidth: 5000 });
    const mono1 = renderGrayscale(frameOf([0, 5000]), {
      windowCenter: 2500,
      windowWidth: 5000,
      photometricInterpretation: 'MONOCHROME1',
    });

    expect(mono1.invertedForDisplay).toBe(true);
    expect(Array.from(mono1.gray8)).toEqual(Array.from(mono2.gray8, value => 255 - value));
  });

  it('can keep the raw polarity when asked', () => {
    const result = renderGrayscale(frameOf([0, 5000]), {
      photometricInterpretation: 'MONOCHROME1',
      invertMono1: false,
    });

    expect(result.invertedForDisplay).toBe(false);
  });

  it('clamps instead of wrapping at the window edges', () => {
    const result = renderGrayscale(frameOf([-10000, 0, 10000]), {
      windowCenter: 0,
      windowWidth: 100,
    });

    expect(result.gray8[0]).toBe(0);
    expect(result.gray8[2]).toBe(255);
  });

  it('is deterministic: the same input gives the same bytes', () => {
    const data = Array.from({ length: 256 }, (_, index) => (index * 37) % 4096);
    const first = renderGrayscale(frameOf(data), { windowCenter: 2048, windowWidth: 4096 });
    const second = renderGrayscale(frameOf(data), { windowCenter: 2048, windowWidth: 4096 });

    expect(Array.from(first.gray8)).toEqual(Array.from(second.gray8));
  });

  it('does not divide by zero on a flat image', () => {
    const result = renderGrayscale(frameOf([100, 100, 100, 100]), {
      windowCenter: 100,
      windowWidth: 100,
    });

    expect(result.gray8.every(value => Number.isFinite(value))).toBe(true);
  });
});

describe('targetSize', () => {
  it('keeps the aspect ratio and the long side', () => {
    const size = targetSize(2048, 1024, 1024);

    expect(size.width).toBe(1024);
    expect(size.height).toBe(512);
    expect(size.scale).toBeCloseTo(0.5);
  });

  it('never upscales', () => {
    const size = targetSize(200, 100, 1568);

    expect(size).toMatchObject({ width: 200, height: 100, scale: 1 });
  });

  it('keeps at least one pixel', () => {
    const size = targetSize(10000, 1, 64);

    expect(size.width).toBe(64);
    expect(size.height).toBe(1);
  });
});

describe('downscaleAreaAverage', () => {
  it('averages each block instead of sampling one pixel', () => {
    // 2x2 block of 0,0,0,255 averages to 64, nearest would give 0 or 255.
    const source = {
      width: 2,
      height: 2,
      data: Uint8Array.from([0, 0, 0, 255]),
    };

    const result = downscaleAreaAverage(source, 1, 1);

    expect(result.data[0]).toBe(64);
  });

  it('returns a copy when the size is unchanged', () => {
    const source = { width: 2, height: 1, data: Uint8Array.from([1, 2]) };
    const result = downscaleAreaAverage(source, 2, 1);

    expect(Array.from(result.data)).toEqual([1, 2]);
    expect(result.data).not.toBe(source.data);
  });

  it('handles non-integer ratios', () => {
    const source = {
      width: 3,
      height: 1,
      data: Uint8Array.from([0, 90, 180]),
    };

    const result = downscaleAreaAverage(source, 2, 1);

    // Target pixel 0 covers source x 0..1.5: (0*1 + 90*0.5) / 1.5 = 30.
    // Target pixel 1 covers source x 1.5..3: (90*0.5 + 180*1) / 1.5 = 150.
    expect(result.width).toBe(2);
    expect(result.data[0]).toBe(30);
    expect(result.data[1]).toBe(150);
  });
});

describe('encodePngGray8', () => {
  it('writes a valid png header for grayscale 8-bit', () => {
    const png = encodePngGray8(2, 2, Uint8Array.from([0, 128, 255, 64]));

    expect(Array.from(png.subarray(0, 8))).toEqual([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ]);
    // IHDR starts at byte 8: length(4) type(4) then width/height.
    expect(readUint32(png, 16)).toBe(2);
    expect(readUint32(png, 20)).toBe(2);
    expect(png[24]).toBe(8);
    expect(png[25]).toBe(0);
  });

  it('is byte-identical across calls', () => {
    const pixels = Uint8Array.from({ length: 256 }, (_, index) => index);

    expect(Array.from(encodePngGray8(16, 16, pixels))).toEqual(
      Array.from(encodePngGray8(16, 16, pixels))
    );
  });

  it('rejects a pixel buffer of the wrong size', () => {
    expect(() => encodePngGray8(2, 2, Uint8Array.from([1, 2, 3]))).toThrow(/expected 4 pixels/);
  });

  it('handles a single pixel', () => {
    const png = encodePngGray8(1, 1, Uint8Array.from([7]));

    expect(png.length).toBeGreaterThan(50);
    expect(readUint32(png, 16)).toBe(1);
  });

  it('keeps the chunk order IHDR, IDAT, IEND', () => {
    const png = encodePngGray8(4, 4, new Uint8Array(16));
    const types: string[] = [];

    let offset = 8;
    while (offset < png.length) {
      const length = readUint32(png, offset);
      const type = String.fromCharCode(...png.subarray(offset + 4, offset + 8));
      types.push(type);
      offset += 12 + length;
    }

    expect(types).toEqual(['IHDR', 'IDAT', 'IEND']);
  });
});

function readUint32(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) |
      (bytes[offset + 1] << 16) |
      (bytes[offset + 2] << 8) |
      bytes[offset + 3]) >>>
    0
  );
}
