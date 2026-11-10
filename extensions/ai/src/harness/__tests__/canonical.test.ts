import { canonicalJson, computeBundleId, remapUid, saltFingerprint } from '../canonical';

describe('canonicalJson', () => {
  it('sorts keys so equal objects produce equal strings', () => {
    const first = canonicalJson({ b: 1, a: { d: 2, c: [3, { f: 4, e: 5 }] } });
    const second = canonicalJson({ a: { c: [3, { e: 5, f: 4 }], d: 2 }, b: 1 });

    expect(first).toBe(second);
  });

  it('drops undefined members instead of writing null', () => {
    expect(canonicalJson({ a: 1, b: undefined })).toBe('{"a":1}');
  });

  it('normalizes non-finite numbers to null', () => {
    expect(canonicalJson({ a: Number.NaN, b: Number.POSITIVE_INFINITY })).toBe(
      '{"a":null,"b":null}'
    );
  });
});

describe('computeBundleId', () => {
  const base = {
    schemaVersion: '1.0.0',
    bundleId: '',
    generatedAt: '2026-01-01T00:00:00.000Z',
    generator: { name: 'omni-xray-harness', version: '0.1.0' },
  };

  it('ignores generatedAt and bundleId', () => {
    const first = computeBundleId({ ...base, generatedAt: '2026-01-01T00:00:00.000Z' } as never);
    const second = computeBundleId({
      ...base,
      bundleId: 'whatever',
      generatedAt: '2030-05-05T12:00:00.000Z',
    } as never);

    expect(first).toBe(second);
  });

  it('changes when content changes', () => {
    const first = computeBundleId({ ...base, generatedAt: '2026-01-01T00:00:00.000Z' } as never);
    const second = computeBundleId({
      ...base,
      generatedAt: '2026-01-01T00:00:00.000Z',
      extra: { series: 2 },
    } as never);

    expect(first).not.toBe(second);
  });
});

describe('remapUid', () => {
  it('is deterministic for the same salt and uid', () => {
    expect(remapUid('1.2.840.113619.2.55', 'salt-a')).toBe(
      remapUid('1.2.840.113619.2.55', 'salt-a')
    );
  });

  it('differs for a different salt and a different uid', () => {
    expect(remapUid('1.2.3', 'salt-a')).not.toBe(remapUid('1.2.3', 'salt-b'));
    expect(remapUid('1.2.3', 'salt-a')).not.toBe(remapUid('1.2.4', 'salt-a'));
  });

  it('produces a valid 2.25 UID', () => {
    const uid = remapUid('1.2.840.113619.2.55.3.604688', 'salt');

    expect(uid.startsWith('2.25.')).toBe(true);
    expect(uid.length).toBeLessThanOrEqual(64);
    expect(uid).toMatch(/^2\.25\.\d+$/);
  });

  it('does not contain the original uid', () => {
    const original = '1.2.840.113619.2.55.3.604688.123';
    expect(remapUid(original, 'salt').includes('113619')).toBe(false);
  });
});

describe('saltFingerprint', () => {
  it('is stable and short, and does not reveal the salt', () => {
    const fingerprint = saltFingerprint('super-secret');

    expect(fingerprint).toBe(saltFingerprint('super-secret'));
    expect(fingerprint).toHaveLength(16);
    expect(fingerprint).not.toContain('secret');
  });
});
