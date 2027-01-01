// Metric habits on the Analysis screen: the number over time, and the day-by-day list with the number
// beside each note. The numbers come from measureStats().
import { useState, type CSSProperties } from 'react'
import { formatDay, formatDayShort, numberText, targetText, type DateKey, type Analysis, type MeasureDay, type MeasureStats, type Note } from '../lib/consistency.ts'
import { C, ease, serif } from '../ui.tsx'
import { NoteText } from './NoteEdit.tsx'
import { Climb } from './Stairs.tsx'

/** Days done before there was a number to give, and the outline around a number. */
const EDGE = '#8B867A'

function Legend({ color, text }: { color: string; text: string }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
      <span aria-hidden="true" style={{ width: 10, height: 3, borderRadius: 2, background: color }} />
      {text}
    </span>
  )
}

function dayTitle(d: MeasureDay): string {
  return `${formatDayShort(d.day)}: ${d.kind === 'number' ? d.value : d.kind === 'missed' ? 'missed' : 'not recorded'}`
}

export function MeasureCard({ a, stats, today }: { a: Analysis; stats: MeasureStats; today: DateKey }) {
  const measure = a.ex.measure!
  const ramp = a.complete ? null : a.ramp
  const past = stats.days.filter((d) => d.kind !== 'today')
  const end: CSSProperties = { fontSize: 10, color: C.ink2 }
  const missed = past.some((d) => d.kind === 'missed')
  return (
    <section aria-label={measure} style={{ display: 'flex', flexDirection: 'column', gap: 14, padding: 16, background: C.card, borderRadius: 16 }}>
      <span style={{ fontSize: 14, fontWeight: 500, overflowWrap: 'anywhere' }}>{measure}</span>
      {ramp && (
        <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12 }}>
          <span style={{ fontSize: 20, fontWeight: 500, color: C.greenText }}>{targetText(ramp.target, a.down)}</span>
          {ramp.next !== null && (
            <span style={{ fontSize: 12, color: C.ink2 }}>
              {ramp.next} after {ramp.left} more {ramp.left === 1 ? 'day' : 'days'} at target
            </span>
          )}
        </div>
      )}
      {ramp && <Climb a={a} today={today} />}
      {stats.lastLine && (
        <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12 }}>
          <span style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
            <span style={{ fontSize: 64, fontWeight: 500, lineHeight: 0.85, letterSpacing: -1, color: C.ink, ...serif }}>{stats.average}</span>
            <span style={{ fontSize: 13, color: C.ink2 }}>a day</span>
          </span>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 2, textAlign: 'right' }}>
            <span style={{ fontSize: 14, fontWeight: 500 }}>{stats.lastLine}</span>
            {stats.firstLine && <span style={{ fontSize: 12, color: C.ink2, lineHeight: 1.35 }}>{stats.firstLine}</span>}
          </div>
        </div>
      )}

      {stats.lastLine && past.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: past.length > 30 ? 2 : 3, height: 96, borderBottom: `1.5px solid ${C.rule}` }}>
            {past.map((d, i) => {
              const given = d.kind === 'number'
              return (
                <span
                  key={d.day}
                  title={dayTitle(d)}
                  style={{
                    flex: 1,
                    maxWidth: 18,
                    borderRadius: given ? '2px 2px 0 0' : 2,
                    background: given ? C.ink : d.kind === 'missed' ? C.miss : EDGE,
                    height: given ? `${Math.max(5, Math.round((100 * d.value!) / stats.max))}%` : 3,
                    transformOrigin: '50% 100%',
                    animation: `growY 500ms ${ease} ${given ? Math.round(200 + (500 * i) / past.length) : 0}ms both`,
                  }}
                />
              )
            })}
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span style={end}>{formatDayShort(past[0].day)}</span>
            <span style={end}>{formatDayShort(past[past.length - 1].day)}</span>
          </div>
        </div>
      )}

      {stats.lastLine && (missed || stats.hasBlank) && (
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px 14px', fontSize: 11, color: C.ink2 }}>
          {missed && <Legend color={C.miss} text="Missed" />}
          {stats.hasBlank && <Legend color={EDGE} text="Not recorded" />}
        </div>
      )}
    </section>
  )
}

const ROWS = 3

export function NumberBadge({ value, target, down }: { value: number; target?: number | null; down?: boolean }) {
  return <span style={{ flexShrink: 0, padding: '2px 10px', borderRadius: 999, border: `1.5px solid ${EDGE}`, fontSize: 13, fontWeight: 500 }}>{numberText(value, target, down)}</span>
}

/** The days with a number or a note. Three at first, then all of them. */
export function DayByDay({
  notes,
  today,
  down,
  noteNeeded = () => false,
  onEditNote,
}: {
  notes: Note[]
  today: DateKey
  down?: boolean
  /** Whether a day's note may not be emptied. */
  noteNeeded?: (day: DateKey) => boolean
  /** Left out where notes can't be changed. */
  onEditNote?: (day: DateKey, note: string) => void
}) {
  const [all, setAll] = useState(false)
  if (notes.length === 0) return null
  const shown = all ? notes : notes.slice(0, ROWS)
  const hidden = notes.length - shown.length
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <span style={{ fontSize: 14, fontWeight: 500 }}>Day by day</span>
      {shown.map((n) => (
        <div key={n.day} style={{ display: 'flex', flexDirection: 'column', gap: 4, padding: '10px 14px', background: C.card, borderRadius: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, minHeight: 24 }}>
            <span style={{ fontSize: 11, color: C.ink2 }}>
              {formatDay(n.day)}
              {n.day === today ? ' · today' : ''} · <span style={{ color: n.result === 'done' ? C.ink2 : C.red }}>{n.result}</span>
              {n.late ? ' · logged next day' : ''}
            </span>
            {typeof n.value === 'number' && <NumberBadge value={n.value} target={n.target} down={down} />}
          </div>
          {n.text && <NoteText day={n.day} note={n.text} required={noteNeeded(n.day)} onSave={onEditNote} />}
        </div>
      ))}
      {hidden > 0 && (
        <button
          type="button"
          onClick={() => setAll(true)}
          style={{ alignSelf: 'center', minHeight: 44, padding: '0 16px', border: 0, background: 'transparent', color: C.greenText, fontSize: 13, fontWeight: 500, textDecoration: 'underline', cursor: 'pointer' }}
        >
          Show {hidden} more
        </button>
      )}
    </div>
  )
}
