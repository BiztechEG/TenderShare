import { closeSync, fstatSync, openSync, readSync } from 'node:fs';
import { crc32, inflateSync } from 'node:zlib';

/** The image types the admin's own image may be (APR-08), by their content, and the extension each is kept with */
export const IMAGE_EXTENSIONS = { png: '.png', jpeg: '.jpg' } as const;
export type ImageType = keyof typeof IMAGE_EXTENSIONS;

export interface ImageInfo {
  type: ImageType;
  /** As it is shown: a JPEG its camera turned (EXIF orientation 5 to 8) has its width and height swapped */
  width: number;
  height: number;
}

/** The most bytes read from a file to find its size: a JPEG's size comes after its EXIF and colour profile */
const HEAD_BYTES = 1024 * 1024;

/**
 * A PNG or JPEG's type and size, read from its bytes, not its name; null for anything else, or one whose size cannot
 * be found in them.
 */
export function imageInfo(bytes: Uint8Array): ImageInfo | null {
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (b.length >= 24 && b.subarray(0, 8).equals(PNG_SIGNATURE) && b.toString('latin1', 12, 16) === 'IHDR') {
    const width = b.readUInt32BE(16);
    const height = b.readUInt32BE(20);
    return width > 0 && height > 0 ? { type: 'png', width, height } : null;
  }
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return jpegInfo(b);
  return null;
}

/**
 * A file's image type and size from its first bytes (`imageInfo`); the whole file when a JPEG's frame comes after them
 * (RV57-03). Null when it is not one, or cannot be read.
 */
export function imageFileInfo(file: string): ImageInfo | null {
  let fd: number | undefined;
  try {
    fd = openSync(file, 'r');
    const head = Buffer.alloc(HEAD_BYTES);
    const read = readSync(fd, head, 0, HEAD_BYTES, 0);
    const info = imageInfo(head.subarray(0, read));
    const size = fstatSync(fd).size;
    if (info || read < HEAD_BYTES || size > MAX_FILE_BYTES || head[0] !== 0xff || head[1] !== 0xd8) return info;
    const whole = Buffer.alloc(size);
    return imageInfo(whole.subarray(0, readSync(fd, whole, 0, size, 0)));
  } catch {
    return null;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

/**
 * A whole PNG or JPEG's type and size (RV57-01): `imageInfo`, and the file holds the image its header announces, not a
 * header alone or a file cut short. A PNG's chunks each match their CRC, from IHDR through its image data to IEND,
 * and its data inflates to the size its header says; a JPEG's segments each fit, its frame and scan have the length
 * their components need, and the scan is followed by the end marker. Null for anything else.
 */
export function checkImage(bytes: Uint8Array): ImageInfo | null {
  const info = imageInfo(bytes);
  if (!info) return null;
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return (info.type === 'png' ? wholePng(b) : wholeJpeg(b)) ? info : null;
}

/**
 * Whether Instagram takes an image of this shape: from 4:5 (tall) to 1.91:1 (wide) (APR-08). Counted in whole numbers,
 * so 1080×1350 is exactly 4:5 and fits.
 */
export function fitsInstagram({ width, height }: Pick<ImageInfo, 'width' | 'height'>): boolean {
  return 5 * width >= 4 * height && 100 * width <= 191 * height;
}

/** A file past this is not read whole to find its size: the admin's own images are at most 8 MB */
const MAX_FILE_BYTES = 16 * 1024 * 1024;

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
/** Markers with no length after them */
const STANDALONE = new Set([0x01, 0xd0, 0xd1, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7, 0xd8]);
/** The start-of-frame markers, which carry the size: C0 to CF but C4 (tables), C8 (reserved) and CC (arithmetic tables) */
const FRAME = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);

/** Walks a JPEG's segments to its frame, reading the EXIF orientation on the way */
function jpegInfo(b: Buffer): ImageInfo | null {
  let orientation = 1;
  let i = 2;
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) return null;
    const marker = b[i + 1]!;
    if (marker === 0xff) {
      i += 1; // fill byte
      continue;
    }
    if (STANDALONE.has(marker)) {
      i += 2;
      continue;
    }
    // The image data starts, or the file ends, before any frame: no size.
    if (marker === 0xda || marker === 0xd9) return null;
    const length = b.readUInt16BE(i + 2);
    if (length < 2) return null;
    if (FRAME.has(marker)) {
      if (i + 9 > b.length) return null;
      const height = b.readUInt16BE(i + 5);
      const width = b.readUInt16BE(i + 7);
      if (width === 0 || height === 0) return null;
      return orientation >= 5 && orientation <= 8 ? { type: 'jpeg', width: height, height: width } : { type: 'jpeg', width, height };
    }
    if (marker === 0xe1) orientation = exifOrientation(b.subarray(i + 4, Math.min(b.length, i + 2 + length))) ?? orientation;
    i += 2 + length;
  }
  return null;
}

