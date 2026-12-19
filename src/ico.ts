import { isPng, readPngSize } from "./png.ts";

export class IcoError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "IcoError";
  }
}

export const ICO_MAX_SIZE = 256;

export interface IcoImage {
  width: number;
  height: number;
  /** PNG file bytes embedded as this image's payload. */
  png: Uint8Array;
}

/**
 * An ICO entry stores its size in one byte: 0 means 256, so larger images
 * cannot be represented. Entries must be square.
 */
export function canEmbedInIco(width: number, height: number): boolean {
  return width === height && width >= 1 && width <= ICO_MAX_SIZE;
}

/**
 * Build an ICO container whose entries hold PNG payloads (supported by every
 * browser that matters, and by Windows Vista and later).
 */
export function buildIco(images: readonly IcoImage[]): Uint8Array {
  if (images.length === 0) throw new IcoError("an ICO needs at least one image");

  const directorySize = 6 + images.length * 16;
  const total = directorySize + images.reduce((sum, image) => sum + image.png.length, 0);
  const bytes = new Uint8Array(total);
  const view = new DataView(bytes.buffer);

  view.setUint16(0, 0, true); // reserved
  view.setUint16(2, 1, true); // type: icon
  view.setUint16(4, images.length, true);

  let offset = directorySize;
  images.forEach((image, index) => {
    if (!canEmbedInIco(image.width, image.height)) {
      throw new IcoError(`ICO cannot embed ${image.width}x${image.height}: entries must be square and at most ${ICO_MAX_SIZE}x${ICO_MAX_SIZE}`);
    }
    if (!isPng(image.png)) throw new IcoError("ICO image data must be a PNG");
    const embedded = readPngSize(image.png);
    if (embedded.width !== image.width || embedded.height !== image.height) {
      throw new IcoError(`ICO entry says ${image.width}x${image.height} but its PNG is ${embedded.width}x${embedded.height}`);
    }

    const entry = 6 + index * 16;
    bytes[entry] = image.width === ICO_MAX_SIZE ? 0 : image.width;
    bytes[entry + 1] = image.height === ICO_MAX_SIZE ? 0 : image.height;
    bytes[entry + 2] = 0; // colour palette
    bytes[entry + 3] = 0; // reserved
    view.setUint16(entry + 4, 1, true); // colour planes
    view.setUint16(entry + 6, 32, true); // bits per pixel
    view.setUint32(entry + 8, image.png.length, true);
    view.setUint32(entry + 12, offset, true);

    bytes.set(image.png, offset);
    offset += image.png.length;
  });

  return bytes;
}

/** Parse and validate an ICO file. Only PNG-compressed entries are supported. */
export function parseIco(bytes: Uint8Array): IcoImage[] {
  if (bytes.length < 6) throw new IcoError("ICO is shorter than its 6-byte header");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint16(0, true) !== 0) throw new IcoError("ICO reserved field is not 0");
  if (view.getUint16(2, true) !== 1) throw new IcoError("ICO type is not 1 (icon)");
  const count = view.getUint16(4, true);
  if (count === 0) throw new IcoError("ICO contains no images");
  if (bytes.length < 6 + count * 16) throw new IcoError("ICO directory is truncated");

  const images: IcoImage[] = [];
  for (let index = 0; index < count; index += 1) {
    const entry = 6 + index * 16;
    const width = bytes[entry] === 0 ? ICO_MAX_SIZE : bytes[entry];
    const height = bytes[entry + 1] === 0 ? ICO_MAX_SIZE : bytes[entry + 1];
    const length = view.getUint32(entry + 8, true);
    const offset = view.getUint32(entry + 12, true);
    if (offset + length > bytes.length) {
      throw new IcoError(`ICO image ${index} points past the end of the file`);
    }
    const png = bytes.slice(offset, offset + length);
    if (!isPng(png)) throw new IcoError(`ICO image ${index} is not a PNG`);
    const embedded = readPngSize(png);
    if (embedded.width !== width || embedded.height !== height) {
      throw new IcoError(`ICO image ${index} says ${width}x${height} but its PNG is ${embedded.width}x${embedded.height}`);
    }
    images.push({ width, height, png });
  }
  return images;
}
