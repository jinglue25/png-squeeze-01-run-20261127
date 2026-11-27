import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { decodeRgbaPng, encodeSmallestPng } from './png.ts';

const inputDirectory = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const outputDirectory = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const ids = readdirSync(inputDirectory, { withFileTypes: true })
  .filter(entry => entry.isDirectory()).map(entry => entry.name).sort();

for (const id of ids) {
  let image: ReturnType<typeof decodeRgbaPng>;
  try {
    image = decodeRgbaPng(readFileSync(join(inputDirectory, id, 'image.png')));
  } catch (cause) {
    const detail = cause instanceof Error ? cause.message : String(cause);
    throw new Error(`${id}/image.png is missing or undecodable: ${detail}`, { cause });
  }
  const encoded = encodeSmallestPng(image);
  const destination = join(outputDirectory, id);
  mkdirSync(destination, { recursive: true });
  writeFileSync(join(destination, 'image.png'), encoded);
}
