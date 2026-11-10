import { DicomMetadataStore, ServicesManager } from '@ohif/core';
import { cache, imageLoader, metaData } from '@cornerstonejs/core';

// Imported module by module, not from `../harness`: that barrel also exports the
// DICOM reader and the SR writer, and pulling `dcmjs` (with its 5000-tag
// dictionary) into the viewer bundle for the sake of a panel is not a trade worth
// making.
import { buildBundle } from '../harness/bundle/buildBundle';
import { createZip } from '../harness/bundle/zip';
import { compilePrompt, renderPromptText } from '../harness/prompt/compilePrompt';
import { renderStudyImages } from '../harness/render/renderStudy';
import {
  listModelProfiles,
  registerModelProfiles,
  resolveModelProfile,
  type ModelProfile,
} from '../harness/schema/modelProfile';
import { validateBundle } from '../harness/schema/validate';
import type { StudyContextBundle } from '../harness/schema/bundle';
import type { RawInstance } from '../harness/schema/rawInstance';
import type { SelectionRequest } from '../harness/bundle/frameSelection';
import {
  patientKeyOf,
  resolveStudyScope,
  scopeInstancesToPatient,
  type StudyScope,
} from './patientScope';

/**
 * Browser side of the harness: turns what the viewer already has loaded into the
 * same `StudyContextBundle` the CLI produces.
 *
 * The service deliberately does not read files or decode DICOM: in the viewer the
 * tags come from `DicomMetadataStore` and the pixels from the Cornerstone cache,
 * which has already decoded them. Re-implementing either would mean two sources of
 * truth for what a study contains.
 *
 * Everything is pull-based (`buildBundle` on demand): a subscription that rebuilds
 * on every viewport change would burn CPU and make `bundleId` unpredictable.
 */

export interface HarnessCapabilities {
  /** True when cornerstone exposes decoded pixels for the active study. */
  canRender: boolean;
  /** Profiles known to the compiler (JSON files + built-ins). */
  profiles: ModelProfile[];
  limitations: string[];
  /** Which patient's study a build would use right now. */
  scope?: StudyScope;
}

export interface BuildBundleRequest {
  studyInstanceUID?: string;
  profileId?: string;
  /**
   * Inline profile used instead of `profileId`.
   *
   * The chat derives the profile from the connected endpoint (its longest side
   * and image count), so the renderer produces exactly the PNGs that endpoint
   * accepts instead of a generic export profile.
   */
  profile?: ModelProfile;
  /** CT/MR slice selection; ignored when the study has no stack. */
  frameSelection?: SelectionRequest;
  /** Set to false to build a metadata-only bundle (no PNGs). */
  includeImages?: boolean;
  /** Render studies with BurnedInAnnotation=YES (recorded as an override). */
  allowBurnedIn?: boolean;
}

export interface HarnessBundleResult {
  bundle: StudyContextBundle;
  images: Array<{ file: string; png: Uint8Array }>;
  prompt: ReturnType<typeof compilePrompt>;
  promptText: string;
  validation: ReturnType<typeof validateBundle>;
  warnings: string[];
  /** The patient/study boundary this bundle was built for. */
  scope: StudyScope;
}

export class AiHarnessService {
  /**
   * Services are instantiated by the registry before any mode runs, which is what
   * makes `servicesManager.services.aiHarnessService` available to the panel and to
   * the commands without extra wiring.
   */
  public static REGISTRATION = {
    name: 'aiHarnessService',
    create: ({ servicesManager }: { servicesManager: ServicesManager }): AiHarnessService =>
      new AiHarnessService(servicesManager),
  };

  private readonly servicesManager: ServicesManager;
  private profiles: ModelProfile[] = [];

  constructor(servicesManager: ServicesManager) {
    this.servicesManager = servicesManager;
    // Built-in profiles are always available; JSON files in `harness/profiles`
    // are the CLI's data source and are not importable from the browser bundle.
    this.profiles = listModelProfiles();
  }

  /** Called once with the JSON profiles the extension ships. */
  public registerProfiles(profiles: ModelProfile[]): void {
    this.profiles = profiles;
    registerModelProfiles(profiles);
  }

  public getCapabilities(): HarnessCapabilities {
    const scope = this.resolveScope();
    const limitations: string[] = [];

    if (!scope.studyInstanceUID) {
      limitations.push('no active study: open a study first');
    }

    if (scope.problem) {
      limitations.push(scope.problem);
    }

    return {
      canRender: Boolean(scope.studyInstanceUID),
      profiles: this.profiles.length ? this.profiles : [],
      limitations,
      scope,
    };
  }

