import { describe, expect, it } from 'vitest';
import { MAX_PHOTO_AGE_MS, captureTime, isFresh, parseExifDate, readExifTime } from './photoTime';

/** A JPEG head with an APP1 Exif segment: IFD0 points to an Exif IFD with the given ASCII tags. */
function jpegWithExif(tags: Record<number, string>, little = true): Uint8Array<ArrayBuffer> {
  const entries = Object.entries(tags).map(([tag, value]) => ({ tag: Number(tag), value }));
  // TIFF: header 8, IFD0 (1 entry) 2+12+4 = 18, Exif IFD 2 + 12n + 4, then string data.
  const ifd0At = 8;
  const exifAt = ifd0At + 18;
  let dataAt = exifAt + 2 + entries.length * 12 + 4;
  const tiff: number[] = [];
  const u16 = (v: number) => (little ? [v & 0xff, v >> 8] : [v >> 8, v & 0xff]);
  const u32 = (v: number) =>
    little
      ? [v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, v >>> 24]
      : [v >>> 24, (v >> 16) & 0xff, (v >> 8) & 0xff, v & 0xff];
  tiff.push(...(little ? [0x49, 0x49] : [0x4d, 0x4d]), ...u16(42), ...u32(ifd0At));
  tiff.push(...u16(1), ...u16(0x8769), ...u16(4), ...u32(1), ...u32(exifAt), ...u32(0));
  const data: number[] = [];
  tiff.push(...u16(entries.length));
  for (const { tag, value } of entries) {
    const bytes = Array.from({ length: value.length }, (_, i) => value.charCodeAt(i)).concat(0);
    tiff.push(...u16(tag), ...u16(2), ...u32(bytes.length), ...u32(dataAt));
    data.push(...bytes);
    dataAt += bytes.length;
  }
  tiff.push(...u32(0), ...data);
  const app1 = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
  const size = app1.length + 2;
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe1, size >> 8, size & 0xff, ...app1, 0xff, 0xda]);
}

const view = (bytes: Uint8Array) => new DataView(bytes.buffer);

describe('photoTime', () => {
  it('reads DateTimeOriginal with its offset (little and big endian)', () => {
    const tags = { 0x9003: '2026:12:25 10:00:00', 0x9011: '+02:00' };
    const expected = Date.UTC(2026, 11, 25, 8, 0, 0);
    expect(readExifTime(view(jpegWithExif(tags)))).toBe(expected);
    expect(readExifTime(view(jpegWithExif(tags, false)))).toBe(expected);
  });

  it('without an offset the EXIF time is local time', () => {
    const time = readExifTime(view(jpegWithExif({ 0x9003: '2026:12:25 10:00:00' })));
    expect(time).toBe(new Date(2026, 11, 25, 10, 0, 0).getTime());
  });

  it('no EXIF, not a JPEG, or an empty date gives no EXIF time', () => {
    expect(readExifTime(view(new Uint8Array([0xff, 0xd8, 0xff, 0xda])))).toBeNull();
    expect(readExifTime(view(new Uint8Array([0x89, 0x50, 0x4e, 0x47])))).toBeNull();
    expect(parseExifDate('0000:00:00 00:00:00', null)).toBeNull();
    expect(parseExifDate('not a date', null)).toBeNull();
  });

  it('uses the EXIF time first, then lastModified, then none', async () => {
    const exif = jpegWithExif({ 0x9003: '2026:12:25 10:00:00', 0x9011: '+00:00' });
    const withExif = new File([exif], 'a.jpg', { lastModified: 5 });
    expect(await captureTime(withExif)).toBe(Date.UTC(2026, 11, 25, 10, 0, 0));
    const plain = new File([new Uint8Array([1, 2, 3])], 'b.jpg', { lastModified: 1234 });
    expect(await captureTime(plain)).toBe(1234);
    const noTime = { slice: () => new Blob([new Uint8Array([1])]) };
    expect(await captureTime(noTime)).toBeNull();
  });

  it('a photo older than about 60 s is a gallery pick; no time is accepted', () => {
    const now = 10_000_000;
    expect(isFresh(now - 5_000, now)).toBe(true);
    expect(isFresh(now - MAX_PHOTO_AGE_MS, now)).toBe(true);
    expect(isFresh(now - MAX_PHOTO_AGE_MS - 1, now)).toBe(false);
    expect(isFresh(now + 30_000, now)).toBe(true);
    expect(isFresh(null, now)).toBe(true);
  });
});
