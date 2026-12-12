// Getting a photo ready on the phone: read when it was taken (EXIF, before resizing strips it), shrink it
// to a 1600 px copy and a 320 px thumbnail (JPEG), and fingerprint the original (SHA-256) so the same
// photo can't be added twice.
import type { DateKey } from './consistency.ts'

export const FULL_EDGE = 1600
export const THUMB_EDGE = 320

/**
 * When a JPEG was taken, from its EXIF data: DateTimeOriginal, else DateTimeDigitized, else DateTime.
 * EXIF times are local wall-clock time with no timezone, so the date part is the local day as-is.
 * Returns 'YYYY-MM-DDTHH:MM:SS', or null when there's no usable date (a screenshot, a forwarded image).
 */
export function exifDateTaken(buf: ArrayBuffer): string | null {
  try {
    const v = new DataView(buf)
    if (v.byteLength < 4 || v.getUint16(0) !== 0xffd8) return null
    let off = 2
    while (off + 4 <= v.byteLength) {
      if (v.getUint8(off) !== 0xff) return null
      const marker = v.getUint8(off + 1)
      if (marker === 0xda || marker === 0xd9) return null // image data starts: no EXIF before it
      const len = v.getUint16(off + 2)
      if (marker === 0xe1 && off + 10 <= v.byteLength && v.getUint32(off + 4) === 0x45786966 && v.getUint16(off + 8) === 0) {
        return readTiffDate(v, off + 10)
      }
      off += 2 + len
    }
  } catch {
    // Truncated or odd file: treat as undated.
  }
  return null
}

function readTiffDate(v: DataView, start: number): string | null {
  const little = v.getUint16(start) === 0x4949
  const u16 = (o: number) => v.getUint16(start + o, little)
  const u32 = (o: number) => v.getUint32(start + o, little)
  if (u16(2) !== 42) return null

  const entries = (ifd: number): Map<number, number> => {
    const out = new Map<number, number>()
    const n = u16(ifd)
    for (let i = 0; i < n; i++) out.set(u16(ifd + 2 + i * 12), ifd + 2 + i * 12)
    return out
  }
  const ascii = (entry: number): string => {
    const count = u32(entry + 4)
    const at = count > 4 ? u32(entry + 8) : entry + 8
    let s = ''
    for (let i = 0; i < count; i++) {
      const c = v.getUint8(start + at + i)
      if (c === 0) break
      s += String.fromCharCode(c)
    }
    return s
  }

  const ifd0 = entries(u32(4))
  const candidates: number[] = []
  const exifPointer = ifd0.get(0x8769)
  if (exifPointer !== undefined) {
    const exif = entries(u32(exifPointer + 8))
    for (const tag of [0x9003, 0x9004]) {
      const e = exif.get(tag)
      if (e !== undefined) candidates.push(e)
    }
  }
  const dt = ifd0.get(0x0132)
  if (dt !== undefined) candidates.push(dt)

  for (const e of candidates) {
    const m = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/.exec(ascii(e))
    if (m && Number(m[1]) >= 2000 && Number(m[2]) >= 1 && Number(m[2]) <= 12 && Number(m[3]) >= 1 && Number(m[3]) <= 31) {
      return `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}`
    }
  }
  return null
}

/** The day a photo counts for, from its taken time, or null when it has none or it's in the future. */
export function photoDay(takenAt: string | null, today: DateKey): DateKey | null {
  if (!takenAt) return null
  const day = takenAt.slice(0, 10)
  return day <= today ? day : null
}

export interface ProcessedPhoto {
  full: Blob
  thumb: Blob
  bytes: number
  sha256: string
  takenAt: string | null
}

async function sha256Hex(buf: ArrayBuffer): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', buf)
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

type Drawable = { width: number; height: number; source: CanvasImageSource; close: () => void }

async function decode(file: Blob): Promise<Drawable> {
  try {
    const bitmap = await createImageBitmap(file) // applies the photo's own rotation
    return { width: bitmap.width, height: bitmap.height, source: bitmap, close: () => bitmap.close() }
  } catch {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.src = url
    await img.decode()
    return { width: img.naturalWidth, height: img.naturalHeight, source: img, close: () => URL.revokeObjectURL(url) }
  }
}

function toJpeg(image: Drawable, edge: number, quality: number): Promise<Blob> {
  const scale = Math.min(1, edge / Math.max(image.width, image.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(image.width * scale))
  canvas.height = Math.max(1, Math.round(image.height * scale))
  const ctx = canvas.getContext('2d')
  if (!ctx) return Promise.reject(new Error('no canvas'))
  ctx.drawImage(image.source, 0, 0, canvas.width, canvas.height)
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => {
      // Free the canvas memory straight away; iPhone Safari has a small canvas budget.
      canvas.width = canvas.height = 0
      if (b) resolve(b)
      else reject(new Error('could not encode'))
    }, 'image/jpeg', quality),
  )
}

/** Read the date, hash and resize one photo. One at a time, to stay inside the phone's memory. */
export async function processPhoto(file: File): Promise<ProcessedPhoto> {
  const buf = await file.arrayBuffer()
  const [sha256, image] = await Promise.all([sha256Hex(buf), decode(file)])
  const takenAt = exifDateTaken(buf)
  try {
    const full = await toJpeg(image, FULL_EDGE, 0.82)
    const thumb = await toJpeg(image, THUMB_EDGE, 0.75)
    return { full, thumb, bytes: full.size, sha256, takenAt }
  } finally {
    image.close()
  }
}
