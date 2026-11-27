import { deflateSync, inflateSync } from 'node:zlib';

export interface RgbaImage {
  width: number;
  height: number;
  rgba: Uint8Array;
}

const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const crcTable = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let value = i;
  for (let bit = 0; bit < 8; bit++) {
    value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0);
  }
  crcTable[i] = value;
}

export function crc32(bytes: Uint8Array): number {
  let value = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    value = (value >>> 8) ^ crcTable[(value ^ bytes[i]) & 255];
  }
  return (value ^ 0xffffffff) >>> 0;
}

export function makeChunk(type: string, data: Uint8Array): Buffer {
  const chunk = Buffer.alloc(data.length + 12);
  chunk.writeUInt32BE(data.length, 0);
  chunk.write(type, 4, 4, 'ascii');
  chunk.set(data, 8);
  chunk.writeUInt32BE(crc32(chunk.subarray(4, chunk.length - 4)), chunk.length - 4);
  return chunk;
}

/** Decode the contest's 8-bit, non-interlaced RGBA inputs, including every row filter. */
export function decodeRgbaPng(bytes: Uint8Array): RgbaImage {
  const input = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (input.length < 8 || !input.subarray(0, 8).equals(signature)) {
    throw new Error('invalid PNG signature');
  }
  let width = 0, height = 0, ended = false;
  const streams: Buffer[] = [];
  for (let pos = 8; pos < input.length;) {
    if (ended || pos + 12 > input.length) throw new Error('truncated or trailing PNG data');
    const size = input.readUInt32BE(pos);
    const end = pos + size + 12;
    if (end > input.length) throw new Error('truncated PNG chunk');
    const type = input.toString('ascii', pos + 4, pos + 8);
    const data = input.subarray(pos + 8, end - 4);
    if (crc32(input.subarray(pos + 4, end - 4)) !== input.readUInt32BE(end - 4)) {
      throw new Error(`bad ${type} CRC`);
    }
    if (pos === 8 && type !== 'IHDR') throw new Error('IHDR must come first');
    if (type === 'IHDR') {
      if (width || size !== 13) throw new Error('invalid IHDR');
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      if (!width || !height || data[8] !== 8 || data[9] !== 6 ||
          data[10] !== 0 || data[11] !== 0 || data[12] !== 0) {
        throw new Error('expected 8-bit non-interlaced RGBA PNG');
      }
    } else if (type === 'IDAT') {
      streams.push(data);
    } else if (type === 'IEND') {
      if (size !== 0) throw new Error('invalid IEND');
      ended = true;
    } else if (!(input[pos + 4] & 32)) {
      throw new Error(`unsupported critical chunk ${type}`);
    }
    pos = end;
  }
  if (!ended || !streams.length) throw new Error('missing IDAT or IEND');
  const stride = width * 4;
  const expected = (stride + 1) * height;
  if (!Number.isSafeInteger(expected) || expected > 0x40000000) throw new Error('image too large');
  const raw = inflateSync(Buffer.concat(streams), { maxOutputLength: expected });
  if (raw.length !== expected) throw new Error('incorrect decompressed row length');
  const rgba = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const row = y * stride, source = y * (stride + 1) + 1;
    const filter = raw[source - 1];
    if (filter > 4) throw new Error(`invalid filter on row ${y}`);
    for (let x = 0; x < stride; x++) {
      const left = x >= 4 ? rgba[row + x - 4] : 0;
      const up = y ? rgba[row + x - stride] : 0;
      const corner = y && x >= 4 ? rgba[row + x - stride - 4] : 0;
      let predictor = 0;
      if (filter === 1) predictor = left;
      else if (filter === 2) predictor = up;
      else if (filter === 3) predictor = (left + up) >>> 1;
      else if (filter === 4) {
        const dl = Math.abs(up - corner), du = Math.abs(left - corner);
        const dc = Math.abs(left + up - 2 * corner);
        predictor = dl <= du && dl <= dc ? left : du <= dc ? up : corner;
      }
      rgba[row + x] = raw[source + x] + predictor;
    }
  }
  return { width, height, rgba };
}

