import type { ImageManifest, ImageRendering } from '../schema/bundle';
import type { ModelProfile } from '../schema/modelProfile';
import type { RawInstance } from '../schema/rawInstance';
import { sha256Hex } from '../crypto/sha256';
import { encodePngGray8 } from './png';
import { downscaleAreaAverage, targetSize } from './resample';
import { orientationFromImageOrientationPatient, detectBurnedInLabels } from './orientation';
import { detectCollimation, type CollimationRect } from './collimation';
import { renderGrayscale } from './voi';

/**
 * Renders every frame of every series into the PNG the model sees.
 *
 * The output is `pixels-exact`: DICOM polarity is normalized to MONOCHROME2
 * semantics, the VOI comes from `WindowCenter`/`WindowWidth` when present and
 * from a percentile window otherwise, and the same window is applied to all
 * frames of a series (a series whose first projection is bright and second is
 * dark teaches the model nothing).
 *
 * Nothing here depends on a viewport, an engine or `devicePixelRatio`.
 */

export interface RenderStudyInput {
  instances: RawInstance[];
  profile: ModelProfile;
  /** Rendered even when `BurnedInAnnotation` is YES; the caller records the override. */
  allowBurnedIn?: boolean;
  /** Keep the DICOM polarity for the raw copy (mammography). */
  keepMono1?: boolean;
  /** Set to false to skip collimation detection (faster bulk runs). */
  detectCollimation?: boolean;
}

export interface RenderedImage {
  manifest: ImageManifest;
  png: Uint8Array;
  /** Detected collimation bands in source pixels; absent when none were found. */
  collimation?: CollimationRect;
}

export interface RenderStudyResult {
  images: RenderedImage[];
  warnings: string[];
  skipped: Array<{ sopInstanceUID: string; reason: string }>;
}

export function renderStudyImages(input: RenderStudyInput): RenderStudyResult {
  const { instances, profile } = input;
  const warnings: string[] = [];
  const skipped: RenderStudyResult['skipped'] = [];
  const images: RenderedImage[] = [];

  const bySeries = groupBySeries(instances);
  let renderIndex = 0;

  bySeries.forEach(group => {
    const first = group[0];
    const burnedIn = String(first.tags.BurnedInAnnotation ?? '').toUpperCase();

    if (burnedIn === 'YES' && !input.allowBurnedIn) {
      skipped.push({
        sopInstanceUID: first.sopInstanceUID,
        reason: 'BurnedInAnnotation is YES: rendering blocked until an override is recorded',
      });
      return;
    }

    const seriesWindow = resolveSeriesWindow(group);

    group.forEach(instance => {
      if (!instance.pixelFrames?.length) {
        skipped.push({
          sopInstanceUID: instance.sopInstanceUID,
          reason: 'no decoded pixel data (compressed or missing PixelData)',
        });
        return;
      }

      instance.pixelFrames.forEach((frame, frameIndex) => {
        renderIndex++;
        const renderId = `img_${String(renderIndex).padStart(2, '0')}`;

        const voi = renderGrayscale(
          { rows: frame.rows, columns: frame.columns, data: frame.data },
          {
            photometricInterpretation: String(instance.tags.PhotometricInterpretation ?? ''),
            windowCenter: seriesWindow.windowCenter,
            windowWidth: seriesWindow.windowWidth,
            voiOrigin: seriesWindow.origin,
            rescaleSlope: toNumber(instance.tags.RescaleSlope, 1),
            rescaleIntercept: toNumber(instance.tags.RescaleIntercept, 0),
            invertMono1: !input.keepMono1,
          }
        );

        // Collimation is measured on the 8-bit frame before downscaling, so the
        // reported rectangle is in source pixels and stays meaningful.
        const collimation =
          input.detectCollimation === false
            ? { applied: false, rect: { left: 0, top: 0, right: 0, bottom: 0 }, borderLevel: 0 }
            : detectCollimation(voi.gray8, frame.columns, frame.rows);

        const labels = detectBurnedInLabels(
          String(instance.tags.ImageComments ?? ''),
          String(instance.tags.SeriesDescription ?? ''),
          String(instance.tags.ProtocolName ?? '')
        );

        const size = targetSize(frame.columns, frame.rows, profile.maxImageSidePx);
        const scaled = downscaleAreaAverage(
          { width: frame.columns, height: frame.rows, data: voi.gray8 },
          size.width,
          size.height
        );

        const png = encodePngGray8(size.width, size.height, scaled.data);

        const rendering: ImageRendering = {
          polarity: String(instance.tags.PhotometricInterpretation ?? 'MONOCHROME2'),
          invertedForDisplay: voi.invertedForDisplay,
          voi: {
            windowCenter: voi.windowCenter,
            windowWidth: voi.windowWidth,
            function: voi.voiFunction === 'PERCENTILE' ? 'PERCENTILE' : 'LINEAR',
            origin: voi.origin,
          },
          rescale: {
            slope: toNumber(instance.tags.RescaleSlope, 1),
            intercept: toNumber(instance.tags.RescaleIntercept, 0),
          },
          bitDepth: 8,
          orientation: orientationFromImageOrientationPatient(
            instance.tags.ImageOrientationPatient
          ),
          burnedInLabels: labels,
          collimationMaskApplied: collimation.applied,
          sourceRows: frame.rows,
          sourceColumns: frame.columns,
          scale: size.scale,
        };

        images.push({
          collimation: collimation.applied ? collimation.rect : undefined,
          manifest: {
            renderId,
            imageId: instance.sourceUri ?? `dicomfile:${instance.sopInstanceUID}`,
            sopInstanceUID: instance.sopInstanceUID,
            seriesInstanceUID: instance.seriesInstanceUID,
            // DICOM counts frames from 1, and so does everything that reads
            // this field later (SR references, viewer overlays).
            frameNumber: frameIndex + 1,
            file: `${renderId}.png`,
            width: size.width,
            height: size.height,
            sha256: sha256Hex(png),
            rendering,
          },
          png,
        });
      });
    });
  });

  if (!images.length) {
    warnings.push('no images were rendered');
  }

  return { images, warnings, skipped };
}

