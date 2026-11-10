/**
 * Minimal deterministic PNG writer for 8-bit grayscale.
 *
 * Why not `canvas.toDataURL()` or `sharp`:
 * - `toDataURL` is not available in Node and depends on the browser's encoder;
 * - `sharp` is a native dependency and its output can change between builds.
 *
 * The zlib stream is written with *stored* (uncompressed) deflate blocks. That
 * costs about 2.4 MB for a 1568x1024 image instead of ~1 MB, but it is
 * byte-identical on every platform and every zlib version, which is the whole
 * point of golden images. A compressed variant can be added later behind a
 * pinned implementation; the decoder side (models) does not care.
 */

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const CRC_TABLE = buildCrcTable();

export function encodePngGray8(width: number, height: number, gray8: Uint8Array): Uint8Array {
  if (gray8.length !== width * height) {
    throw new Error(`encodePngGray8: expected ${width * height} pixels, got ${gray8.length}`);
  }

  const scanlines = new Uint8Array(height * (width + 1));

  for (let y = 0; y < height; y++) {
    const rowStart = y * (width + 1);
    scanlines[rowStart] = 0; // filter type: none
    scanlines.set(gray8.subarray(y * width, (y + 1) * width), rowStart + 1);
  }

  const idat = zlibStored(scanlines);

  const ihdr = new Uint8Array(13);
  writeUint32(ihdr, 0, width);
  writeUint32(ihdr, 4, height);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 0; // colour type: grayscale
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  return concat([
    Uint8Array.from(PNG_SIGNATURE),
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', new Uint8Array(0)),
  ]);
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const typeBytes = asciiBytes(type);
  const out = new Uint8Array(12 + data.length);

  writeUint32(out, 0, data.length);
  out.set(typeBytes, 4);
  out.set(data, 8);

  const crcInput = new Uint8Array(4 + data.length);
  crcInput.set(typeBytes, 0);
  crcInput.set(data, 4);
  writeUint32(out, 8 + data.length, crc32(crcInput));

  return out;
}

/** zlib stream (RFC 1950) with stored deflate blocks (RFC 1951 §3.2.4). */
function zlibStored(data: Uint8Array): Uint8Array {
  const blocks: Uint8Array[] = [];
  const header = new Uint8Array([0x78, 0x01]); // CMF/FLG: deflate, 32K window, no dict
  blocks.push(header);

  const maxBlock = 65535;
  let offset = 0;

  if (data.length === 0) {
    const empty = new Uint8Array(5);
    empty[0] = 0x01; // BFINAL = 1, BTYPE = 00
    blocks.push(empty);
  }

  while (offset < data.length) {
    const length = Math.min(maxBlock, data.length - offset);
    const isFinal = offset + length >= data.length;
    const block = new Uint8Array(5 + length);

    block[0] = isFinal ? 0x01 : 0x00;
    block[1] = length & 0xff;
    block[2] = (length >>> 8) & 0xff;
    block[3] = ~length & 0xff;
    block[4] = (~length >>> 8) & 0xff;
    block.set(data.subarray(offset, offset + length), 5);

    blocks.push(block);
    offset += length;
  }

  const adler = adler32(data);
  const tail = new Uint8Array(4);
  writeUint32(tail, 0, adler);
  blocks.push(tail);

  return concat(blocks);
}

function adler32(data: Uint8Array): number {
  let a = 1;
  let b = 0;
  const MOD = 65521;

  for (let i = 0; i < data.length; i++) {
    a = (a + data[i]) % MOD;
    b = (b + a) % MOD;
  }

  return ((b << 16) | a) >>> 0;
}

function buildCrcTable(): Uint32Array {
  const table = new Uint32Array(256);

  for (let n = 0; n < 256; n++) {
    let c = n;

    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }

    table[n] = c >>> 0;
  }

  return table;
}

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;

  for (let i = 0; i < data.length; i++) {
    crc = CRC_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  }

  return (crc ^ 0xffffffff) >>> 0;
}

function writeUint32(target: Uint8Array, offset: number, value: number): void {
  target[offset] = (value >>> 24) & 0xff;
  target[offset + 1] = (value >>> 16) & 0xff;
  target[offset + 2] = (value >>> 8) & 0xff;
  target[offset + 3] = value & 0xff;
}

function asciiBytes(value: string): Uint8Array {
  const out = new Uint8Array(value.length);

  for (let i = 0; i < value.length; i++) {
    out[i] = value.charCodeAt(i) & 0xff;
  }

  return out;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;

  parts.forEach(part => {
    out.set(part, offset);
    offset += part.length;
  });

  return out;
}
