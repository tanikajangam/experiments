// One experiment in detail: sliding consistency, the 65-day journey, the trend, notes, the decision.
import { useState, type CSSProperties } from 'react'
import { TIMES, WINDOW, addDays, analyze, earlierLogs, formatDay, formatDayShort, isDue, measureStats, noteRequired, photosCounted, scheduleLabel, type Analysis as A, type DateKey } from '../lib/consistency.ts'
import { Collage, photosFor } from '../photos.tsx'
import type { StoredPhoto } from '../store.ts'
import { BackIcon, C, PencilIcon, ease, eyebrow, primaryButton, roundIconButton, screenRoot, serif, stickyBar, TOP } from '../ui.tsx'
import { segmentColours } from './Home.tsx'
import { DayByDay, MeasureCard, NumberBadge } from './Measure.tsx'
import { NoteText } from './NoteEdit.tsx'

const card: CSSProperties = { display: 'flex', flexDirection: 'column', padding: 16, background: C.card, borderRadius: 16 }
const cardHead: CSSProperties = { display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 10 }

/** Ombre: the three phases go from light to dark, like its stairs (the user's request, Dec 28). */
const PHASE_SHADES = [
  { fill: '#6BA57B', track: '#D5DFD0' },
  { fill: '#2F7A4B', track: '#C3D3C1' },
  { fill: '#17452A', track: '#AEC5B0' },
]