/**
 * The window is decided once per series: taken from the first instance's tags,
 * or computed as a percentile of the first frame and then reused. Otherwise two
 * projections of the same study could be exported with different brightness,
 * and a model would compare brightness instead of anatomy.
 */
function resolveSeriesWindow(group: RawInstance[]): {
  windowCenter?: number;
  windowWidth?: number;
  origin?: 'dicom-tag' | 'percentile';
} {
  const first = group[0];
  const center = toNumber(first.tags.WindowCenter, NaN);
  const width = toNumber(first.tags.WindowWidth, NaN);

  if (Number.isFinite(center) && Number.isFinite(width) && width > 1) {
    return { windowCenter: center, windowWidth: width, origin: 'dicom-tag' };
  }

  const frame = first.pixelFrames?.[0];

  if (!frame) {
    return {};
  }

  const probe = renderGrayscale(
    { rows: frame.rows, columns: frame.columns, data: frame.data },
    {
      photometricInterpretation: String(first.tags.PhotometricInterpretation ?? ''),
      rescaleSlope: toNumber(first.tags.RescaleSlope, 1),
      rescaleIntercept: toNumber(first.tags.RescaleIntercept, 0),
      invertMono1: false,
    }
  );

  return {
    windowCenter: probe.windowCenter,
    windowWidth: probe.windowWidth,
    origin: 'percentile',
  };
}

function groupBySeries(instances: RawInstance[]): RawInstance[][] {
  const groups = new Map<string, RawInstance[]>();

  instances.forEach(instance => {
    const list = groups.get(instance.seriesInstanceUID);
    if (list) {
      list.push(instance);
    } else {
      groups.set(instance.seriesInstanceUID, [instance]);
    }
  });

  return Array.from(groups.values());
}

function toNumber(value: unknown, fallback: number): number {
  const source = Array.isArray(value) ? value[0] : value;
  const numeric = Number(source);

  return Number.isFinite(numeric) ? numeric : fallback;
}
