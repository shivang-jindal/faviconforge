export class PngError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PngError";
  }
}

export interface PngSize {
  width: number;
  height: number;
}

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export function isPng(bytes: Uint8Array): boolean {
  return bytes.length >= SIGNATURE.length && SIGNATURE.every((byte, index) => bytes[index] === byte);
}

function readUint32(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0
  );
}

/** Read width and height from a PNG's IHDR chunk. */
export function readPngSize(bytes: Uint8Array): PngSize {
  if (!isPng(bytes)) throw new PngError("not a PNG file (the PNG signature is missing)");
  if (bytes.length < 33) throw new PngError("PNG is truncated: the IHDR chunk is incomplete");
  const chunkLength = readUint32(bytes, 8);
  if (chunkLength !== 13) throw new PngError(`PNG's first chunk has length ${chunkLength}, expected 13 (IHDR)`);
  const type = String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]);
  if (type !== "IHDR") throw new PngError(`PNG's first chunk is ${type}, expected IHDR`);
  const width = readUint32(bytes, 16);
  const height = readUint32(bytes, 20);
  if (width === 0 || height === 0) throw new PngError("PNG has zero width or height");
  return { width, height };
}
