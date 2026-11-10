import type { StudyContextBundle } from './schema/bundle';
import { hmacSha256, sha256Hex } from './crypto/sha256';

/**
 * Canonical JSON: object keys sorted, `undefined` members dropped, numbers
 * written the way JSON writes them. Two bundles with the same content produce
 * the same string on any machine, which is what makes `bundleId` meaningful.
 */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(canonicalize(value));
}

function canonicalize(value: unknown): unknown {
  if (value === null || typeof value !== 'object') {
    if (typeof value === 'number' && !Number.isFinite(value)) {
      return null;
    }
    return value;
  }

  if (Array.isArray(value)) {
    return value.map(item => (item === undefined ? null : canonicalize(item)));
  }

  const source = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};

  Object.keys(source)
    .sort()
    .forEach(key => {
      const item = source[key];
      if (item === undefined) {
        return;
      }
      out[key] = canonicalize(item);
    });

  return out;
}

/**
 * `bundleId` is the hash of everything except the two members that are either
 * derived from the content (`bundleId` itself) or time-dependent
 * (`generatedAt`), so re-running the harness on the same file yields the same
 * id.
 */
export function computeBundleId(
  bundle: StudyContextBundle | Omit<StudyContextBundle, 'bundleId'>
): string {
  const payload = { ...(bundle as StudyContextBundle) };
  delete (payload as Partial<StudyContextBundle>).bundleId;
  delete (payload as Partial<StudyContextBundle>).generatedAt;

  return sha256Hex(canonicalJson(payload));
}

/**
 * Deterministic replacement for a DICOM UID: HMAC of the original UID with a
 * local salt, written into the `2.25.` (UUID-derived) arc. The same study and
 * the same salt always give the same new UID, so `bundleId` stays stable,
 * while the original identifier cannot be recovered without the salt.
 */
export function remapUid(originalUid: string, salt: string): string {
  const digest = hmacSha256(salt, originalUid).slice(0, 32);
  const decimal = BigInt(`0x${digest}`).toString(10);

  return `2.25.${decimal}`;
}

/** sha256 of the salt — written to the report so a mismatch is explainable. */
export function saltFingerprint(salt: string): string {
  return sha256Hex(`omni-xray-salt:${salt}`).slice(0, 16);
}
