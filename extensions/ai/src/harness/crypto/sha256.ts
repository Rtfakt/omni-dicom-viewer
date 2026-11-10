/**
 * SHA-256 and HMAC-SHA-256 in plain TypeScript.
 *
 * Why not `node:crypto` or `crypto.subtle`:
 * - the same code has to run in the browser panel, in the CLI on Node and in
 *   jest, without async plumbing and without environment checks;
 * - `bundleId` must be byte-identical across all three, and a pinned pure
 *   implementation guarantees that regardless of the host's OpenSSL version.
 *
 * The cost is a few kilobytes of code; the gain is reproducibility.
 */

const K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

function rotr(value: number, shift: number): number {
  return (value >>> shift) | (value << (32 - shift));
}

/** UTF-8 bytes of a string, without relying on TextEncoder for determinism. */
export function utf8Bytes(value: string): Uint8Array {
  const out: number[] = [];

  for (let i = 0; i < value.length; i++) {
    let code = value.charCodeAt(i);

    // Combine surrogate pairs.
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < value.length) {
      const low = value.charCodeAt(i + 1);
      if (low >= 0xdc00 && low <= 0xdfff) {
        code = 0x10000 + ((code - 0xd800) << 10) + (low - 0xdc00);
        i++;
      }
    }

    if (code < 0x80) {
      out.push(code);
    } else if (code < 0x800) {
      out.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code < 0x10000) {
      out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    } else {
      out.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f)
      );
    }
  }

  return Uint8Array.from(out);
}

function sha256Bytes(input: Uint8Array): Uint8Array {
  const bitLength = input.length * 8;

  // Message + 0x80 + zeros + 64-bit big-endian length, padded to 64 bytes.
  const withPadding = new Uint8Array(Math.ceil((input.length + 9) / 64) * 64);
  withPadding.set(input);
  withPadding[input.length] = 0x80;

  // Length is written as two 32-bit words: high then low.
  const lengthOffset = withPadding.length - 8;
  const highBits = Math.floor(bitLength / 0x100000000);
  const lowBits = bitLength >>> 0;
  writeUint32(withPadding, lengthOffset, highBits);
  writeUint32(withPadding, lengthOffset + 4, lowBits);

  const h = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ];

  const w = new Uint32Array(64);

  for (let offset = 0; offset < withPadding.length; offset += 64) {
    for (let t = 0; t < 16; t++) {
      w[t] = readUint32(withPadding, offset + t * 4);
    }

    for (let t = 16; t < 64; t++) {
      const s0 = rotr(w[t - 15], 7) ^ rotr(w[t - 15], 18) ^ (w[t - 15] >>> 3);
      const s1 = rotr(w[t - 2], 17) ^ rotr(w[t - 2], 19) ^ (w[t - 2] >>> 10);
      w[t] = (w[t - 16] + s0 + w[t - 7] + s1) >>> 0;
    }

    let [a, b, c, d, e, f, g, hh] = h;

    for (let t = 0; t < 64; t++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (hh + S1 + ch + K[t] + w[t]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      hh = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h[0] = (h[0] + a) >>> 0;
    h[1] = (h[1] + b) >>> 0;
    h[2] = (h[2] + c) >>> 0;
    h[3] = (h[3] + d) >>> 0;
    h[4] = (h[4] + e) >>> 0;
    h[5] = (h[5] + f) >>> 0;
    h[6] = (h[6] + g) >>> 0;
    h[7] = (h[7] + hh) >>> 0;
  }

  const out = new Uint8Array(32);
  h.forEach((word, index) => writeUint32(out, index * 4, word));
  return out;
}

function readUint32(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) |
      (bytes[offset + 1] << 16) |
      (bytes[offset + 2] << 8) |
      bytes[offset + 3]) >>>
    0
  );
}

function writeUint32(bytes: Uint8Array, offset: number, value: number): void {
  bytes[offset] = (value >>> 24) & 0xff;
  bytes[offset + 1] = (value >>> 16) & 0xff;
  bytes[offset + 2] = (value >>> 8) & 0xff;
  bytes[offset + 3] = value & 0xff;
}

export function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.length % 2 === 0 ? hex : `0${hex}`;
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function sha256Hex(input: string | Uint8Array): string {
  const bytes = typeof input === 'string' ? utf8Bytes(input) : input;
  return bytesToHex(sha256Bytes(bytes));
}

const HMAC_BLOCK = 64;

export function hmacSha256(key: string | Uint8Array, message: string): string {
  const keyBytes = typeof key === 'string' ? utf8Bytes(key) : key;
  const normalizedKey = new Uint8Array(HMAC_BLOCK);

  if (keyBytes.length > HMAC_BLOCK) {
    normalizedKey.set(sha256Bytes(keyBytes).subarray(0, HMAC_BLOCK));
  } else {
    normalizedKey.set(keyBytes);
  }

  const inner = new Uint8Array(HMAC_BLOCK);
  const outer = new Uint8Array(HMAC_BLOCK);

  for (let i = 0; i < HMAC_BLOCK; i++) {
    inner[i] = normalizedKey[i] ^ 0x36;
    outer[i] = normalizedKey[i] ^ 0x5c;
  }

  const messageBytes = utf8Bytes(message);
  const innerInput = new Uint8Array(HMAC_BLOCK + messageBytes.length);
  innerInput.set(inner);
  innerInput.set(messageBytes, HMAC_BLOCK);

  const innerHash = sha256Bytes(innerInput);
  const outerInput = new Uint8Array(HMAC_BLOCK + innerHash.length);
  outerInput.set(outer);
  outerInput.set(innerHash, HMAC_BLOCK);

  return bytesToHex(sha256Bytes(outerInput));
}
