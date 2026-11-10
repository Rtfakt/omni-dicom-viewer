import { selectFrames } from '../bundle/frameSelection';
import { buildBundle } from '../bundle/buildBundle';
import { validateBundle } from '../schema/validate';
import { renderStudyImages } from '../render/renderStudy';
import { resolveModelProfile } from '../schema/modelProfile';
import { makeInstance } from './support';
import type { RawInstance } from '../schema/rawInstance';

/** A 20-slice stack at 2.5 mm spacing along z. */
function stack(count = 20): RawInstance[] {
  return Array.from({ length: count }, (_, index) =>
    makeInstance({
      sopInstanceUID: `1.2.3.4.1.${index + 1}`,
      seriesInstanceUID: '1.2.3.4.1',
      instanceNumber: index + 1,
      numberOfFrames: 1,
      tags: {
        Modality: 'CT',
        Rows: 8,
        Columns: 8,
        PixelSpacing: [0.7, 0.7],
        ImagePositionPatient: [0, 0, index * 2.5],
        ImageOrientationPatient: [1, 0, 0, 0, 1, 0],
        SliceThickness: 2.5,
        WindowCenter: 40,
        WindowWidth: 400,
        PhotometricInterpretation: 'MONOCHROME2',
      },
    })
  );
}

describe('selectFrames', () => {
  it('keeps everything when no request is given', () => {
    const result = selectFrames(stack(), undefined);

    expect(result.instances).toHaveLength(20);
    expect(result.selections).toEqual([]);
    expect(result.scope.frameSelection).toBe('all');
  });

  it('selects by spacing and keeps the last slice', () => {
    const result = selectFrames(stack(), { kind: 'spacing', spacingMm: 10 });

    const zs = result.instances.map(instance => Number(instance.tags.ImagePositionPatient[2]));

    expect(zs).toEqual([0, 10, 20, 30, 40, 47.5]);
    expect(result.scope.frameSelection).toBe('subset');
    expect(result.scope.selectionPolicy?.selectedSopInstanceUIDs).toHaveLength(6);
    expect(result.scope.selectionPolicy?.kind).toBe('spacing');
  });

  it('selects a bounded number of slices', () => {
    const result = selectFrames(stack(), { kind: 'sequential', maxSlices: 5 });

    expect(result.instances.length).toBeLessThanOrEqual(6);
    expect(result.instances.length).toBeGreaterThanOrEqual(4);
    expect(result.scope.selectionPolicy?.reason).toMatch(/every \d+th of 20/);
  });

  it('does not reduce a short stack', () => {
    const result = selectFrames(stack(3), { kind: 'sequential', maxSlices: 2 });

    expect(result.instances).toHaveLength(3);
    expect(result.scope.frameSelection).toBe('all');
  });

  it('falls back to instance order without positions', () => {
    const instances = stack(10).map(instance => ({
      ...instance,
      tags: { ...instance.tags, ImagePositionPatient: undefined },
    }));

    const result = selectFrames(instances, { kind: 'sequential', maxSlices: 4 });

    expect(result.instances.length).toBeLessThanOrEqual(5);
    expect(result.scope.selectionPolicy?.selectedSopInstanceUIDs.length).toBeGreaterThan(0);
  });
});

describe('bundle with a subset scope', () => {
  function bundleWithSelection() {
    const instances = stack();
    const rendered = renderStudyImages({
      instances,
      profile: resolveModelProfile('small-vlm-768'),
    });

    return buildBundle({
      instances,
      images: rendered.images.map(image => image.manifest),
      privacy: {
        profile: 'basic',
        removedTags: 0,
        emptiedTags: 0,
        privateTagsRemoved: 0,
        uidsRemapped: true,
        burnedInAnnotation: 'no',
        pixelRedactionApplied: false,
        overrides: [],
      },
      frameSelection: { kind: 'spacing', spacingMm: 10 },
      generatedAt: '2026-01-01T00:00:00.000Z',
    });
  }

  it('describes only the selected slices', () => {
    const bundle = bundleWithSelection();
    const series = bundle.series[0];

    expect(series.instanceCount).toBe(6);
    expect(series.instanceUIDs).toHaveLength(6);
    expect(bundle.study.instanceCount).toBe(6);
    expect(bundle.images).toHaveLength(6);
  });

  it('passes validation with a selection policy', () => {
    const bundle = bundleWithSelection();

    expect(validateBundle(bundle).errors).toEqual([]);
  });

  it('is rejected when the policy is missing', () => {
    const bundle = bundleWithSelection();
    const result = validateBundle({
      ...bundle,
      scope: { level: 'study', seriesSelection: 'all', frameSelection: 'subset' },
    });

    expect(result.valid).toBe(false);
    expect(result.errors.join(' ')).toMatch(/selectionPolicy/);
  });

  it('is rejected when it lists an instance that is not in the bundle', () => {
    const bundle = bundleWithSelection();
    const result = validateBundle({
      ...bundle,
      scope: {
        ...bundle.scope,
        selectionPolicy: {
          ...(bundle.scope.selectionPolicy as NonNullable<typeof bundle.scope.selectionPolicy>),
          selectedSopInstanceUIDs: ['9.9.9'],
        },
      },
    });

    expect(result.valid).toBe(false);
    expect(result.errors.join(' ')).toMatch(/not in any series/);
  });
});
