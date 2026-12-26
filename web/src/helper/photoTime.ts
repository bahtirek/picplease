/**
 * When a photo was taken, to refuse gallery picks (docs/web/plan.md, decision 9): the EXIF capture
 * time when the file has one, else File.lastModified. A photo with no time at all is accepted.
 */

/** A photo older than this is treated as picked from the gallery. */
export const MAX_PHOTO_AGE_MS = 60_000;
/** The EXIF block sits near the start of a JPEG; this is plenty and avoids reading 5 MB. */
const HEAD_BYTES = 256 * 1024;

const TAG_EXIF_IFD = 0x8769;
const TAG_DATE_TIME = 0x0132;
const TAG_DATE_TIME_ORIGINAL = 0x9003;
const TAG_OFFSET_TIME_ORIGINAL = 0x9011;
const TYPE_ASCII = 2;
const TYPE_LONG = 4;

export interface PhotoFile {
  readonly lastModified?: number;
  slice(start: number, end: number): Blob;
}

/** Milliseconds since 1970, or null when the photo carries no time. */
export async function captureTime(file: PhotoFile): Promise<number | null> {
  let exif: number | null;
  try {
    exif = readExifTime(new DataView(await file.slice(0, HEAD_BYTES).arrayBuffer()));
  } catch {
    exif = null;
  }
  if (exif !== null) return exif;
  const modified = file.lastModified;
  return typeof modified === 'number' && Number.isFinite(modified) && modified > 0
    ? modified
    : null;
}

/** True when the photo was just taken (or carries no time). A time in the future counts as now. */
export function isFresh(time: number | null, now: number): boolean {
  return time === null || now - time <= MAX_PHOTO_AGE_MS;
}

/**
 * DateTimeOriginal (with OffsetTimeOriginal when present) from a JPEG's EXIF, falling back to
 * DateTime. Without an offset the time is the phone's local time, which is what it is compared with.
 */
export function readExifTime(view: DataView): number | null {
  const tiff = findTiff(view);
  if (tiff === null) return null;
  const little = view.getUint16(tiff) === 0x4949;
  if (!little && view.getUint16(tiff) !== 0x4d4d) return null;
  const u16 = (at: number) => view.getUint16(at, little);
  const u32 = (at: number) => view.getUint32(at, little);
  if (u16(tiff + 2) !== 42) return null;

  const readIfd = (offset: number): Map<number, string | number> => {
    const tags = new Map<number, string | number>();
    const start = tiff + offset;
    const count = u16(start);
    for (let i = 0; i < count; i += 1) {
      const entry = start + 2 + i * 12;
      const tag = u16(entry);
      const type = u16(entry + 2);
      const length = u32(entry + 4);
      if (type === TYPE_LONG && length === 1) tags.set(tag, u32(entry + 8));
      if (type === TYPE_ASCII) {
        const at = length <= 4 ? entry + 8 : tiff + u32(entry + 8);
        tags.set(tag, ascii(view, at, length));
      }
    }
    return tags;
  };

  const ifd0 = readIfd(u32(tiff + 4));
  const exifOffset = ifd0.get(TAG_EXIF_IFD);
  const exif =
    typeof exifOffset === 'number' ? readIfd(exifOffset) : new Map<number, string | number>();
  const original = exif.get(TAG_DATE_TIME_ORIGINAL);
  const offset = exif.get(TAG_OFFSET_TIME_ORIGINAL);
  if (typeof original === 'string') {
    const time = parseExifDate(original, typeof offset === 'string' ? offset : null);
    if (time !== null) return time;
  }
  const plain = ifd0.get(TAG_DATE_TIME);
  return typeof plain === 'string' ? parseExifDate(plain, null) : null;
}

/** "YYYY:MM:DD HH:MM:SS", with an optional "+HH:MM" offset. */
export function parseExifDate(value: string, offset: string | null): number | null {
  const m = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/.exec(value);
  if (!m) return null;
  const [y, mo, d, h, mi, s] = m.slice(1).map(Number) as [
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  if (y === 0) return null;
  const o = offset === null ? null : /^([+-])(\d{2}):(\d{2})$/.exec(offset);
  if (o) {
    const sign = o[1] === '-' ? -1 : 1;
    const minutes = sign * (Number(o[2]) * 60 + Number(o[3]));
    return Date.UTC(y, mo - 1, d, h, mi, s) - minutes * 60_000;
  }
  return new Date(y, mo - 1, d, h, mi, s).getTime();
}

/** Start of the TIFF header inside the APP1 "Exif" segment, or null. */
function findTiff(view: DataView): number | null {
  if (view.byteLength < 4 || view.getUint16(0) !== 0xffd8) return null;
  let at = 2;
  while (at + 4 <= view.byteLength) {
    if (view.getUint8(at) !== 0xff) return null;
    const marker = view.getUint8(at + 1);
    if (marker === 0xda || marker === 0xd9) return null; // image data starts: no EXIF
    const size = view.getUint16(at + 2);
    if (marker === 0xe1 && at + 10 <= view.byteLength && ascii(view, at + 4, 4) === 'Exif') {
      return at + 10;
    }
    at += 2 + size;
  }
  return null;
}

function ascii(view: DataView, at: number, length: number): string {
  let out = '';
  for (let i = 0; i < length && at + i < view.byteLength; i += 1) {
    const code = view.getUint8(at + i);
    if (code === 0) break;
    out += String.fromCharCode(code);
  }
  return out;
}
