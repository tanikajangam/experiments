import { describe, expect, it } from 'vitest'
import { exifDateTaken, photoDay } from './image.ts'

/** A minimal JPEG with an EXIF block holding one date tag, in either byte order. */
function jpegWithDate(date: string, opts: { little?: boolean; tag?: number } = {}): ArrayBuffer {
  const little = opts.little ?? false
  const tag = opts.tag ?? 0x9003
  const text = new TextEncoder().encode(`${date}\0`)
  // TIFF: header (8) + IFD0 (2 + 12 + 4) + ExifIFD (2 + 12 + 4) + string
  const ifd0 = 8
  const exifIfd = ifd0 + 18
  const str = exifIfd + 18
  const tiff = new DataView(new ArrayBuffer(str + text.length))
  tiff.setUint16(0, little ? 0x4949 : 0x4d4d)
  tiff.setUint16(2, 42, little)
  tiff.setUint32(4, ifd0, little)
  const entry = (at: number, t: number, type: number, count: number, value: number) => {
    tiff.setUint16(at, t, little)
    tiff.setUint16(at + 2, type, little)
    tiff.setUint32(at + 4, count, little)
    tiff.setUint32(at + 8, value, little)
  }
  tiff.setUint16(ifd0, 1, little)
  entry(ifd0 + 2, 0x8769, 4, 1, exifIfd)
  tiff.setUint16(exifIfd, 1, little)
  entry(exifIfd + 2, tag, 2, text.length, str)
  new Uint8Array(tiff.buffer).set(text, str)

  const app1Len = 2 + 6 + tiff.byteLength
  const out = new Uint8Array(2 + 2 + app1Len + 2)
  const v = new DataView(out.buffer)
  v.setUint16(0, 0xffd8)
  v.setUint16(2, 0xffe1)
  v.setUint16(4, app1Len)
  out.set(new TextEncoder().encode('Exif'), 6)
  out.set(new Uint8Array(tiff.buffer), 12)
  v.setUint16(out.length - 2, 0xffd9)
  return out.buffer
}

describe('photos: when a photo was taken', () => {
  it('reads DateTimeOriginal as local wall-clock time, in either byte order', () => {
    expect(exifDateTaken(jpegWithDate('2026:11:09 19:42:05'))).toBe('2026-11-09T19:42:05')
    expect(exifDateTaken(jpegWithDate('2026:11:09 23:50:00', { little: true }))).toBe('2026-11-09T23:50:00')
  })

  it('a photo at 11:50 pm counts for that day, never the next (no timezone shift)', () => {
    expect(photoDay(exifDateTaken(jpegWithDate('2026:11:09 23:50:00')), '2026-11-10')).toBe('2026-11-09')
  })

  it('no EXIF, a junk date or not a JPEG: no date, so the user picks the day', () => {
    expect(exifDateTaken(jpegWithDate('0000:00:00 00:00:00'))).toBeNull()
    expect(exifDateTaken(new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0, 2]).buffer)).toBeNull()
    expect(exifDateTaken(new TextEncoder().encode('not an image').buffer as ArrayBuffer)).toBeNull()
    expect(photoDay(null, '2026-11-10')).toBeNull()
  })

  it('a date in the future is treated as no date', () => {
    expect(photoDay('2026-11-12T08:00:00', '2026-11-10')).toBeNull()
  })
})
