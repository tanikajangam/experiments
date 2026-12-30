// The review sheet after picking several photos (design/picture-tracking.md, "Upload several"): photos
// grouped by the day each was taken, and what will happen to that day, before anything is saved. Photos
// with no date are listed under "No date" with a day to pick (today by default).
import { useMemo, useState } from 'react'
import { addDays, analyze, canLogYesterday, formatDay, isDue, lastDay, photosCounted, type Analysis, type DateKey } from '../lib/consistency.ts'
import type { ProcessedPhoto } from '../lib/image.ts'
import { BackIcon, C, primaryButton, roundIconButton, screenRoot, stickyBar, TOP } from '../ui.tsx'

export interface PickedPhoto extends ProcessedPhoto {
  /** The day it was taken, or null when the photo has no usable date. */
  day: DateKey | null
}

interface Props {
  a: Analysis
  today: DateKey
  /** Where photos with no date go unless another day is picked: today, or yesterday from its own page. */
  startDay?: DateKey
  picked: PickedPhoto[]
  onCancel: () => void
  onSave: (photos: (ProcessedPhoto & { day: DateKey })[]) => void
}

/** What adding these photos does to one day, in words. */
export function dayOutcome(a: Analysis, day: DateKey, adding: number, today: DateKey): { text: string; tone: 'done' | 'miss' | 'plain' } {
  const ex = a.ex
  if (day < ex.startDate) return { text: 'before day 1, kept but not counted', tone: 'plain' }
  if (day > lastDay(ex)) return { text: 'after day 65, kept but not counted', tone: 'plain' }
  if (!isDue(ex, day)) return { text: 'not a scheduled day, kept but not counted', tone: 'plain' }
  // Today, or yesterday while it can still be logged (the grace period).
  if (day === today || canLogYesterday(ex, today) === day) {
    const total = photosCounted(ex, day) + adding
    return total >= a.photoTarget ? { text: 'done', tone: 'done' } : { text: `${total}/${a.photoTarget} so far`, tone: 'plain' }
  }
  // An older day is settled: late photos are kept with it but never change it.
  const past = analyze(ex, addDays(day, 1)).resolved.find((o) => o.day === day)
  return past?.status === 'done' ? { text: 'already done', tone: 'done' } : { text: 'stays missed', tone: 'miss' }
}

export function PhotoReview({ a, today, startDay = today, picked, onCancel, onSave }: Props) {
  const [noDateDay, setNoDateDay] = useState(startDay)
  const existing = useMemo(() => new Set((a.ex.photos ?? []).map((p) => (p as { sha256?: string }).sha256)), [a.ex.photos])

  // Same photo twice (already added, or picked twice): skipped.
  const seen = new Set<string>()
  const fresh: PickedPhoto[] = []
  let duplicates = 0
  for (const p of picked) {
    if (existing.has(p.sha256) || seen.has(p.sha256)) duplicates++
    else {
      seen.add(p.sha256)
      fresh.push(p)
    }
  }
  const dated = fresh.filter((p) => p.day !== null)
  const undated = fresh.filter((p) => p.day === null)
  const days = [...new Set(dated.map((p) => p.day!))].sort().reverse()
  const count = (day: DateKey) => dated.filter((p) => p.day === day).length + (day === noDateDay ? undated.length : 0)

  const save = () => onSave(fresh.map((p) => ({ ...p, day: p.day ?? noDateDay })))

  const row = (key: string, label: string, n: number, outcome: { text: string; tone: string }) => (
    <li key={key} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '12px 0', borderTop: `1px solid ${C.ground}` }}>
      <span style={{ fontSize: 15, fontWeight: 500 }}>{label}</span>
      <span style={{ fontSize: 14, textAlign: 'right', color: outcome.tone === 'done' ? C.greenText : outcome.tone === 'miss' ? C.red : C.ink2 }}>
        {n} {n === 1 ? 'photo' : 'photos'} · {outcome.text}
      </span>
    </li>
  )

  return (
    <div style={screenRoot}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 18, padding: `${TOP} 24px 24px`, flex: 1 }}>
        <button onClick={onCancel} aria-label="Cancel upload" style={roundIconButton}>
          <BackIcon />
        </button>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <h1 style={{ margin: 0, fontSize: 28, fontWeight: 500, lineHeight: 1.2 }}>Add {fresh.length === 1 ? '1 photo' : `${fresh.length} photos`}</h1>
          <span style={{ fontSize: 14, lineHeight: 1.45, color: C.ink2 }}>
            Each photo goes on the day it was taken. Yesterday’s still count until midnight. Older ones are kept, but never turn a miss into done.
          </span>
        </div>

        {days.length > 0 && (
          <ul aria-label="Photos by day" style={{ listStyle: 'none', margin: 0, padding: '0 16px', background: C.card, borderRadius: 16 }}>
            {days.map((d) => row(d, formatDay(d), count(d), dayOutcome(a, d, count(d), today)))}
          </ul>
        )}

        {undated.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: 16, background: C.card, borderRadius: 16 }}>
            <span style={{ fontSize: 15, fontWeight: 500 }}>
              No date · {undated.length} {undated.length === 1 ? 'photo' : 'photos'}
            </span>
            <span style={{ fontSize: 13, lineHeight: 1.4, color: C.ink2 }}>These don’t say when they were taken. Pick the day they belong to.</span>
            <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, fontSize: 14 }}>
              Day
              <input
                type="date"
                aria-label="Day for photos with no date"
                value={noDateDay}
                min={a.ex.startDate}
                max={today}
                onChange={(e) => e.target.value && setNoDateDay(e.target.value <= today ? e.target.value : today)}
                style={{ minHeight: 44, padding: '0 12px', borderRadius: 12, border: `1.5px solid ${C.rule}`, background: C.cream, fontSize: 15, color: C.ink }}
              />
            </label>
            {(() => {
              const o = dayOutcome(a, noDateDay, count(noDateDay), today)
              return (
                <span style={{ fontSize: 13, color: o.tone === 'done' ? C.greenText : o.tone === 'miss' ? C.red : C.ink2 }}>
                  {formatDay(noDateDay)} with these: {o.text}
                </span>
              )
            })()}
          </div>
        )}

        {duplicates > 0 && (
          <span style={{ fontSize: 13, color: C.ink2 }}>
            {duplicates} already added, so {duplicates === 1 ? 'it’s' : 'they’re'} skipped.
          </span>
        )}
      </div>

      <div style={{ ...stickyBar, display: 'flex', gap: 12 }}>
        <button
          type="button"
          onClick={onCancel}
          style={{ ...primaryButton, width: 'auto', flex: 1, padding: '0 16px', background: 'transparent', color: C.ink, border: `1.5px solid ${C.rule}` }}
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={save}
          disabled={fresh.length === 0}
          style={{ ...primaryButton, width: 'auto', flex: 2, padding: '0 16px', background: fresh.length ? C.green : C.disabledBg, color: fresh.length ? '#FFFFFF' : C.disabledFg }}
        >
          Save {fresh.length === 1 ? 'photo' : 'photos'}
        </button>
      </div>
    </div>
  )
}