/** One search pass computes all five signed-byte costs; lower filter wins ties. */
export function filterRows(samples: Uint8Array, width: number, height: number,
                           channels: number, fixedPaeth = false): Uint8Array {
  const stride = width * channels;
  const result = new Uint8Array((stride + 1) * height);
  const trial = Array.from({ length: 5 }, () => new Uint8Array(stride));
  const costs = new Float64Array(5);
  for (let y = 0; y < height; y++) {
    const start = y * stride;
    costs.fill(0);
    for (let x = 0; x < stride; x++) {
      const value = samples[start + x];
      const left = x >= channels ? samples[start + x - channels] : 0;
      const up = y ? samples[start + x - stride] : 0;
      const corner = y && x >= channels ? samples[start + x - stride - channels] : 0;
      const dl = Math.abs(up - corner), du = Math.abs(left - corner);
      const dc = Math.abs(left + up - 2 * corner);
      const paeth = dl <= du && dl <= dc ? left : du <= dc ? up : corner;
      const p = (value - paeth) & 255;
      trial[4][x] = p;
      if (fixedPaeth) continue;
      const sub = (value - left) & 255;
      const above = (value - up) & 255;
      const average = (value - ((left + up) >>> 1)) & 255;
      trial[0][x] = value;
      trial[1][x] = sub;
      trial[2][x] = above;
      trial[3][x] = average;
      costs[0] += value < 128 ? value : 256 - value;
      costs[1] += sub < 128 ? sub : 256 - sub;
      costs[2] += above < 128 ? above : 256 - above;
      costs[3] += average < 128 ? average : 256 - average;
      costs[4] += p < 128 ? p : 256 - p;
    }
    let selected = fixedPaeth ? 4 : 0;
    if (!fixedPaeth) {
      for (let f = 1; f < 5; f++) if (costs[f] < costs[selected]) selected = f;
    }
    const dest = y * (stride + 1);
    result[dest] = selected;
    result.set(trial[selected], dest + 1);
  }
  return result;
}

function encodeCandidate(image: RgbaImage, samples: Uint8Array, type: number,
                         channels: number, palette?: Uint8Array, alpha?: Uint8Array,
                         fixedPaeth = false): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(image.width, 0);
  header.writeUInt32BE(image.height, 4);
  header[8] = 8;
  header[9] = type;
  const chunks = [signature, makeChunk('IHDR', header)];
  if (palette) chunks.push(makeChunk('PLTE', palette));
  if (alpha) chunks.push(makeChunk('tRNS', alpha));
  const rows = filterRows(samples, image.width, image.height, channels, fixedPaeth);
  chunks.push(makeChunk('IDAT', deflateSync(rows, { level: 9, memLevel: 9 })));
  chunks.push(makeChunk('IEND', new Uint8Array(0)));
  return Buffer.concat(chunks);
}

/** Compare lossless representations in palette, grey, RGB(A), fixed RGBA order. */
export function encodeSmallestPng(image: RgbaImage): Buffer {
  const { width, height, rgba } = image;
  const count = width * height;
  if (rgba.length !== count * 4) throw new Error('RGBA sample count does not match dimensions');
  let opaque = true, grey = true, palettePossible = true;
  const colours = new Map<number, number>();
  const indices = new Uint8Array(count);
  for (let i = 0, s = 0; i < count; i++, s += 4) {
    const r = rgba[s], g = rgba[s + 1], b = rgba[s + 2], a = rgba[s + 3];
    if (a !== 255) opaque = false;
    if (r !== g || r !== b) grey = false;
    if (palettePossible) {
      const key = ((r << 24) | (g << 16) | (b << 8) | a) >>> 0;
      let index = colours.get(key);
      if (index === undefined) {
        if (colours.size === 256) { palettePossible = false; continue; }
        index = colours.size;
        colours.set(key, index);
      }
      indices[i] = index;
    }
  }
  let best: Buffer | undefined;
  const keep = (candidate: Buffer) => {
    if (best === undefined || candidate.length < best.length) best = candidate;
  };
  if (palettePossible) {
    const palette = new Uint8Array(colours.size * 3);
    const alpha = new Uint8Array(colours.size);
    let lastTransparent = -1;
    for (const [key, index] of colours) {
      palette[index * 3] = key >>> 24;
      palette[index * 3 + 1] = (key >>> 16) & 255;
      palette[index * 3 + 2] = (key >>> 8) & 255;
      alpha[index] = key & 255;
      if (alpha[index] !== 255) lastTransparent = index;
    }
    keep(encodeCandidate(image, indices, 3, 1, palette,
      lastTransparent < 0 ? undefined : alpha.subarray(0, lastTransparent + 1)));
  }
  if (grey) {
    const channels = opaque ? 1 : 2;
    const samples = new Uint8Array(count * channels);
    for (let i = 0; i < count; i++) {
      samples[i * channels] = rgba[i * 4];
      if (!opaque) samples[i * channels + 1] = rgba[i * 4 + 3];
    }
    keep(encodeCandidate(image, samples, opaque ? 0 : 4, channels));
  }
  if (opaque) {
    const rgb = new Uint8Array(count * 3);
    for (let i = 0; i < count; i++) {
      rgb[i * 3] = rgba[i * 4];
      rgb[i * 3 + 1] = rgba[i * 4 + 1];
      rgb[i * 3 + 2] = rgba[i * 4 + 2];
    }
    keep(encodeCandidate(image, rgb, 2, 3));
  } else keep(encodeCandidate(image, rgba, 6, 4));
  keep(encodeCandidate(image, rgba, 6, 4, undefined, undefined, true));
  return best!;
}
