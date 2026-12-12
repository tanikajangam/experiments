// Shared pieces for picture habits: the hidden file picker, an image that loads from the phone or the
// bucket, and the day collage (design/picture-tracking.md, "The day collage is the one visual rule").
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import type { DateKey } from './lib/consistency.ts'
import { processPhoto, type ProcessedPhoto } from './lib/image.ts'
import { store, type StoredPhoto } from './store.ts'
import { C } from './ui.tsx'

/**
 * A hidden file input. `open()` must run inside the tap (iOS only opens the camera or picker then).
 * Camera mode opens the camera straight away; library mode lets several photos be picked at once.
 */
export function usePhotoPicker(mode: 'camera' | 'library', onFiles: (files: File[]) => void) {
  const input = useRef<HTMLInputElement>(null)
  const handler = useRef(onFiles)
  handler.current = onFiles
  const open = useCallback(() => input.current?.click(), [])
  const element = (
    <input
      ref={input}
      type="file"
      accept="image/*"
      capture={mode === 'camera' ? 'environment' : undefined}
      multiple={mode === 'library'}
      hidden
      data-testid={`photo-input-${mode}`}
      onChange={(e) => {
        const files = [...(e.target.files ?? [])]
        e.target.value = '' // so picking the same photo again still fires
        if (files.length) handler.current(files)
      }}
    />
  )
  return { open, element }
}

/** How photos are prepared. Tests swap this out (jsdom has no canvas). */
export const photoProcessor: { current: (f: File) => Promise<ProcessedPhoto> } = { current: processPhoto }

/** Prepare photos one at a time (resizing several at once can run an iPhone out of memory). */
export async function prepare(files: File[], process: (f: File) => Promise<ProcessedPhoto> = photoProcessor.current) {
  const ok: ProcessedPhoto[] = []
  let failed = 0
  for (const f of files) {
    try {
      ok.push(await process(f))
    } catch (e) {
      console.error('Could not read a photo', e)
      failed++
    }
  }
  return { ok, failed }
}

/** One photo. Thumbnails seen once are kept on the phone, so days still show offline. */
export function PhotoImg({ photo, size, style, alt = '' }: { photo: StoredPhoto; size: 'thumb' | 'full'; style?: CSSProperties; alt?: string }) {
  const [src, setSrc] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    let objectUrl: string | null = null
    void (async () => {
      const url = await store.photoUrl(photo, size)
      if (!alive || !url) return
      if (url.startsWith('blob:')) {
        objectUrl = url
        return setSrc(url)
      }
      if (size === 'thumb') {
        try {
          const blob = await (await fetch(url)).blob()
          store.rememberThumb(photo.id, blob)
          if (!alive) return
          objectUrl = URL.createObjectURL(blob)
          return setSrc(objectUrl)
        } catch {
          // Fall back to the signed URL itself.
        }
      }
      if (alive) setSrc(url)
    })()
    return () => {
      alive = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
    // Keyed on the photo's id: a reload makes new photo objects, which mustn't reload every tile.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photo.id, size])
  return (
    <span style={{ display: 'block', overflow: 'hidden', background: '#CBC4B5', ...style }}>
      {src && <img src={src} alt={alt} draggable={false} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />}
    </span>
  )
}

/**
 * The day collage: a square from that day's photos. 1 fills it, 2 split it side by side, 3 put one on
 * the left and two stacked on the right, 4 or more make a 2×2 grid with "+n" on the last cell.
 */
export function Collage({ photos, size, missed = false }: { photos: StoredPhoto[]; size: number; missed?: boolean }) {
  const shown = photos.slice(0, 4)
  const extra = photos.length - 4
  const gap = 2
  const cell = (p: StoredPhoto, i: number, area: CSSProperties, overlay?: ReactNode) => (
    <span key={p.id} style={{ position: 'relative', ...area }}>
      <PhotoImg photo={p} size="thumb" style={{ width: '100%', height: '100%' }} />
      {overlay && i === 3 && (
        <span style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(43, 42, 38, 0.45)', color: '#FFFFFF', fontSize: 15, fontWeight: 600 }}>
          {overlay}
        </span>
      )}
    </span>
  )
  const grid: CSSProperties =
    shown.length <= 1
      ? { gridTemplateColumns: '1fr', gridTemplateRows: '1fr' }
      : shown.length === 2
        ? { gridTemplateColumns: '1fr 1fr', gridTemplateRows: '1fr' }
        : shown.length === 3
          ? { gridTemplateColumns: '1fr 1fr', gridTemplateRows: '1fr 1fr', gridTemplateAreas: '"a b" "a c"' }
          : { gridTemplateColumns: '1fr 1fr', gridTemplateRows: '1fr 1fr' }
  return (
    <span
      data-photos={photos.length}
      style={{
        display: 'grid',
        gap,
        width: size,
        height: size,
        borderRadius: 10,
        overflow: 'hidden',
        background: C.card,
        boxSizing: 'border-box',
        border: missed ? `2.5px solid ${C.miss}` : 0,
        flexShrink: 0,
        ...grid,
      }}
    >
      {shown.map((p, i) => cell(p, i, shown.length === 3 ? { gridArea: 'abc'[i] } : {}, extra > 0 ? `+${extra}` : undefined))}
    </span>
  )
}

/** Today's photos, small, in a row that scrolls sideways. */
export function PhotoStrip({ photos, onOpen }: { photos: StoredPhoto[]; onOpen?: (p: StoredPhoto) => void }) {
  if (photos.length === 0) return null
  return (
    <div style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 2, scrollbarWidth: 'none' }}>
      {photos.map((p) => (
        <button
          key={p.id}
          type="button"
          onClick={() => onOpen?.(p)}
          aria-label="Open photo"
          style={{ border: 0, padding: 0, background: 'transparent', borderRadius: 10, cursor: onOpen ? 'pointer' : 'default', flexShrink: 0 }}
        >
          <PhotoImg photo={p} size="thumb" style={{ width: 72, height: 72, borderRadius: 10 }} />
        </button>
      ))}
    </div>
  )
}

/** Photos on one day, oldest first. */
export const photosFor = (photos: StoredPhoto[] | undefined, day: DateKey) => (photos ?? []).filter((p) => p.day === day)