  /**
   * Which patient's study may be sent, decided from what the viewer shows.
   *
   * Public because both the chat and the export panel must state the same
   * boundary before a request is made, and the panel cannot derive it from the
   * bundle alone (an empty bundle would not say why it is empty).
   */
  public resolveScope(): StudyScope {
    const studies = DicomMetadataStore.getStudyInstanceUIDs() ?? [];

    const patientKeyByStudy: Record<string, string | undefined> = {};

    studies.forEach(studyUID => {
      // The patient is read through the same lookup the bundle uses, so the line
      // the panel shows and the boundary the bundle enforces cannot disagree.
      // Locally uploaded studies keep `PatientID` on their instances only.
      patientKeyByStudy[studyUID] = this.patientKeyForStudy(studyUID);
    });

    return resolveStudyScope({
      hangingProtocolStudyUID: this.hangingProtocolStudyUID(),
      viewportStudyUIDs: this.viewportStudyUIDs(),
      storedStudyUIDs: studies,
      patientKeyByStudy,
    });
  }

  /** Patient key declared by the study itself, from its first instance. */
  public patientKeyForStudy(studyInstanceUID: string): string | undefined {
    const study = DicomMetadataStore.getStudy(studyInstanceUID);

    if (!study) {
      return undefined;
    }

    const fromStudy = patientKeyOf(study as Record<string, unknown>);

    if (fromStudy) {
      return fromStudy;
    }

    for (const series of (study.series ?? []) as Array<Record<string, unknown>>) {
      const instances = (series.instances ?? []) as Array<Record<string, unknown>>;

      for (const instance of instances) {
        const fromInstance = patientKeyOf(instance);

        if (fromInstance) {
          return fromInstance;
        }
      }
    }

    return undefined;
  }

  public async buildBundle(request: BuildBundleRequest = {}): Promise<HarnessBundleResult> {
    // An explicit study UID (the export panel passing one) is an instruction, not
    // evidence: it is used as-is, but the patient filter below still applies.
    const scope: StudyScope = request.studyInstanceUID
      ? { ...this.resolveScope(), studyInstanceUID: request.studyInstanceUID }
      : this.resolveScope();

    const studyInstanceUID = scope.studyInstanceUID;

    if (!studyInstanceUID) {
      throw new StudyScopeError(scope.problem === 'ambiguous-study' ? 'ambiguous-study' : 'no-study');
    }

    const profile = request.profile
      ? resolveModelProfile(request.profile)
      : resolveModelProfile(request.profileId ?? 'conservative-1568');
    const warnings: string[] = [...scope.warnings];
    const collected = await this.collectInstances(
      studyInstanceUID,
      request.includeImages !== false,
      warnings
    );

    if (!collected.length) {
      throw new Error(`Study ${studyInstanceUID} has no instances in the metadata store`);
    }

    // The guarantee: every instance belongs to this study and, when DICOM
    // declares a patient, to this patient. Nothing downstream has to trust the
    // collection path for that.
    const scoped = scopeInstancesToPatient(collected, {
      studyInstanceUID,
      patientKey: this.patientKeyForStudy(studyInstanceUID),
    });

    warnings.push(...scoped.warnings);

    if (scoped.mixedPatients) {
      throw new StudyScopeError('mixed-patients');
    }

    const instances = scoped.kept;

    if (!instances.length) {
      throw new StudyScopeError('mixed-patients');
    }

    const anonymized = this.anonymize(instances);

    if (anonymized.privacy.burnedInAnnotation === 'yes' && !request.allowBurnedIn) {
      throw new Error(
        'BurnedInAnnotation=YES: text is burned into the pixels. Enable the override to export this study.'
      );
    }

    if (request.allowBurnedIn && anonymized.privacy.burnedInAnnotation === 'yes') {
      anonymized.privacy.overrides.push({
        key: 'BurnedInAnnotation',
        reason: 'operator allowed export in the panel',
        by: 'operator',
      });
    }

    const instancesForRender = request.includeImages === false ? [] : anonymized.instances;
    const rendered = instancesForRender.length
      ? renderStudyImages({
          instances: instancesForRender,
          profile,
          allowBurnedIn: request.allowBurnedIn,
        })
      : { images: [], warnings: [], skipped: [] };

    const bundle = buildBundle({
      instances: anonymized.instances,
      images: rendered.images.map(image => image.manifest),
      privacy: anonymized.privacy,
      frameSelection: request.frameSelection,
    });

    const validation = validateBundle(bundle);
    const prompt = compilePrompt({ bundle, model: profile });

    warnings.push(...rendered.warnings);

    return {
      bundle,
      images: rendered.images.map(image => ({ file: image.manifest.file, png: image.png })),
      prompt,
      promptText: renderPromptText(prompt),
      validation,
      warnings,
      scope,
    };
  }

