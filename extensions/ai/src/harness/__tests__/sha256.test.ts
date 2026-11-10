import { createHash, createHmac, randomBytes } from 'node:crypto';

import { hmacSha256, sha256Hex, utf8Bytes, bytesToHex } from '../crypto/sha256';

/**
 * The harness pins its own SHA-256 so that `bundleId` is identical in the
 * browser, in Node and in jest. These tests keep the implementation honest
 * against the platform one.
 */
describe('sha256', () => {
  it('matches the known vectors', () => {
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(sha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
    );
    expect(sha256Hex('The quick brown fox jumps over the lazy dog')).toBe(
      'd7a8fbb307d7809469ca9abcb0082e4f8d5651e46d3cdb762d02d0bf37c9e592'
    );
  });

  it('matches node:crypto on random ascii and cyrillic input', () => {
    for (let index = 0; index < 20; index++) {
      const input = randomBytes(64).toString('hex') + 'Грудная клетка';
      const expected = createHash('sha256').update(input, 'utf8').digest('hex');

      expect(sha256Hex(input)).toBe(expected);
    }
  });

  it('matches node:crypto across block boundaries', () => {
    // 55/56/64/65 bytes exercise the padding edge cases.
    [55, 56, 63, 64, 65, 127, 128].forEach(length => {
      const input = 'x'.repeat(length);
      const expected = createHash('sha256').update(input, 'utf8').digest('hex');

      expect(sha256Hex(input)).toBe(expected);
    });
  });

  it('hmac matches node:crypto', () => {
    const message = 'study 1.2.3.4';

    ['', 'salt', 'ОченьДлиннаяСоль'.repeat(10)].forEach(key => {
      const expected = createHmac('sha256', Buffer.from(key, 'utf8')).update(message).digest('hex');
      expect(hmacSha256(key, message)).toBe(expected);
    });
  });

  it('encodes surrogate pairs as utf-8', () => {
    expect(bytesToHex(utf8Bytes('😀'))).toBe('f09f9880');
    expect(sha256Hex('😀')).toBe(createHash('sha256').update('😀', 'utf8').digest('hex'));
  });
});