/** The orientation tag (0x0112) of an APP1 "Exif" segment's first IFD; null when it has none */
function exifOrientation(segment: Buffer): number | null {
  if (segment.length < 14 || segment.toString('latin1', 0, 6) !== 'Exif\0\0') return null;
  const tiff = segment.subarray(6);
  const order = tiff.toString('latin1', 0, 2);
  if (order !== 'II' && order !== 'MM') return null;
  const u16 = (at: number) => (order === 'II' ? tiff.readUInt16LE(at) : tiff.readUInt16BE(at));
  const u32 = (at: number) => (order === 'II' ? tiff.readUInt32LE(at) : tiff.readUInt32BE(at));
  const ifd = u32(4);
  if (ifd + 2 > tiff.length) return null;
  const count = u16(ifd);
  for (let n = 0; n < count; n++) {
    const entry = ifd + 2 + n * 12;
    if (entry + 12 > tiff.length) return null;
    if (u16(entry) === 0x0112) return u16(entry + 8);
  }
  return null;
}

/** Channels per pixel of each PNG colour type */
const PNG_CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

/** A PNG's chunks from IHDR to IEND, each matching its CRC, with image data that inflates to what IHDR says */
function wholePng(b: Buffer): boolean {
  const data: Buffer[] = [];
  let ihdr: Buffer | null = null;
  let i = 8;
  while (i + 12 <= b.length) {
    const length = b.readUInt32BE(i);
    const end = i + 12 + length;
    if (end > b.length) return false;
    const type = b.toString('latin1', i + 4, i + 8);
    if (crc32(b.subarray(i + 4, i + 8 + length)) !== b.readUInt32BE(i + 8 + length)) return false;
    if (ihdr === null && (type !== 'IHDR' || length !== 13)) return false;
    if (type === 'IHDR') ihdr = b.subarray(i + 8, i + 8 + length);
    else if (type === 'IDAT') data.push(b.subarray(i + 8, i + 8 + length));
    else if (type === 'IEND') return ihdr !== null && data.length > 0 && inflatesTo(ihdr, Buffer.concat(data));
    i = end;
  }
  return false;
}

/**
 * The image data inflates, to the size its header says (rows of `1 + bytes` each, the first byte a filter); an
 * interlaced image is only bounded, its passes having rows of their own. Inflating stops past the size expected, so a
 * small file cannot unpack to a large one.
 */
function inflatesTo(ihdr: Buffer, data: Buffer): boolean {
  const width = ihdr.readUInt32BE(0);
  const height = ihdr.readUInt32BE(4);
  const depth = ihdr[8]!;
  const channels = PNG_CHANNELS[ihdr[9]!];
  if (channels === undefined || ![1, 2, 4, 8, 16].includes(depth)) return false;
  const rows = height * (1 + Math.ceil((width * channels * depth) / 8));
  const interlaced = ihdr[12] === 1;
  const most = interlaced ? rows * 2 + 7 * height : rows;
  try {
    const raw = inflateSync(data, { maxOutputLength: most + 1 });
    return interlaced ? raw.length > 0 && raw.length <= most : raw.length === rows;
  } catch {
    return false;
  }
}

/** A JPEG's segments each within the file, a frame and a scan of the length their components need, and an end after the scan */
function wholeJpeg(b: Buffer): boolean {
  let frame = false;
  let i = 2;
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) return false;
    const marker = b[i + 1]!;
    if (marker === 0xff) {
      i += 1;
      continue;
    }
    if (STANDALONE.has(marker)) {
      i += 2;
      continue;
    }
    if (marker === 0xd9) return false;
    const length = b.readUInt16BE(i + 2);
    if (length < 2 || i + 2 + length > b.length) return false;
    if (FRAME.has(marker)) {
      if (length < 8 || length !== 8 + 3 * b[i + 9]!) return false;
      frame = true;
    }
    if (marker === 0xda) {
      // The scan's entropy-coded data runs to the end marker; a progressive JPEG has more scans before it.
      if (!frame || length < 6 || length !== 6 + 2 * b[i + 4]!) return false;
      const after = i + 2 + length;
      return b.lastIndexOf(EOI) >= after;
    }
    i += 2 + length;
  }
  return false;
}
const EOI = Buffer.from([0xff, 0xd9]);