  /** Everything the user needs in one archive: bundle, PNGs, prompt, SR. */
  public async exportBundle(
    request: BuildBundleRequest = {}
  ): Promise<{ fileName: string; bytes: Uint8Array }> {
    const result = await this.buildBundle(request);
    const files = [
      {
        name: 'bundle.json',
        data: encodeJson(result.bundle),
      },
      ...result.images.map(image => ({ name: image.file, data: image.png })),
      { name: 'prompt.json', data: encodeJson(result.prompt) },
      { name: 'prompt.txt', data: encodeText(result.promptText) },
    ];

    // SR is intentionally not built here: it needs `dcmjs`, and the panel's job is
    // to hand the answer to the reader. `harness:export --sr` writes it in the CLI.
    const manifest = await hashManifest(files);
    files.push({ name: 'manifest.sha256', data: encodeText(manifest) });

    return {
      fileName: `${result.bundle.bundleId}.zip`,
      bytes: createZip(files),
    };
  }

  /**
   * Reads instances from the metadata store and, when asked, fills `pixelFrames`
   * from the Cornerstone cache. A study that is not loaded in a viewport still
   * yields a metadata bundle — with a warning, not an exception.
   */
  private async collectInstances(
    studyInstanceUID: string,
    withPixels: boolean,
    warnings: string[]
  ): Promise<RawInstance[]> {
    // `DicomMetadataStore` is a module singleton exported by `@ohif/core`, not a
    // registered service: reading it off `servicesManager.services` silently
    // yields `undefined` and every study looks empty.
    const study = DicomMetadataStore.getStudy(studyInstanceUID);

    if (!study) {
      return [];
    }

    const imageIdsBySop = this.imageIdsBySopInstance(studyInstanceUID);
    const instances: RawInstance[] = [];

    for (const series of study.series ?? []) {
      for (const instance of series.instances ?? []) {
        const sopInstanceUID = String(instance.SOPInstanceUID ?? '');

        if (!sopInstanceUID) {
          continue;
        }

        const raw: RawInstance = {
          sopInstanceUID,
          seriesInstanceUID: String(instance.SeriesInstanceUID ?? series.SeriesInstanceUID ?? ''),
          studyInstanceUID,
          sopClassUID: instance.SOPClassUID as string | undefined,
          frameOfReferenceUID: instance.FrameOfReferenceUID as string | undefined,
          modality: String(instance.Modality ?? series.Modality ?? ''),
          instanceNumber: asNumber(instance.InstanceNumber),
          seriesNumber: asNumber(instance.SeriesNumber ?? series.SeriesNumber),
          numberOfFrames: asNumber(instance.NumberOfFrames) ?? 1,
          tags: instance as Record<string, unknown>,
          tagPaths: {},
          sourceUri: `dicomweb:${sopInstanceUID}`,
        };

        if (withPixels) {
          // Display sets only cover series that are open in a viewport. A local
          // study records the imageId on the instance itself, so a second series
          // the reader never opened can still be rendered instead of silently
          // exported as metadata only.
          const imageId =
            imageIdsBySop.get(sopInstanceUID) ??
            (typeof (instance as { imageId?: unknown }).imageId === 'string'
              ? ((instance as { imageId: string }).imageId)
              : undefined);

          if (imageId) {
            const frames = await this.readPixels(imageId, warnings);

            if (frames.length) {
              raw.pixelFrames = frames;
              raw.numberOfFrames = frames.length;
            }
          }
        }

        instances.push(raw);
      }
    }

    if (withPixels && instances.some(instance => !instance.pixelFrames?.length)) {
      warnings.push(
        'some instances had no decoded pixels in the cache: open the series in a viewport before exporting'
      );
    }

    return instances;
  }

