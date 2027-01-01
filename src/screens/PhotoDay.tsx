// One day of one picture habit (design/picture-tracking.md, "Day view"): the photos full width in a
// strip you swipe, the status, the note, and the camera if it's today. Each photo has a visible delete
// button (iOS uses long-press on images for its own menu), which asks once before deleting.
import { useState } from 'react'
import { addDays, analyze, canLogYesterday, formatDayLong, isDue, photosCounted, type Analysis, type DateKey } from '../lib/consistency.ts'
import { PhotoImg, photosFor } from '../photos.tsx'
import type { StoredPhoto } from '../store.ts'
import { BackIcon, C, CameraIcon, TOP, TrashIcon, eyebrow, primaryButton, roundIconButton, screenRoot, stickyBar } from '../ui.tsx'

interface Props {
  a: Analysis
  day: DateKey
  today: DateKey
  onBack: () => void
  onDelete: (photoId: string) => void
  onCamera: () => void
}

function dayStatus(a: Analysis, day: DateKey, today: DateKey): { text: string; color: string } {
  if (!isDue(a.ex, day) || day < a.ex.startDate) return { text: 'Not a scheduled day', color: C.ink2 }
  const counted = photosCounted(a.ex, day)
  if (day === today) {
    return counted >= a.photoTarget ? { text: `Done · ${counted}/${a.photoTarget}`, color: C.greenText } : { text: `${counted}/${a.photoTarget} so far`, color: C.ink2 }
  }
  const done = analyze(a.ex, addDays(day, 1)).resolved.find((o) => o.day === day)?.status === 'done'
  return done ? { text: `Done · ${counted}/${a.photoTarget}`, color: C.greenText } : { text: `Missed · ${counted}/${a.photoTarget}`, color: C.red }
}

export function PhotoDay({ a, day, today, onBack, onDelete, onCamera }: Props) {
  const [confirming, setConfirming] = useState<string | null>(null)
  const photos = photosFor(a.ex.photos as StoredPhoto[] | undefined, day)
  const st = dayStatus(a, day, today)
  const note = a.ex.logs[day]?.note
  const locked = !!a.ex.decision

  return (
    <div style={screenRoot}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 18, padding: `${TOP} 0 24px`, flex: 1 }}>
        <div style={{ padding: '0 24px' }}>
          <button onClick={onBack} aria-label="Back" style={roundIconButton}>
            <BackIcon />
          </button>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: '0 24px' }}>
          <span style={eyebrow}>{a.title}</span>
          <h1 style={{ margin: 0, fontSize: 28, fontWeight: 500, lineHeight: 1.2 }}>{formatDayLong(day)}</h1>
          <span style={{ fontSize: 15, fontWeight: 500, color: st.color }}>{st.text}</span>
        </div>

        {photos.length === 0 ? (
          <span style={{ padding: '0 24px', fontSize: 15, color: C.ink2 }}>No photos for this day.</span>
        ) : (
          <div
            aria-label="Photos"
            style={{ display: 'flex', gap: 10, overflowX: 'auto', scrollSnapType: 'x mandatory', padding: '0 24px', scrollPaddingLeft: 24, scrollbarWidth: 'none' }}
          >
            {photos.map((p, i) => (
              <figure key={p.id} style={{ margin: 0, position: 'relative', flex: '0 0 calc(100% - 24px)', scrollSnapAlign: 'start' }}>
                <PhotoImg photo={p} size="full" alt={`Photo ${i + 1} of ${photos.length}`} style={{ width: '100%', aspectRatio: '3 / 4', borderRadius: 16 }} />
                <figcaption style={{ position: 'absolute', left: 12, bottom: 12, padding: '4px 10px', borderRadius: 999, background: 'rgba(43, 42, 38, 0.6)', color: '#FFFFFF', fontSize: 12 }}>
                  {i + 1}/{photos.length}
                  {p.takenAt ? ` · ${p.takenAt.slice(11, 16)}` : ''}
                  {p.addedOn === p.day ? '' : p.addedOn === addDays(p.day, 1) ? ' · added next day' : ' · added later'}
                </figcaption>
                {!locked && (
                  <button
                    type="button"
                    onClick={() => {
                      if (confirming === p.id) {
                        setConfirming(null)
                        onDelete(p.id)
                      } else setConfirming(p.id)
                    }}
                    aria-label={confirming === p.id ? 'Tap again to delete this photo' : 'Delete photo'}
                    style={{
                      position: 'absolute',
                      right: 10,
                      top: 10,
                      minWidth: 44,
                      height: 44,
                      padding: confirming === p.id ? '0 14px' : 0,
                      borderRadius: 999,
                      border: 0,
                      background: confirming === p.id ? C.red : 'rgba(43, 42, 38, 0.6)',
                      color: '#FFFFFF',
                      fontSize: 14,
                      fontWeight: 500,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 6,
                    }}
                  >
                    <TrashIcon />
                    {confirming === p.id ? 'Delete?' : null}
                  </button>
                )}
              </figure>
            ))}
          </div>
        )}

        {note && (
          <div style={{ margin: '0 24px', padding: '12px 14px', background: C.card, borderRadius: 14, fontSize: 14, lineHeight: 1.45 }}>{note}</div>
        )}
      </div>

      {(day === today || canLogYesterday(a.ex, today) === day) && !locked && (
        <div style={stickyBar}>
          <button type="button" onClick={onCamera} style={{ ...primaryButton, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
            <CameraIcon />
            Take a photo
          </button>
        </div>
      )}
    </div>
  )
}
