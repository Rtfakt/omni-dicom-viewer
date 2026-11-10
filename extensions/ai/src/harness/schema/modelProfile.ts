/**
 * What the model can do — data, not code.
 *
 * The prompt compiler never mentions a concrete model: it asks the profile for
 * the limits (images per request, longest side, context size) and builds the
 * request accordingly. Adding a model therefore means adding a profile, never
 * touching the compiler or the bundle schema.
 */

export interface ModelProfile {
  id: string;
  label: string;
  supportsImages: boolean;
  maxImagesPerRequest: number;
  maxImageSidePx: number;
  imageFormat: 'png' | 'jpeg';
  maxContextTokens: number;
  supportsJsonMode: boolean;
  notes?: string;
}

const CONSERVATIVE_1568: ModelProfile = {
  id: 'conservative-1568',
  label: 'Conservative: 1568 px, up to 8 images',
  supportsImages: true,
  maxImagesPerRequest: 8,
  maxImageSidePx: 1568,
  imageFormat: 'png',
  maxContextTokens: 32000,
  supportsJsonMode: true,
  notes: 'Default profile. Longest side 1568 px keeps typical VLM token cost sane.',
};

const SMALL_VLM_768: ModelProfile = {
  id: 'small-vlm-768',
  label: 'Small VLM: 768 px, one image per request',
  supportsImages: true,
  maxImagesPerRequest: 1,
  maxImageSidePx: 768,
  imageFormat: 'png',
  maxContextTokens: 8000,
  supportsJsonMode: false,
  notes: 'For models that degrade on large images or accept a single image.',
};

const TEXT_ONLY: ModelProfile = {
  id: 'text-only',
  label: 'Text only (no images)',
  supportsImages: false,
  maxImagesPerRequest: 0,
  maxImageSidePx: 0,
  imageFormat: 'png',
  maxContextTokens: 16000,
  supportsJsonMode: true,
  notes: 'Sanity check: what a model says from tags alone, and whether it invents findings.',
};

export const BUILT_IN_PROFILES: ModelProfile[] = [CONSERVATIVE_1568, SMALL_VLM_768, TEXT_ONLY];

export const DEFAULT_MODEL_PROFILE_ID = CONSERVATIVE_1568.id;

/**
 * Extra profiles loaded from JSON (the CLI reads `harness/profiles/*.json`).
 * They are merged over the built-ins by id, so a JSON file can override a
 * built-in without touching code, and the browser panel keeps working when no
 * file system is available.
 */
let externalProfiles: ModelProfile[] = [];

export function registerModelProfiles(profiles: ModelProfile[]): void {
  const valid = profiles.filter(profile => profile && typeof profile.id === 'string' && profile.id);

  if (!valid.length) {
    return;
  }

  const byId = new Map(BUILT_IN_PROFILES.map(profile => [profile.id, profile]));
  valid.forEach(profile => byId.set(profile.id, normalizeProfile(profile)));
  externalProfiles = Array.from(byId.values());
}

export function listModelProfiles(): ModelProfile[] {
  return (externalProfiles.length ? externalProfiles : BUILT_IN_PROFILES).slice();
}

export function resolveModelProfile(idOrProfile: string | ModelProfile | undefined): ModelProfile {
  if (idOrProfile && typeof idOrProfile === 'object') {
    return normalizeProfile(idOrProfile);
  }

  const id = idOrProfile || DEFAULT_MODEL_PROFILE_ID;
  const found = listModelProfiles().find(profile => profile.id === id);

  if (!found) {
    throw new Error(
      `Unknown model profile "${id}". Known: ${listModelProfiles()
        .map(profile => profile.id)
        .join(', ')}`
    );
  }

  return normalizeProfile(found);
}

/**
 * Fills in the fields a hand-written profile may omit and clamps values into a
 * range the renderer can actually honour, so a typo in a profile cannot produce
 * an image of zero size.
 */
export function normalizeProfile(profile: ModelProfile): ModelProfile {
  const supportsImages = profile.supportsImages !== false;
  // `|| default` would silently turn an explicit 0 into the default; only a
  // missing or non-finite value falls back.
  const side = Number.isFinite(profile.maxImageSidePx) ? profile.maxImageSidePx : 1568;
  const perRequest = Number.isFinite(profile.maxImagesPerRequest) ? profile.maxImagesPerRequest : 1;

  const maxImageSidePx = clamp(Math.round(side), 64, 8192);
  const maxImagesPerRequest = supportsImages ? clamp(Math.round(perRequest), 1, 64) : 0;

  return {
    ...profile,
    supportsImages,
    maxImageSidePx,
    maxImagesPerRequest,
    maxContextTokens: clamp(
      Math.round(Number.isFinite(profile.maxContextTokens) ? profile.maxContextTokens : 16000),
      512,
      2_000_000
    ),
    imageFormat: profile.imageFormat === 'jpeg' ? 'jpeg' : 'png',
  };
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  return Math.min(max, Math.max(min, value));
}