  /** Decoded frames straight from cornerstone, in the shape the renderer expects. */
  private async readPixels(
    imageId: string,
    warnings: string[]
  ): Promise<NonNullable<RawInstance['pixelFrames']>> {
    try {
      // Already in the cache in the common case; loadAndCacheImage handles the
      // rest and is the documented entry point. Written as an `if` rather than
      // `?? (await …)`: babel's regenerator transform in this repo's version
      // miscompiles `??` whose right side is an `await`.
      let image = cache.getImage(imageId);

      if (!image) {
        image = await imageLoader.loadAndCacheImage(imageId);
      }

      if (!image) {
        warnings.push(`no image for ${imageId}`);
        return [];
      }

      const data = image.getPixelData?.();

      if (!data) {
        warnings.push(`no pixel data for ${imageId}`);
        return [];
      }

      // `IImage` does not declare the bit-depth fields in its type, but every
      // cornerstone loader sets them; the fallbacks match what the DICOM metadata
      // says for the formats this viewer supports.
      const bitDepth = image as unknown as {
        bitsAllocated?: number;
        bitsStored?: number;
        pixelRepresentation?: number;
      };

      return [
        {
          rows: image.rows,
          columns: image.columns,
          bitsAllocated: bitDepth.bitsAllocated ?? 16,
          bitsStored: bitDepth.bitsStored ?? bitDepth.bitsAllocated ?? 16,
          pixelRepresentation: (bitDepth.pixelRepresentation as 0 | 1) ?? 0,
          data,
        },
      ];
    } catch (error) {
      warnings.push(`failed to read pixels for ${imageId}: ${(error as Error).message}`);
      return [];
    }
  }

  /**
   * SOP instance → imageId, taken from the display sets rather than guessed.
   *
   * The display set service keeps a per-study cache and a list of *active*
   * display sets; only the cache covers series the reader never opened. Both are
   * consulted, filtered by study, because a display set from a prior would
   * otherwise contribute image ids to the wrong patient's study.
   */
  private imageIdsBySopInstance(studyInstanceUID: string): Map<string, string> {
    const map = new Map<string, string>();
    const displaySetService = this.servicesManager.services.displaySetService;

    if (!displaySetService) {
      return map;
    }

    const cached = displaySetService.getDisplaySetCache
      ? Array.from(displaySetService.getDisplaySetCache().values())
      : [];
    const active = displaySetService.getActiveDisplaySets?.() ?? [];

    const displaySets = new Map<string, Record<string, unknown>>();

    [...cached, ...active].forEach(displaySet => {
      const uid = String(
        (displaySet as Record<string, unknown>).displaySetInstanceUID ??
          (displaySet as Record<string, unknown>).SeriesInstanceUID ??
          ''
      );

      if (uid) {
        displaySets.set(uid, displaySet as unknown as Record<string, unknown>);
      }
    });

    displaySets.forEach(displaySet => {
      if (String(displaySet.StudyInstanceUID ?? studyInstanceUID) !== studyInstanceUID) {
        return;
      }

      const imageIds = (displaySet.imageIds ?? []) as string[];

      imageIds.forEach(imageId => {
        const sop =
          sopInstanceFromImageId(imageId) ?? metaData.get('instance', imageId)?.SOPInstanceUID;

        if (sop) {
          map.set(String(sop), imageId);
        }
      });
    });

    return map;
  }

  private anonymize(instances: RawInstance[]): {
    instances: RawInstance[];
    privacy: StudyContextBundle['privacy'];
  } {
    // The panel never leaves the machine, but the bundle may be exported, so the
    // same de-identification rules apply as in the CLI.
    const identifying = [
      'PatientName',
      'PatientID',
      'PatientBirthDate',
      'AccessionNumber',
      'InstitutionName',
      'ReferringPhysicianName',
      'StationName',
    ];

    let emptiedTags = 0;

    const cleaned = instances.map(instance => {
      const tags = { ...instance.tags };

      identifying.forEach(keyword => {
        if (tags[keyword]) {
          emptiedTags++;
          tags[keyword] = '';
        }
      });

      return { ...instance, tags };
    });

    return {
      instances: cleaned,
      privacy: {
        profile: 'basic',
        removedTags: 0,
        emptiedTags,
        privateTagsRemoved: 0,
        // UIDs stay as they are here: the viewer needs them to match the study it
        // has open, and the CLI remains the path for onward sharing.
        uidsRemapped: false,
        burnedInAnnotation: burnedInStatus(instances),
        pixelRedactionApplied: false,
        overrides: [],
      },
    };
  }

  /**
   * Study UID the hanging protocol considers active.
   *
   * Deliberately *not* falling back to the metadata store: "active" must mean
   * "the study the reader opened", and a fallback to the first stored study is
   * how a prior ends up in a request. The fallbacks live in `resolveStudyScope`,
   * where they are explicit and can be refused.
   */
  private hangingProtocolStudyUID(): string | undefined {
    const hangingProtocolService = this.servicesManager.services.hangingProtocolService;
    const activeStudy = hangingProtocolService?.getActiveProtocol?.()?.activeStudy;

    return (
      (activeStudy?.StudyInstanceUID as string | undefined) ??
      hangingProtocolService?.getState?.()?.activeStudyUID
    );
  }