export function Analysis({
  a,
  onBack,
  onLog,
  onDecide,
  onEdit,
  onOpenDay = () => {},
  onEditNote,
  today,
}: {
  a: A
  onBack: () => void
  onLog: () => void
  onDecide: () => void
  /** Opens the edit screen. Hidden once the decision is made. */
  onEdit?: () => void
  onOpenDay?: (day: DateKey) => void
  /** Saves new words for a logged day's note. Notes can't be changed once the decision is made. */
  onEditNote?: (day: DateKey, note: string) => void
  today: DateKey
}) {
  const photos = (a.ex.photos ?? []) as StoredPhoto[]
  const photoDays = [...new Set(photos.map((p) => p.day))].sort().reverse()
  const n = a.resolved.length
  const before = earlierLogs(a.ex)
  const stats = measureStats(a.ex, today)
  const editNote = a.decided ? undefined : onEditNote
  const noteNeeded = (day: DateKey) => noteRequired(a.ex, day)
  // Not in the prototype (see CLAUDE.md): the 3 most recent notes, and a row that opens the rest in place.
  const [everyNote, setEveryNote] = useState(false)
  const shownNotes = everyNote ? a.allNotes : a.notes
  return (
    <div style={screenRoot}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 18, padding: `${TOP} 24px 28px`, flex: 1 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <button onClick={onBack} aria-label="Back to experiments" style={roundIconButton}>
            <BackIcon />
          </button>
          {/* Not in the prototype (see CLAUDE.md): change the rule, start over or remove. */}
          {onEdit && !a.decided && (
            <button onClick={onEdit} aria-label="Change this experiment" style={{ ...roundIconButton, marginLeft: 0, marginRight: -10 }}>
              <PencilIcon />
            </button>
          )}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span style={eyebrow}>
            {scheduleLabel(a.ex.scheduleDays)}
            {a.ex.timeOfDay ? ` · ${TIMES.find((t) => t.id === a.ex.timeOfDay)!.name}` : ''}
          </span>
          <h1 style={{ margin: 0, fontSize: 32, fontWeight: 500, lineHeight: 1.15, color: C.ink, textWrap: 'balance' }}>{a.title}</h1>
          {a.ex.where && <span style={{ fontSize: 15, lineHeight: 1.4, overflowWrap: 'anywhere' }}>{a.ex.where}</span>}
          {a.ex.why && <span style={{ fontSize: 16, fontStyle: 'italic', lineHeight: 1.35, color: C.ink2, ...serif }}>{a.ex.why}</span>}
          {a.picture && (
            <span style={{ fontSize: 13, color: C.ink2 }}>
              {a.photoCount === 0
                ? `No photos yet · ${a.photoTarget} a day counts as done`
                : `${a.photoCount} ${a.photoCount === 1 ? 'photo' : 'photos'} over ${a.photoDays} ${a.photoDays === 1 ? 'day' : 'days'}`}
            </span>
          )}
        </div>

        <div style={{ ...card, gap: 14 }}>
          <div style={cardHead}>
            <span style={{ fontSize: 14, fontWeight: 500 }}>Sliding consistency</span>
            <span style={{ fontSize: 11, color: C.ink2 }}>last {WINDOW} scheduled days</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12 }}>
            <span style={{ fontSize: 64, fontWeight: 500, lineHeight: 0.85, letterSpacing: -1, color: C.greenText, ...serif }}>{a.pctLabel}</span>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 2, textAlign: 'right' }}>
              <span style={{ fontSize: 14, fontWeight: 500, color: C.red }}>{a.tierName}</span>
              <span style={{ fontSize: 12, color: C.ink2, lineHeight: 1.35, textWrap: 'balance' }}>{a.heroLine}</span>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 4 }}>
            {a.segments.map((seg, k) => (
              <div key={k} style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'center' }}>
                <span
                  style={{
                    width: '100%',
                    height: 26,
                    borderRadius: 5,
                    boxSizing: 'border-box',
                    ...segmentColours(seg),
                    borderWidth: 1.5,
                    borderStyle: 'solid',
                    animation: `pop 380ms ${ease} ${180 + 45 * k}ms both`,
                  }}
                />
                <span style={{ fontSize: 10, minHeight: 14, color: C.ink2 }}>{seg.label}</span>
              </div>
            ))}
          </div>
        </div>

        {stats && (stats.lastLine || a.ramp) && <MeasureCard a={a} stats={stats} today={today} />}

        <div style={{ ...card, gap: 10 }}>
          <div style={cardHead}>
            <span style={{ fontSize: 26, fontWeight: 500, lineHeight: 1 }}>
              Day <span style={{ fontSize: 32, ...serif }}>{a.dayNum}</span>
              <span style={{ fontSize: 17, color: C.ink2, ...serif }}>/65</span>
            </span>
            <span style={{ fontSize: 12, color: C.ink2 }}>{a.journeyRight}</span>
          </div>
          <div style={{ display: 'flex', gap: 3 }}>
            {a.phases.map((ph, k) => (
              <div key={ph.label} style={{ flex: ph.lastDay - ph.firstDay + 1, display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
                <div style={{ height: 8, borderRadius: 4, background: a.ex.ramp ? PHASE_SHADES[k].track : C.ground, overflow: 'hidden' }}>
                  <div
                    style={{
                      height: 8,
                      borderRadius: 4,
                      background: a.ex.ramp ? PHASE_SHADES[k].fill : C.green,
                      width: `${ph.fill}%`,
                      transformOrigin: '0 50%',
                      animation: `growX 600ms ${ease} ${150 + 180 * k}ms both`,
                    }}
                  />
                </div>
                <span style={{ fontSize: 10, color: ph.current ? C.ink : C.ink2, fontWeight: ph.current ? 600 : 400 }}>{ph.label}</span>
              </div>
            ))}
          </div>
        </div>

        {/* An Ombre has its own chart above, and two looked like the same thing (the user's request, Dec 28). */}
        {!a.ex.ramp && (
          <div style={{ ...card, gap: 12 }}>
            <div style={cardHead}>
              <span style={{ fontSize: 14, fontWeight: 500 }}>Sliding average over time</span>
              <span style={{ fontSize: 11, color: C.ink2 }}>
                overall {a.overallPct} · {a.doneTotal}/{a.dueTotal}
                {a.lateTotal > 0 ? ` · ${a.lateTotal} logged next day` : ''}
              </span>
            </div>
            {a.trend.length > 0 ? (
              <>
                <div style={{ display: 'flex', alignItems: 'flex-end', gap: 2, height: 96, borderBottom: `1.5px solid ${C.rule}` }}>
                  {a.trend.map((b, i) => (
                    <span
                      key={b.day}
                      title={`${formatDayShort(b.day)}: ${b.pct}%`}
                      style={{
                        flex: 1,
                        maxWidth: 16,
                        borderRadius: '2px 2px 0 0',
                        background: b.warmingUp ? '#A9B9A4' : C.green,
                        height: `${Math.max(4, b.pct)}%`,
                        transformOrigin: '50% 100%',
                        animation: `growY 500ms ${ease} ${Math.round(250 + (600 * i) / Math.max(1, n))}ms both`,
                      }}
                    />
                  ))}
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ fontSize: 10, color: C.ink2 }}>{formatDayShort(a.trend[0].day)}</span>
                  <span style={{ fontSize: 10, color: C.ink2 }}>{formatDayShort(a.trend[a.trend.length - 1].day)}</span>
                </div>
                <span style={{ fontSize: 12, color: C.ink2, lineHeight: 1.4 }}>
                  Each bar is your last {WINDOW} scheduled days as of that day. Paler bars had fewer than {WINDOW} to go on.
                </span>
              </>
            ) : (
              <span style={{ fontSize: 13, color: C.ink2 }}>No scheduled days have passed yet.</span>
            )}
          </div>
        )}

        {a.picture && photoDays.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <span style={{ fontSize: 14, fontWeight: 500 }}>Photos</span>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 10 }}>
              {photoDays.map((day) => {
                const dayPhotos = photosFor(photos, day)
                const counted = photosCounted(a.ex, day)
                const scheduled = isDue(a.ex, day) && day >= a.ex.startDate
                const resolved = analyze(a.ex, addDays(day, 1)).resolved.find((o) => o.day === day)
                const missed = scheduled && day < today && resolved?.status === 'missed'
                return (
                  <button
                    key={day}
                    type="button"
                    onClick={() => onOpenDay(day)}
                    aria-label={`${formatDay(day)}, ${dayPhotos.length} ${dayPhotos.length === 1 ? 'photo' : 'photos'}${missed ? ', missed' : ''}`}
                    style={{ border: 0, padding: 0, background: 'transparent', cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 4 }}
                  >
                    <Collage photos={dayPhotos} size={104} missed={missed} />
                    <span style={{ fontSize: 11, color: missed ? C.red : C.ink2 }}>
                      {formatDayShort(day)} · {missed ? `${counted}/${a.photoTarget}` : dayPhotos.length}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
        )}

        {a.metric && <DayByDay notes={a.allNotes} today={today} down={a.down} noteNeeded={noteNeeded} onEditNote={editNote} />}

        {!a.metric && a.notes.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <span style={{ fontSize: 14, fontWeight: 500 }}>{a.picture ? 'Notes and photos' : 'Notes'}</span>
            {shownNotes.map((note) => {
              const dayPhotos = a.picture ? photosFor(photos, note.day) : []
              return (
                <div key={note.day} style={{ display: 'flex', gap: 12, alignItems: 'center', padding: '10px 14px', background: C.card, borderRadius: 14 }}>
                  {dayPhotos.length > 0 && (
                    <button type="button" onClick={() => onOpenDay(note.day)} aria-label={`Photos from ${formatDay(note.day)}`} style={{ border: 0, padding: 0, background: 'transparent', cursor: 'pointer' }}>
                      <Collage photos={dayPhotos} size={56} />
                    </button>
                  )}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0, flex: 1 }}>
                    <span style={{ fontSize: 11, color: C.ink2 }}>
                      {formatDay(note.day)} · {note.result}
                      {note.late ? ' · logged next day' : ''}
                    </span>
                    <NoteText day={note.day} note={note.text} required={noteNeeded(note.day)} onSave={editNote} />
                  </div>
                </div>
              )
            })}
            {a.allNotes.length > a.notes.length && (
              <button
                type="button"
                onClick={() => setEveryNote(!everyNote)}
                aria-expanded={everyNote}
                style={{ minHeight: 44, padding: '0 14px', borderRadius: 14, border: `1.5px solid ${C.rule}`, background: 'transparent', color: C.ink, fontSize: 14, fontWeight: 500, textAlign: 'left', cursor: 'pointer' }}
              >
                {everyNote ? `Latest ${a.notes.length} notes` : `All ${a.allNotes.length} notes`}
              </button>
            )}
          </div>
        )}

        {/* Not in the prototype (see CLAUDE.md): what was logged before the experiment was started over. */}
        {before.yes + before.no > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <span style={{ fontSize: 14, fontWeight: 500 }}>Before you started over</span>
            <span style={{ fontSize: 13, lineHeight: 1.4, color: C.ink2 }}>
              {formatDayShort(before.first!)} to {formatDayShort(addDays(a.ex.startDate, -1))}: {before.yes} done, {before.no} missed. These don’t count now.
            </span>
            {before.notes.map((note) => (
              <div key={note.day} style={{ display: 'flex', flexDirection: 'column', gap: 2, padding: '10px 14px', background: C.card, borderRadius: 14 }}>
                <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                  <span style={{ fontSize: 11, color: C.ink2 }}>
                    {formatDay(note.day)} · {note.done ? 'done' : 'missed'}
                  </span>
                  {note.value !== undefined && <NumberBadge value={note.value} />}
                </span>
                {note.text && <span style={{ fontSize: 13, lineHeight: 1.4 }}>{note.text}</span>}
              </div>
            ))}
          </div>
        )}

        {a.decided && (
          <div style={{ ...card, gap: 8 }}>
            <span style={{ fontSize: 14, fontWeight: 500, color: a.ex.decision?.outcome === 'keep' ? C.greenText : C.red }}>{a.decisionLine}</span>
            <span style={{ fontSize: 13, lineHeight: 1.4 }}>{a.decisionText}</span>
          </div>
        )}
      </div>

      {a.dueNow && (
        <div style={stickyBar}>
          <button onClick={onLog} style={primaryButton}>
            Log today
          </button>
        </div>
      )}
      {a.canEdit && !a.complete && !a.picture && (
        <div style={stickyBar}>
          <button onClick={onLog} style={{ ...primaryButton, border: `1.5px solid ${C.rule}`, background: C.card, color: C.ink }}>
            Edit today’s log
          </button>
        </div>
      )}
      {a.canEdit && !a.complete && a.picture && (
        <div style={{ ...stickyBar, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <span style={{ fontSize: 14, color: C.greenText, fontWeight: 500 }}>
            Done today · {a.photosToday}/{a.photoTarget} photos
          </span>
          <button
            onClick={onLog}
            style={{ minHeight: 44, padding: '0 20px', borderRadius: 999, border: `1.5px solid ${C.rule}`, background: C.card, color: C.ink, fontSize: 14, cursor: 'pointer' }}
          >
            Add photos
          </button>
        </div>
      )}
      {a.readyToDecide && (
        <div style={{ ...stickyBar, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
          <button onClick={onDecide} style={primaryButton}>
            Decide: keep it or drop it
          </button>
          {/* The last scheduled day's own log can still be fixed that day, until the decision. */}
          {a.canEdit && (
            <button
              onClick={onLog}
              style={{ minHeight: 44, padding: '0 16px', border: 0, background: 'transparent', color: C.ink2, fontSize: 13, textDecoration: 'underline', cursor: 'pointer' }}
            >
              {a.picture ? 'Add photos' : 'Edit today’s log'}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