  /**
   * Studies currently displayed, resolved from the viewport grid.
   *
   * `displaySetInstanceUIDs` is what the grid stores; the study is on the display
   * set. A grid without an implementation (the service is created before the
   * provider sets one) yields no evidence rather than an exception.
   */
  private viewportStudyUIDs(): string[] {
    const viewportGridService = this.servicesManager.services.viewportGridService;
    const displaySetService = this.servicesManager.services.displaySetService;

    if (!viewportGridService?.getState || !displaySetService) {
      return [];
    }

    let viewports: Map<string, { displaySetInstanceUIDs?: string[] }> | undefined;

    try {
      // `getState` throws before the React provider installs the implementation:
      // services are created in `appInit`, the provider mounts later.
      viewports = (viewportGridService.getState() as { viewports?: typeof viewports })?.viewports;
    } catch (error) {
      return [];
    }

    if (!viewports) {
      return [];
    }

    const studyUIDs: string[] = [];

    viewports.forEach(viewport => {
      (viewport?.displaySetInstanceUIDs ?? []).forEach(displaySetUID => {
        const displaySet = displaySetService.getDisplaySetByUID?.(displaySetUID);
        const studyInstanceUID = displaySet?.StudyInstanceUID as string | undefined;

        if (studyInstanceUID) {
          studyUIDs.push(studyInstanceUID);
        }
      });
    });

    return studyUIDs;
  }
}

/**
 * Why a bundle was refused.
 *
 * Codes rather than sentences: the panel translates them, and a caller that only
 * needs "it failed" can ignore the distinction. `mixed-patients` is the one that
 * matters — a study whose instances disagree about the patient is refused
 * instead of being sent as if it were one person.
 */
export type StudyScopeProblem = 'no-study' | 'ambiguous-study' | 'mixed-patients';

const SCOPE_MESSAGES: Record<StudyScopeProblem, string> = {
  'no-study': 'No active study: open a study before building a bundle',
  'ambiguous-study': 'Several studies are loaded and none is active: open the study to send',
  'mixed-patients':
    'The study declares more than one patient across its instances: it cannot be sent as one patient',
};

export class StudyScopeError extends Error {
  readonly code: StudyScopeProblem;

  constructor(code: StudyScopeProblem) {
    super(SCOPE_MESSAGES[code]);
    this.name = 'StudyScopeError';
    this.code = code;
  }
}

function burnedInStatus(
  instances: RawInstance[]
): StudyContextBundle['privacy']['burnedInAnnotation'] {
  for (const instance of instances) {
    const value = String(instance.tags.BurnedInAnnotation ?? '').toUpperCase();

    if (value === 'YES' || value === 'Y') {
      return 'yes';
    }

    if (value === 'NO' || value === 'N') {
      return 'no';
    }
  }

  return 'not-declared';
}

function sopInstanceFromImageId(imageId: string): string | undefined {
  const match = /\/instances\/([^/]+)/.exec(imageId);

  if (match) {
    return match[1];
  }

  // wadouri:...?SOPInstanceUID=1.2.3
  const query = /[?&]SOPInstanceUID=([^&]+)/.exec(imageId);
  return query ? decodeURIComponent(query[1]) : undefined;
}

function asNumber(value: unknown): number | undefined {
  const numeric = Number(value);
  return Number.isFinite(numeric) && value !== '' ? numeric : undefined;
}

function encodeJson(value: unknown): Uint8Array {
  return encodeText(JSON.stringify(value, null, 2));
}

function encodeText(value: string): Uint8Array {
  return new TextEncoder().encode(value);
}

/**
 * sha256 of every file, computed with `crypto.subtle` so the browser and the CLI
 * agree on the manifest format.
 */
async function hashManifest(files: Array<{ name: string; data: Uint8Array }>): Promise<string> {
  const lines: string[] = [];

  for (const file of files) {
    const digest = await crypto.subtle.digest('SHA-256', file.data);
    const hex = Array.from(new Uint8Array(digest))
      .map(byte => byte.toString(16).padStart(2, '0'))
      .join('');

    lines.push(`${hex}  ${file.name}`);
  }

  return `${lines.join('\n')}\n`;
}
